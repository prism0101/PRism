package prism

import (
	"cmp"
	"context"
	"fmt"
	"slices"
	"strings"
)

// Build parses, redacts, analyzes and validates a pull request. model may be nil. level is one of
// Levels, or empty for the default.
func Build(ctx context.Context, pr PullRequest, model Model, level string) Review {
	return BuildLike(ctx, pr, model, level, nil)
}

// BuildLike is Build for another reader of an earlier review. The model's risks and findings are the
// earlier ones, reworded for this level; every run would otherwise pick its own. earlier may be nil.
func BuildLike(ctx context.Context, pr PullRequest, model Model, level string, earlier *Review) Review {
	files, incomplete := parseDiff(pr.Diff)
	if pr.ChangedFiles != nil {
		var missing []string
		for _, p := range *pr.ChangedFiles {
			if !slices.ContainsFunc(files, func(f *DiffFile) bool { return f.Path() == p }) {
				missing = append(missing, p)
			}
		}
		if len(missing) > 0 {
			slices.Sort(missing)
			incomplete = append(incomplete, "Changed files absent from the diff: "+strings.Join(slices.Compact(missing), ", "))
		}
	}

	// Rules run locally on the original text. Everything after redaction, including models and
	// output, sees only the redacted text.
	ruled := runRules(files)
	for i, warning := range incomplete { // warnings name files
		incomplete[i] = redactText(warning)
	}
	var matches []match
	for _, h := range redactFiles(files) {
		m := match{rule: secretRule, file: h.file, line: &h.line, severity: secretRule.severity, confidence: h.confidence}
		if isDemo(classify(h.file.Path())) {
			m.confidence = "medium" // still high severity: a credential in a test file can be live
		}
		matches = append(matches, m)
	}
	hidden := redactPaths(files) // last, because the steps above need the real file type
	matches = append(matches, ruled...)
	title, body := redactText(pr.Title), ""
	if strings.TrimSpace(pr.Body) != "" {
		body = redactText(pr.Body)
	}

	pr.Checks = append([]Check{}, pr.Checks...) // copied, so the caller's slice is not changed
	for i := range pr.Checks {
		pr.Checks[i].Name = redactText(pr.Checks[i].Name) // hosts let anyone with write access name a check
	}

	res := newModelResult()
	if model != nil {
		req := ModelRequest{BaseSHA: pr.BaseSHA, HeadSHA: pr.HeadSHA, Title: title, Body: body, Files: files, Level: cmp.Or(level, Intermediate)}
		var problems []string
		if earlier != nil {
			problems = req.reuse(earlier)
		}
		res = runModel(ctx, model, req)
		res.problems = append(problems, res.problems...)
	}

	findings := buildFindings(pr.HeadSHA, matches, res.findings, res.name)
	changes, kinds := []FileChange{}, map[string]bool{}
	limitations, unreviewed := incomplete, len(incomplete) > 0
	if hidden > 0 {
		limitations, unreviewed = append(limitations, fmt.Sprintf("Likely credentials in %d file name(s) were hidden; check whether they are live.", hidden)), true
	}
	for _, f := range files {
		c := FileChange{
			Path: f.Path(), Status: f.Status, Kind: classify(f.Path()), Added: f.count('+'), Removed: f.count('-'),
			Sections: dedupe(f.Sections),
		}
		if f.OldPath != f.Path() {
			c.OldPath = optional(f.OldPath)
		}
		changes, kinds[c.Kind] = append(changes, c), true
		if f.Binary {
			limitations, unreviewed = append(limitations, "Binary file not reviewed: "+f.Path()), true
		}
	}
	limitations = append(limitations, res.problems...)
	steps := res.walkthrough
	if len(steps) == 0 {
		var note string
		if steps, note = autoSteps(files); note != "" {
			limitations = append(limitations, note)
		}
	}
	var complete *bool
	if known := len(incomplete) == 0; !known || pr.ChangedFiles != nil {
		complete = &known
	}
	if pr.ChangedFiles == nil {
		limitations = append(limitations, "No changed-file list was supplied, so whole files missing from the diff would go unnoticed.")
	}
	if model == nil {
		limitations = append(limitations, "No model was used: the walkthrough shows the changed code but does not explain it.")
		if level != "" {
			limitations = append(limitations, fmt.Sprintf("The %s level had no effect on explanations, because only a model writes them.", level))
		}
	}
	limitations = append(limitations, "Only diff text was analyzed; callers, runtime behavior and repository history were not.")

	var learning, reliability []string
	for _, m := range matches {
		learning = append(learning, m.rule.learning)
	}
	for _, r := range reliabilityNotes {
		if kinds[r.kind] {
			reliability = append(reliability, r.note)
		}
	}
	gaps := verificationGaps(pr, changes)
	return Review{
		SchemaVersion: SchemaVersion, BaseSHA: pr.BaseSHA, HeadSHA: pr.HeadSHA, Title: title,
		StatedIntent: optional(body), InferredSummary: optional(res.summary), DiffComplete: complete,
		ExplainedBy: optional(res.answeredBy), Level: optional(res.level), Terms: res.terms, Files: changes, Walkthrough: steps, TradeOffs: res.tradeOffs, Risks: res.risks,
		Checklist: checklist(pr, findings, res.risks, gaps, dedupe(reliability), complete),
		Findings:  findings, Learning: dedupe(learning), InferredLearning: res.learning, Reliability: dedupe(reliability),
		Checks: pr.Checks, VerificationGaps: gaps, Limitations: limitations,
		Recommendation: recommend(pr, findings, gaps, unreviewed),
	}
}

func optional(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

func buildFindings(sha string, matches []match, fromModel []modelFinding, modelName string) []Finding {
	out := []Finding{}
	type key struct {
		location
		category string
	}
	seen := map[key]bool{}
	for _, m := range matches {
		e := Evidence{m.file.Path(), m.line.New, "head", sha, strings.TrimSpace(m.line.Text)}
		seen[key{location{e.Path, e.Line}, m.rule.category}] = true
		out = append(out, Finding{
			Source: "rule:" + m.rule.name, Category: m.rule.category, Severity: m.severity, Confidence: m.confidence,
			Title: m.rule.title, Evidence: e, FailureScenario: m.rule.scenario, Impact: m.rule.impact, Suggestion: m.rule.suggestion,
		})
	}
	// Rules come first, so a model repeating a rule's finding is the one dropped.
	for _, f := range fromModel {
		k := key{location{f.Path, f.Line}, f.Category}
		if seen[k] {
			continue
		}
		seen[k] = true
		out = append(out, Finding{
			Source: cmp.Or(f.source, "model:"+modelName), Category: f.Category, Severity: f.Severity, Confidence: f.Confidence, Title: f.Title,
			Evidence:        Evidence{f.Path, f.Line, "head", sha, strings.TrimSpace(f.Quote)},
			FailureScenario: f.FailureScenario, Impact: f.Impact, Suggestion: f.Suggestion,
		})
	}
	slices.SortStableFunc(out, func(a, b Finding) int {
		return cmp.Or(cmp.Compare(a.Evidence.Path, b.Evidence.Path), cmp.Compare(a.Evidence.Line, b.Evidence.Line))
	})
	counts := map[[4]string]int{}
	for i := range out {
		f := &out[i]
		k := [4]string{f.Source, f.Category, f.Evidence.Path, f.Evidence.Quote}
		f.ID = findingID(k[0], k[1], k[2], k[3], counts[k])
		counts[k]++
	}
	slices.SortStableFunc(out, func(a, b Finding) int {
		return cmp.Compare(slices.Index(severities, a.Severity), slices.Index(severities, b.Severity))
	})
	return out
}

func current(c Check, head string) bool { return c.SHA != nil && *c.SHA == head }

func verificationGaps(pr PullRequest, changes []FileChange) []string {
	gaps := []string{}
	if len(pr.Checks) == 0 {
		gaps = append(gaps, "No check results were supplied, so test status is unknown.")
	} else if !slices.ContainsFunc(pr.Checks, func(c Check) bool { return c.Status != "skipped" && c.Status != "neutral" }) {
		gaps = append(gaps, "Every supplied check was skipped or neutral, so test status is unknown.")
	}
	for _, c := range pr.Checks {
		if !current(c, pr.HeadSHA) {
			gaps = append(gaps, fmt.Sprintf("Check '%s' is not tied to the reviewed head SHA, so its result was not counted.", c.Name))
		} else if c.Status == "unavailable" || c.Status == "not_run" {
			gaps = append(gaps, fmt.Sprintf("Check '%s' has no result (%s).", c.Name, c.Status))
		}
	}
	code, tests := false, false
	var deleted []string
	for _, c := range changes {
		switch {
		case c.Kind == "test" && c.Status == "deleted":
			deleted = append(deleted, "Test file deleted: "+c.Path)
		case c.Status == "deleted":
		case c.Kind == "test":
			tests = true
		case c.Kind == "source" || c.Kind == "migration":
			code = true
		}
	}
	if code && !tests {
		gaps = append(gaps, "Source or migration files changed but no test file did; existing tests may still cover this.")
	}
	return append(gaps, deleted...)
}

// recommend is a fixed policy. Model output can ask for investigation but never decide the outcome.
func recommend(pr PullRequest, findings []Finding, gaps []string, unreviewed bool) Recommendation {
	reasons := []string{}
	for _, c := range pr.Checks {
		if c.Status == "failed" && current(c, pr.HeadSHA) {
			reasons = append(reasons, "Check failed on the reviewed head: "+c.Name)
		}
	}
	other := 0
	for _, f := range findings {
		serious := f.Severity == "critical" || f.Severity == "high"
		if serious && f.Confidence == "high" && strings.HasPrefix(f.Source, "rule:") {
			reasons = append(reasons, fmt.Sprintf("%s (%s)", f.Title, f.ID))
		} else if serious || f.Severity == "medium" {
			other++
		}
	}
	status := NoBlocking
	if len(reasons) > 0 {
		status = Changes
	}
	if other > 0 {
		reasons = append(reasons, fmt.Sprintf("%d further finding(s) of medium or higher severity need confirming", other))
	}
	if unreviewed {
		reasons = append(reasons, "Part of the change could not be reviewed")
	}
	if len(gaps) > 0 {
		reasons = append(reasons, fmt.Sprintf("%d verification gap(s) remain", len(gaps)))
	}
	if status == NoBlocking && len(reasons) > 0 {
		status = Investigate
	}
	if len(reasons) == 0 {
		reasons = append(reasons, "No rule matched and no supplied check failed; this is not proof of safety")
	}
	return Recommendation{Status: status, Reasons: reasons, Advisory: true}
}
