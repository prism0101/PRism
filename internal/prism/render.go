package prism

import (
	"fmt"
	"regexp"
	"strings"
	"unicode"
)

const (
	maxIntent = 600
	maxQuote  = 300
	// Invisible characters that reorder text and can disguise code.
	bidi = "\u200e\u200f\u061c\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069"
)

var (
	statusText = map[string]string{
		NoBlocking:  "No blocking concerns found in the reviewed scope",
		Investigate: "Needs investigation",
		Changes:     "Changes recommended",
	}
	markup     = regexp.MustCompile("([\\\\`*_\\[\\]<>|#~!&])")
	backticks  = regexp.MustCompile("`+")
	blankLines = regexp.MustCompile(`\n{3,}`)
	autolinks  = strings.NewReplacer("@", "@\u200b", "://", ":\u200b//", "www.", "www\u200b.")
)

// visible returns one line, with control and text-reordering characters spelled out.
func visible(s string) string {
	var b strings.Builder
	for _, r := range strings.Join(strings.Fields(s), " ") {
		if unicode.IsControl(r) || strings.ContainsRune(bidi, r) {
			fmt.Fprintf(&b, "(U+%04X)", r)
		} else {
			b.WriteRune(r)
		}
	}
	return b.String()
}

// mdText escapes markup and HTML, and breaks mentions and autolinks. All PR and model text is untrusted.
func mdText(s string) string { return autolinks.Replace(markup.ReplaceAllString(visible(s), `\$1`)) }

func mdCode(s string) string {
	s = visible(s)
	if s == "" {
		return "(blank line)"
	}
	longest := 0
	for _, run := range backticks.FindAllString(s, -1) {
		longest = max(longest, len(run))
	}
	fence, pad := strings.Repeat("`", longest+1), ""
	if s[0] == '`' || s[len(s)-1] == '`' {
		pad = " "
	}
	return fence + pad + s + pad + fence
}

// Markdown renders a review for people. learn adds selected code comparisons and learning notes.
func Markdown(r Review, learn bool) string {
	var b strings.Builder
	line := func(format string, args ...any) { fmt.Fprintf(&b, format+"\n", args...) }
	bullets := func(items []string, empty string) {
		for _, i := range items {
			line("- %s", mdText(i))
		}
		if len(items) == 0 {
			line("%s", empty)
		}
	}
	complete := "not verified"
	if r.DiffComplete != nil {
		complete = map[bool]string{true: "no known gaps", false: "**no**"}[*r.DiffComplete]
	}
	added, removed := 0, 0
	for _, f := range r.Files {
		added, removed = added+f.Added, removed+f.Removed
	}

	line("# PRism review: %s\n", mdText(r.Title))
	line("**Advisory: %s.** The merge decision is yours.\n", statusText[r.Recommendation.Status])
	bullets(r.Recommendation.Reasons, "")
	line("\nReviewed %s → %s. Diff complete: %s.", mdCode(r.BaseSHA[:12]), mdCode(r.HeadSHA[:12]), complete)

	line("\n## What changed\n")
	line("- **Size:** %d file(s), +%d −%d", len(r.Files), added, removed)
	line("- **Review focus:** %d finding(s), %d verification gap(s). Findings are claims to verify, not proven defects.", len(r.Findings), len(r.VerificationGaps))
	if r.StatedIntent != nil {
		line("- **Author's stated intent (not verified):** %s", mdText(truncate(*r.StatedIntent, maxIntent, "…")))
	} else {
		line("- **Author's stated intent:** unknown, no description given")
	}
	if r.InferredSummary != nil {
		line("- **Model's inferred summary (not verified):** %s", mdText(*r.InferredSummary))
	}

	line("\n## Walkthrough\n")
	line("Start with the affected files and compare the author’s intent with the actual behavior.\n")
	for _, f := range r.Files {
		moved := ""
		if f.OldPath != nil {
			moved = " (from " + mdCode(*f.OldPath) + ")"
		}
		line("- %s%s: %s %s file, +%d −%d", mdCode(f.Path), moved, f.Status, f.Kind, f.Added, f.Removed)
		if n := min(len(f.Sections), 5); n > 0 {
			parts := make([]string, n)
			for i := range parts {
				parts[i] = mdCode(f.Sections[i])
			}
			line("  - In: %s", strings.Join(parts, ", "))
		}
		if f.Explanation != nil {
			line("  - Inferred: %s", mdText(*f.Explanation))
		}
	}

	if learn {
		writeCodeComparisons(&b, r.changeExamples)
	}

	line("\n## Findings\n")
	if len(r.Findings) == 0 {
		line("None. This is not a guarantee of quality.")
	}
	for _, f := range r.Findings {
		e := f.Evidence
		line("### %s\n", mdText(f.Title))
		line("%s severity, %s confidence, %s. %s from %s\n", f.Severity, f.Confidence, mdText(f.Category), mdCode(f.ID), mdCode(f.Source))
		line("- **Evidence:** %s at %s: %s", mdCode(fmt.Sprintf("%s:%d", e.Path, e.Line)), mdCode(e.SHA[:12]), mdCode(truncate(e.Quote, maxQuote, "…")))
		line("- **Failure scenario:** %s", mdText(f.FailureScenario))
		line("- **Impact:** %s", mdText(f.Impact))
		line("- **Suggested next step:** %s\n", mdText(f.Suggestion))
	}

	line("\n## Reliability\n")
	line("These are checks to consider, not observed production failures.\n")
	bullets(r.Reliability, "No path-based considerations. Blast radius was not assessed.")
	line("\n## Verification\n")
	for _, c := range r.Checks {
		where := "**not the reviewed head**"
		if current(c, r.HeadSHA) {
			where = "reviewed head"
		}
		line("- %s: %s (%s)", mdText(c.Name), strings.ReplaceAll(c.Status, "_", " "), where)
	}
	for _, g := range r.VerificationGaps {
		line("- Gap: %s", mdText(g))
	}
	writeReviewerChecklist(&b, r)
	if learn {
		line("\n## Learning\n")
		line("Optional learning, separate from merge requirements.\n")
		for _, n := range r.InferredLearning {
			line("- From the model, not verified: %s", mdText(n))
		}
		if len(r.Learning) > 0 || len(r.InferredLearning) == 0 {
			bullets(r.Learning, "No learning notes for this change.")
		}
	}
	line("\n## Limitations\n")
	bullets(r.Limitations, "")
	return blankLines.ReplaceAllString(b.String(), "\n\n")
}
