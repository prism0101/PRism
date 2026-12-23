package prism

import (
	"fmt"
	"slices"
)

const (
	maxExcerptLines = 40 // on each side of a before-and-after excerpt
	maxAutoSteps    = 5  // excerpts shown when no model chose them
	autoContext     = 2  // unchanged lines kept on each side of an automatic excerpt
	maxChecklist    = 3  // items of one kind; the rest are counted
)

// hunks splits a file's lines at the diff's own hunk boundaries, so an excerpt never joins
// unrelated edits or hides a gap.
func hunks(f *DiffFile) [][]Line {
	var out [][]Line
	for i, start := range f.hunkStarts {
		end := len(f.Lines)
		if i+1 < len(f.hunkStarts) {
			end = f.hunkStarts[i+1]
		}
		if start < end {
			out = append(out, f.Lines[start:end])
		}
	}
	return out
}

func isChange(l Line) bool { return l.Kind != ' ' }

// citedExcerpt returns the code between two head line numbers, with any removed lines beside them.
// It is nil if the range is not one unbroken part of the diff or holds no change.
func citedExcerpt(f *DiffFile, first, last int) *Excerpt {
	for _, h := range hunks(f) {
		lo := slices.IndexFunc(h, func(l Line) bool { return l.New != 0 && l.New == first })
		hi := slices.IndexFunc(h, func(l Line) bool { return l.New != 0 && l.New == last })
		if lo < 0 || hi < lo {
			continue
		}
		for lo > 0 && h[lo-1].Kind == '-' {
			lo--
		}
		for hi+1 < len(h) && h[hi+1].Kind == '-' {
			hi++
		}
		if rows := h[lo : hi+1]; slices.ContainsFunc(rows, isChange) {
			return newExcerpt(rows)
		}
	}
	return nil
}

// newExcerpt copies both sides from the diff. A side with no changed lines is left empty, because
// repeating only its context would suggest that something was there to compare.
func newExcerpt(rows []Line) *Excerpt {
	e := &Excerpt{Before: []string{}, After: []string{}}
	has := func(kind byte) bool { return slices.ContainsFunc(rows, func(l Line) bool { return l.Kind == kind }) }
	removed, added := has('-'), has('+')
	for _, l := range rows {
		if removed && l.Kind != '+' {
			if len(e.Before) == 0 {
				e.OldStart = l.Old
			}
			e.Before = append(e.Before, l.Text)
		}
		if added && l.Kind != '-' {
			if len(e.After) == 0 {
				e.NewStart = l.New
			}
			e.After = append(e.After, l.Text)
		}
	}
	// Each side is cut on its own, so a long removal cannot hide what replaced it.
	for _, side := range []*[]string{&e.Before, &e.After} {
		if len(*side) > maxExcerptLines {
			*side, e.Truncated = (*side)[:maxExcerptLines], true
		}
	}
	return e
}

// autoSteps shows the first changed parts without explaining them, so before-and-after code does
// not depend on having a model. It returns a note if some parts were left out.
func autoSteps(files []*DiffFile) ([]Step, string) {
	steps, total := []Step{}, 0
	for _, f := range files {
		switch classify(f.Path()) {
		case "test", "docs", "example", "dependency":
			continue
		}
		for _, h := range hunks(f) {
			first := slices.IndexFunc(h, isChange)
			if first < 0 {
				continue
			}
			last := len(h) - 1
			for !isChange(h[last]) {
				last--
			}
			if total++; len(steps) < maxAutoSteps {
				rows := h[max(0, first-autoContext):min(len(h), last+1+autoContext)]
				steps = append(steps, Step{Source: "diff", Path: f.Path(), Code: newExcerpt(rows)})
			}
		}
	}
	if total > len(steps) {
		return steps, fmt.Sprintf("The walkthrough shows the first %d of %d changed sections, in diff order rather than by importance.", len(steps), total)
	}
	return steps, ""
}

// checklist turns existing evidence into a bounded list for the reviewer. It adds no findings, runs
// no checks and does not change the recommendation. Items that ask for the same action are merged,
// so a rule that matched many lines is one task.
func checklist(pr PullRequest, findings []Finding, risks []Risk, gaps, reliability []string, complete *bool) []ChecklistItem {
	item := func(source, action string, evidence ...string) ChecklistItem {
		return ChecklistItem{Action: action, Source: source, Evidence: append([]string{}, evidence...)}
	}
	items := []ChecklistItem{item("policy", "Confirm this is still the PR head and inspect the full diff.")}
	addAll := func(group []ChecklistItem, limit int, more string) {
		var merged []ChecklistItem
		for _, c := range group {
			i := slices.IndexFunc(merged, func(m ChecklistItem) bool { return m.Action == c.Action })
			if i < 0 {
				merged = append(merged, c)
			} else {
				merged[i].Evidence = append(merged[i].Evidence, c.Evidence...)
			}
		}
		shown := min(len(merged), limit)
		items = append(items, merged[:shown]...)
		if rest := len(merged) - shown; rest > 0 {
			items = append(items, item("policy", fmt.Sprintf(more, rest)))
		}
	}

	var failed, serious, prepare, open []ChecklistItem
	for _, c := range pr.Checks {
		if c.Status == "failed" && current(c, pr.HeadSHA) {
			failed = append(failed, item("check", "Investigate failed check: "+c.Name+"."))
		}
	}
	for _, f := range findings {
		if f.Severity != "low" && f.Severity != "info" {
			serious = append(serious, item(f.Source, "Verify "+f.Title+": "+f.Suggestion, f.Evidence.location()))
		}
	}
	for _, r := range risks {
		prepare = append(prepare, item(r.Source, r.Check, r.Evidence.location()))
	}
	for _, g := range gaps {
		open = append(open, item("verification", "Resolve or document: "+g))
	}
	addAll(failed, maxChecklist, "Investigate %d more failed check(s) in Verification.")
	addAll(serious, maxChecklist, "Review %d more item(s) of medium or higher severity in Findings.")
	addAll(prepare, maxModelRisks, "Prepare for %d more risk(s).")
	addAll(open, maxChecklist, "Address %d more gap(s) in Verification.")
	if len(reliability) > 0 {
		items = append(items, item("policy", "Assess the relevant failure modes and rollout or rollback considerations above."))
	}
	if complete == nil || !*complete {
		items = append(items, item("policy", "Establish full review coverage; diff completeness is not established."))
	}
	return append(items, item("policy", "Follow required CI, code owner and human approval policies."))
}

func (e Evidence) location() string { return fmt.Sprintf("%s:%d", e.Path, e.Line) }
