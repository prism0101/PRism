package prism

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
)

const (
	maxModelFindings  = 20
	maxModelSteps     = 8
	maxModelRisks     = 5
	maxModelTradeOffs = 3
	maxModelConcepts  = 3
	maxModelTerms     = 8
	maxModelText      = 1000
	modelTimeout      = 5 * time.Minute // includes the provider's retries
)

// ModelRequest is everything a model may see. The text is already redacted (best effort).
type ModelRequest struct {
	BaseSHA, HeadSHA, Title, Body string
	Files                         []*DiffFile
	Level                         string // one of Levels
}

// Model is the provider boundary. Its output is untrusted: it is kept only where it matches the
// reviewed diff. Analyze returns a JSON object and must honor ctx and bound its cost and retries:
//
//	{"head_sha": str, "level": str?, "summary": str?,
//	 "terms": [{"term", "meaning"}]?,
//	 "walkthrough": [{"path", "start_line", "end_line", "title", "explanation", "why_it_matters"}]?,
//	 "trade_offs": [{"choice", "benefit", "cost", "alternative"}]?,
//	 "learning": [{"concept", "explanation", "trade_off"}]?,
//	 "risks": [{"path", "line", "quote", "title", "trigger", "impact", "check"}]?,
//	 "findings": [{"path", "line", "quote", "category", "severity", "confidence",
//	               "title", "failure_scenario", "impact", "suggestion"}]?}
//
// Line numbers are those of the head revision. A step cites a range and the core copies the code
// from the diff; "level" is the reader it was written for, intermediate if absent. 0 for both lines means that there is no code to show, as in a deleted file.
type Model interface {
	Name() string
	Analyze(ctx context.Context, req ModelRequest) (ModelReply, error)
}

// ModelReply is a raw response. Model names what actually answered, if that can differ from Name.
type ModelReply struct{ JSON, Model string }

// ModelError is a failure whose reason is safe to show: it must not quote the PR or the provider.
type ModelError struct{ Reason string }

func (e *ModelError) Error() string { return e.Reason }

// RecordedModel replays a saved response for offline tests and demos. It calls no provider.
type RecordedModel struct{ Path string }

// Name identifies the model in finding sources.
func (RecordedModel) Name() string { return "recorded" }

// Analyze returns the saved response.
func (m RecordedModel) Analyze(context.Context, ModelRequest) (ModelReply, error) {
	text, err := readLimited(m.Path)
	return ModelReply{JSON: text}, err
}

type modelFinding struct {
	Path            string `json:"path"`
	Line            int    `json:"line"`
	Quote           string `json:"quote"`
	Category        string `json:"category"`
	Severity        string `json:"severity"`
	Confidence      string `json:"confidence"`
	Title           string `json:"title"`
	FailureScenario string `json:"failure_scenario"`
	Impact          string `json:"impact"`
	Suggestion      string `json:"suggestion"`
}

type modelResult struct {
	name        string
	answeredBy  string // set once a usable reply arrived
	level       string // what the reply was written for, if known
	summary     string
	terms       []Term
	walkthrough []Step
	tradeOffs   []TradeOff
	learning    []Concept
	risks       []Risk
	findings    []modelFinding
	problems    []string
}

// newModelResult has empty lists rather than nil ones, so JSON shows [] and not null.
func newModelResult() modelResult {
	return modelResult{terms: []Term{}, walkthrough: []Step{}, tradeOffs: []TradeOff{}, learning: []Concept{}, risks: []Risk{}}
}

type location struct {
	path string
	line int
}

// runModel never fails: any problem degrades to a partial review that says what is missing.
func runModel(ctx context.Context, model Model, req ModelRequest) modelResult {
	res := newModelResult()
	res.name = model.Name()
	problem := func(format string, args ...any) { res.problems = append(res.problems, fmt.Sprintf(format, args...)) }

	ctx, cancel := context.WithTimeout(ctx, modelTimeout)
	defer cancel()
	reply, err := model.Analyze(ctx, req)
	if err != nil { // the error text may hold private data, so it is not repeated
		reason := "provider error"
		var known *ModelError
		if errors.As(err, &known) {
			reason = known.Reason
		} else if errors.Is(err, context.DeadlineExceeded) {
			reason = "timeout"
		}
		problem("Model analysis unavailable (%s); deterministic results only.", reason)
		return res
	}
	res.name = cmp.Or(reply.Model, res.name)
	// Parts are decoded one by one, so a single malformed finding does not discard the rest.
	var parts map[string]json.RawMessage
	if json.Unmarshal([]byte(reply.JSON), &parts) != nil || parts == nil {
		problem("Model response was not a JSON object and was discarded.")
		return res
	}
	var head string
	if json.Unmarshal(parts["head_sha"], &head) != nil || head != req.HeadSHA {
		problem("Model response was for a different head SHA and was discarded.")
		return res
	}
	res.answeredBy = res.name
	// section decodes one optional part. A malformed part is reported, not taken for an empty one.
	section := func(name string, into any) {
		if raw, ok := parts[name]; ok && json.Unmarshal(raw, into) != nil {
			problem("The model's %s section was malformed and was discarded.", name)
		}
	}
	// each passes a list's items to keep, which reports whether the item was usable.
	each := func(name, noun string, limit int, keep func(json.RawMessage) bool) {
		var items []json.RawMessage
		section(name, &items)
		rejected := 0
		for _, raw := range items[:min(len(items), limit)] {
			if !keep(raw) {
				rejected++
			}
		}
		if rejected > 0 {
			problem("%d model %s discarded: incomplete, or the cited code does not match the diff.", rejected, noun)
		}
		if len(items) > limit {
			problem("Only the first %d of the model's %s were considered.", limit, noun)
		}
	}
	res.level = Intermediate
	section("level", &res.level)
	if !slices.Contains(Levels, res.level) {
		problem("The model response names an unknown experience level.")
		res.level = ""
	} else if res.level != req.Level {
		problem("The explanations were written for the %s level, not the requested %s level.", res.level, req.Level)
	}
	var summary string
	section("summary", &summary)
	res.summary = cleanModelText(summary)

	headLines := map[location]string{}
	byPath := map[string]*DiffFile{}
	for _, f := range req.Files {
		byPath[f.Path()] = f
		for _, l := range f.Lines {
			if l.Kind != '-' {
				headLines[location{f.Path(), l.New}] = l.Text
			}
		}
	}
	each("terms", "term(s)", maxModelTerms, func(raw json.RawMessage) bool {
		var t Term
		if json.Unmarshal(raw, &t) != nil || !cleanAll(&t.Term, &t.Meaning) {
			return false
		}
		res.terms = append(res.terms, t)
		return true
	})
	each("walkthrough", "walkthrough step(s)", maxModelSteps, func(raw json.RawMessage) bool {
		var w struct {
			Path, Title, Explanation string
			Start                    int    `json:"start_line"`
			End                      int    `json:"end_line"`
			Why                      string `json:"why_it_matters"`
		}
		if json.Unmarshal(raw, &w) != nil || byPath[w.Path] == nil || !cleanAll(&w.Title, &w.Explanation, &w.Why) {
			return false
		}
		step := Step{Source: "model:" + res.name, Path: w.Path, Title: &w.Title, Explanation: &w.Explanation, WhyItMatters: &w.Why}
		if w.Start != 0 || w.End != 0 {
			if step.Code = citedExcerpt(byPath[w.Path], w.Start, w.End); step.Code == nil {
				return false
			}
		}
		res.walkthrough = append(res.walkthrough, step)
		return true
	})
	each("trade_offs", "trade-off(s)", maxModelTradeOffs, func(raw json.RawMessage) bool {
		var t TradeOff
		if json.Unmarshal(raw, &t) != nil || !cleanAll(&t.Choice, &t.Benefit, &t.Cost, &t.Alternative) {
			return false
		}
		res.tradeOffs = append(res.tradeOffs, t)
		return true
	})
	each("learning", "learning note(s)", maxModelConcepts, func(raw json.RawMessage) bool {
		var c Concept
		if json.Unmarshal(raw, &c) != nil || !cleanAll(&c.Name, &c.Explanation, &c.TradeOff) {
			return false
		}
		res.learning = append(res.learning, c)
		return true
	})
	each("risks", "risk(s)", maxModelRisks, func(raw json.RawMessage) bool {
		var r struct {
			Path, Quote, Title, Trigger, Impact, Check string
			Line                                       int
		}
		if json.Unmarshal(raw, &r) != nil || !cited(headLines, r.Path, r.Line, r.Quote) || !cleanAll(&r.Title, &r.Trigger, &r.Impact, &r.Check) {
			return false
		}
		quote := strings.TrimSpace(headLines[location{r.Path, r.Line}])
		res.risks = append(res.risks, Risk{"model:" + res.name, r.Title, r.Trigger, r.Impact, r.Check, Evidence{r.Path, r.Line, "head", req.HeadSHA, quote}})
		return true
	})
	each("findings", "finding(s)", maxModelFindings, func(raw json.RawMessage) bool {
		f, ok := validateFinding(raw, headLines)
		if ok {
			res.findings = append(res.findings, f)
		}
		return ok
	})
	return res
}

// cleanAll cleans every text in place and reports whether all of them still say something.
func cleanAll(texts ...*string) bool {
	ok := true
	for _, s := range texts {
		*s = cleanModelText(*s)
		ok = ok && *s != ""
	}
	return ok
}

// cited reports whether the quote is exactly what the diff has on that line.
func cited(headLines map[location]string, path string, line int, quote string) bool {
	actual, ok := headLines[location{path, line}]
	quote = strings.TrimSpace(quote)
	return ok && quote != "" && quote == strings.TrimSpace(actual)
}

func cleanModelText(s string) string {
	return truncate(redactText(strings.TrimSpace(s)), maxModelText, "")
}

// validateFinding proves that the quoted line exists, not that the claim about it is right.
func validateFinding(raw json.RawMessage, headLines map[location]string) (modelFinding, bool) {
	var f modelFinding
	if json.Unmarshal(raw, &f) != nil {
		return f, false
	}
	if !cited(headLines, f.Path, f.Line, f.Quote) || !slices.Contains(severities, f.Severity) || !slices.Contains(confidences, f.Confidence) {
		return f, false
	}
	f.Quote = headLines[location{f.Path, f.Line}]
	return f, cleanAll(&f.Category, &f.Title, &f.FailureScenario, &f.Impact, &f.Suggestion)
}
