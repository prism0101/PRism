package prism

import (
	"fmt"
	"slices"
)

const (
	maxExcerptLines = 40 // on each side of a before-and-after excerpt
	maxAutoSteps    = 5  // excerpts shown when no model chose them
	autoContext     = 2  // unchanged lines kept on each side of an automatic excerpt
)

// hunks splits a file's lines where the line numbers jump, so an excerpt never hides a gap.
func hunks(lines []Line) [][]Line {
	var out [][]Line
	start, nextOld, nextNew := 0, 0, 0
	for i, l := range lines {
		if l.Old != 0 && nextOld != 0 && l.Old != nextOld || l.New != 0 && nextNew != 0 && l.New != nextNew {
			out = append(out, lines[start:i])
			start, nextOld, nextNew = i, 0, 0
		}
		if l.Old != 0 {
			nextOld = l.Old + 1
		}
		if l.New != 0 {
			nextNew = l.New + 1
		}
	}
	if start < len(lines) {
		out = append(out, lines[start:])
	}
	return out
}

func isChange(l Line) bool { return l.Kind != ' ' }

// citedExcerpt returns the code between two head line numbers, with any removed lines beside them.
// It is nil if the range is not one unbroken part of the diff or holds no change.
func citedExcerpt(f *DiffFile, first, last int) *Excerpt {
	for _, h := range hunks(f.Lines) {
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
		for _, h := range hunks(f.Lines) {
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

// checklist turns findings, risks and gaps into things to do before merging. Items that ask for the
// same action are merged, so a rule that matched many lines is one task.
func checklist(pr PullRequest, findings []Finding, risks []Risk, gaps []string) []ChecklistItem {
	items := []ChecklistItem{}
	add := func(action, source string, evidence ...string) {
		i := slices.IndexFunc(items, func(c ChecklistItem) bool { return c.Action == action })
		if i < 0 {
			items = append(items, ChecklistItem{Action: action, Source: source, Evidence: []string{}})
			i = len(items) - 1
		}
		for _, e := range evidence {
			if !slices.Contains(items[i].Evidence, e) {
				items[i].Evidence = append(items[i].Evidence, e)
			}
		}
	}
	for _, c := range pr.Checks {
		if c.Status == "failed" && current(c, pr.HeadSHA) {
			add("Fix or explain the failed check: "+c.Name, "check")
		}
	}
	for _, f := range findings {
		if f.Severity != "low" && f.Severity != "info" {
			add(f.Suggestion, f.Source, f.Evidence.location())
		}
	}
	for _, r := range risks {
		add(r.Check, r.Source, r.Evidence.location())
	}
	for _, g := range gaps {
		add("Close this gap: "+g, "verification")
	}
	return items
}

func (e Evidence) location() string { return fmt.Sprintf("%s:%d", e.Path, e.Line) }
