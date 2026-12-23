package prism

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
)

const (
	maxModelFindings = 20
	maxModelText     = 1000
	modelTimeout     = 2 * time.Minute
)

// ModelRequest is everything a model may see. The text is already redacted (best effort).
type ModelRequest struct {
	BaseSHA, HeadSHA, Title, Body string
	Files                         []*DiffFile
}

// Model is the provider boundary. Its output is untrusted: it is kept only where it matches the
// reviewed diff. Analyze returns a JSON object and must honor ctx and bound its cost and retries:
//
//	{"head_sha": str, "summary": str?, "walkthrough": [{"path", "explanation"}]?,
//	 "findings": [{"path", "line", "quote", "category", "severity", "confidence",
//	               "title", "failure_scenario", "impact", "suggestion"}]?}
type Model interface {
	Name() string
	Analyze(ctx context.Context, req ModelRequest) (string, error)
}

// RecordedModel replays a saved response for offline tests and demos. It calls no provider.
type RecordedModel struct{ Path string }

// Name identifies the model in finding sources.
func (RecordedModel) Name() string { return "recorded" }

// Analyze returns the saved response.
func (m RecordedModel) Analyze(context.Context, ModelRequest) (string, error) {
	return readLimited(m.Path)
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
	summary     string
	walkthrough map[string]string
	findings    []modelFinding
	problems    []string
}

type location struct {
	path string
	line int
}

// runModel never fails: any problem degrades to a partial review that says what is missing.
func runModel(ctx context.Context, model Model, req ModelRequest) modelResult {
	res := modelResult{walkthrough: map[string]string{}}
	problem := func(format string, args ...any) { res.problems = append(res.problems, fmt.Sprintf(format, args...)) }

	ctx, cancel := context.WithTimeout(ctx, modelTimeout)
	defer cancel()
	reply, err := model.Analyze(ctx, req)
	if err != nil { // the error text may hold private data, so it is not repeated
		reason := "provider error"
		if errors.Is(err, context.DeadlineExceeded) {
			reason = "timeout"
		}
		problem("Model analysis unavailable (%s); deterministic results only.", reason)
		return res
	}
	// Parts are decoded one by one, so a single malformed finding does not discard the rest.
	var parts map[string]json.RawMessage
	if json.Unmarshal([]byte(reply), &parts) != nil || parts == nil {
		problem("Model response was not a JSON object and was discarded.")
		return res
	}
	var head string
	if json.Unmarshal(parts["head_sha"], &head) != nil || head != req.HeadSHA {
		problem("Model response was for a different head SHA and was discarded.")
		return res
	}
	// section decodes one optional part. A malformed part is reported, not taken for an empty one.
	section := func(name string, into any) {
		if raw, ok := parts[name]; ok && json.Unmarshal(raw, into) != nil {
			problem("The model's %s section was malformed and was discarded.", name)
		}
	}
	var summary string
	var walkthrough, items []json.RawMessage
	section("summary", &summary)
	section("walkthrough", &walkthrough)
	section("findings", &items)
	res.summary = cleanModelText(summary)

	headLines := map[location]string{}
	paths := map[string]bool{}
	for _, f := range req.Files {
		paths[f.Path()] = true
		for _, l := range f.Lines {
			if l.Kind != '-' {
				headLines[location{f.Path(), l.New}] = l.Text
			}
		}
	}
	for _, raw := range walkthrough {
		var w struct{ Path, Explanation string }
		if json.Unmarshal(raw, &w) == nil && paths[w.Path] {
			if text := cleanModelText(w.Explanation); text != "" {
				res.walkthrough[w.Path] = text
			}
		}
	}
	rejected := 0
	for _, raw := range items[:min(len(items), maxModelFindings)] {
		if f, ok := validateFinding(raw, headLines); ok {
			res.findings = append(res.findings, f)
		} else {
			rejected++
		}
	}
	if rejected > 0 {
		problem("%d model finding(s) discarded: malformed, or the cited line and quote do not match the diff.", rejected)
	}
	if len(items) > maxModelFindings {
		problem("Only the first %d model findings were considered.", maxModelFindings)
	}
	return res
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
	actual, ok := headLines[location{f.Path, f.Line}]
	quote := strings.TrimSpace(f.Quote)
	if !ok || quote == "" || quote != strings.TrimSpace(actual) ||
		!slices.Contains(severities, f.Severity) || !slices.Contains(confidences, f.Confidence) {
		return f, false
	}
	f.Quote = actual
	for _, s := range []*string{&f.Category, &f.Title, &f.FailureScenario, &f.Impact, &f.Suggestion} {
		if *s = cleanModelText(*s); *s == "" {
			return f, false
		}
	}
	return f, true
}
