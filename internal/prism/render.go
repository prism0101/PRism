package prism

import (
	"fmt"
	"path"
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

// languages are the only labels a code block can get, so a file name cannot inject one.
var languages = map[string]string{
	".c": "c", ".cc": "cpp", ".cpp": "cpp", ".cs": "csharp", ".css": "css", ".go": "go", ".html": "html", ".java": "java",
	".js": "javascript", ".json": "json", ".jsx": "jsx", ".kt": "kotlin", ".php": "php", ".py": "python", ".rb": "ruby",
	".rs": "rust", ".sh": "bash", ".sql": "sql", ".swift": "swift", ".tf": "hcl", ".ts": "typescript", ".tsx": "tsx",
	".yaml": "yaml", ".yml": "yaml",
}

// excerptText preserves indentation but makes control and bidi characters visible.
func excerptText(s string) string {
	var b strings.Builder
	for _, r := range s {
		if (unicode.IsControl(r) && r != '\t') || strings.ContainsRune(bidi, r) {
			fmt.Fprintf(&b, "(U+%04X)", r)
		} else {
			b.WriteRune(r)
		}
	}
	return b.String()
}

// mdBlock fences code and keeps its indentation. The fence is longer than any run of backticks in
// the code, so the code cannot close it.
func mdBlock(filePath string, code []string) string {
	longest, lines := 2, make([]string, len(code))
	for i, text := range code {
		if lines[i] = excerptText(truncate(strings.TrimRight(text, " \t\r"), maxQuote, "…")); lines[i] == "" {
			lines[i] = " " // so blank lines in code survive the clean-up of blank lines in the report
		}
		for _, run := range backticks.FindAllString(lines[i], -1) {
			longest = max(longest, len(run))
		}
	}
	fence := strings.Repeat("`", longest+1)
	return fence + languages[strings.ToLower(path.Ext(filePath))] + "\n" + strings.Join(lines, "\n") + "\n" + fence
}

// Markdown renders a review for people: understanding first, then risks and what to do about them.
// learn adds the learning notes.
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

	line("\n## What changed?\n")
	if r.InferredSummary != nil {
		line("%s\n", mdText(*r.InferredSummary))
	}
	if r.StatedIntent != nil {
		line("**The author says:** %s\n", mdText(truncate(*r.StatedIntent, maxIntent, "…")))
	} else {
		line("**The author says:** nothing; the description is empty.\n")
	}
	if r.ExplainedBy != nil {
		reader := ""
		if r.Level != nil {
			reader = " at the " + *r.Level + " level"
		}
		line("*Explanations are by %s%s, from this diff alone. They are not verified. Code excerpts are copied from the diff.*", mdCode(*r.ExplainedBy), reader)
	}

	if len(r.Terms) > 0 {
		line("\n## Terms used in this review\n")
		for _, t := range r.Terms {
			line("- **%s:** %s", mdText(t.Term), mdText(t.Meaning))
		}
	}

	line("\n## Code walkthrough\n")
	if len(r.Walkthrough) == 0 {
		line("No code changes to walk through. See the changed files below.")
	}
	for i, s := range r.Walkthrough {
		heading := mdCode(s.Path)
		if s.Title != nil {
			heading = mdText(*s.Title)
		}
		line("### %d. %s\n", i+1, heading)
		if s.Title != nil {
			line("In %s\n", mdCode(s.Path))
		}
		if c := s.Code; c != nil {
			before, after := "Before", "After"
			if len(c.Before) == 0 {
				after = "New code"
			} else if len(c.After) == 0 {
				before = "Removed code"
			}
			if len(c.Before) > 0 {
				line("**%s** (from line %d)\n\n%s\n", before, c.OldStart, mdBlock(s.Path, c.Before))
			}
			if len(c.After) > 0 {
				line("**%s** (from line %d)\n\n%s\n", after, c.NewStart, mdBlock(s.Path, c.After))
			}
			if c.Truncated {
				line("*Excerpt cut to %d lines a side. See the diff for the rest.*\n", maxExcerptLines)
			}
		}
		if s.Explanation != nil {
			line("%s\n", mdText(*s.Explanation))
		}
		if s.WhyItMatters != nil {
			line("**Why it matters:** %s\n", mdText(*s.WhyItMatters))
		}
	}

	if len(r.TradeOffs) > 0 {
		line("\n## Design choices and trade-offs\n")
		line("*Inferred from the code. Ask the author for the actual reasons.*\n")
		for _, t := range r.TradeOffs {
			line("- **%s**", mdText(t.Choice))
			line("  - Gains: %s", mdText(t.Benefit))
			line("  - Costs: %s", mdText(t.Cost))
			line("  - Alternative: %s", mdText(t.Alternative))
		}
	}

	if learn && len(r.InferredLearning)+len(r.Learning) > 0 {
		line("\n## What you can learn\n")
		line("Optional learning, separate from merge requirements.\n")
		for _, c := range r.InferredLearning {
			line("**%s.** %s\n\n*Trade-off:* %s\n", mdText(c.Name), mdText(c.Explanation), mdText(c.TradeOff))
		}
		bullets(r.Learning, "")
	}

	line("\n## What could go wrong in production?\n")
	if len(r.Risks) > 0 {
		line("*Scenarios to prepare for, not proven defects.*\n")
	}
	for _, x := range r.Risks {
		line("- **%s** (%s)", mdText(x.Title), mdCode(x.Evidence.location()))
		line("  - When: %s", mdText(x.Trigger))
		line("  - Effect: %s", mdText(x.Impact))
	}
	if len(r.Reliability) > 0 {
		line("\nThese are checks to consider, not observed production failures.\n")
	}
	if len(r.Risks) == 0 || len(r.Reliability) > 0 {
		bullets(r.Reliability, "Not assessed beyond the findings below.")
	}

	line("\n## Findings\n")
	if len(r.Findings) == 0 {
		line("None. This is not a guarantee of quality.")
	}
	for _, f := range r.Findings {
		e := f.Evidence
		line("### %s\n", mdText(f.Title))
		line("%s severity, %s confidence, %s. %s from %s\n", f.Severity, f.Confidence, mdText(f.Category), mdCode(f.ID), mdCode(f.Source))
		line("- **Evidence:** %s at %s: %s", mdCode(e.location()), mdCode(e.SHA[:12]), mdCode(truncate(e.Quote, maxQuote, "…")))
		line("- **Failure scenario:** %s", mdText(f.FailureScenario))
		line("- **Impact:** %s", mdText(f.Impact))
		line("- **Suggested next step:** %s\n", mdText(f.Suggestion))
	}

	line("\n## Before merging\n")
	line("Reviewer checklist (not an automated approval):\n")
	for _, c := range r.Checklist {
		where := ""
		if n := len(c.Evidence); n > 0 {
			where = " (" + mdCode(c.Evidence[0])
			if n > 1 {
				where += fmt.Sprintf(" and %d more", n-1)
			}
			where += ")"
		}
		line("- [ ] %s%s", mdText(truncate(c.Action, maxIntent, "…")), where)
	}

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
	if len(r.Checks)+len(r.VerificationGaps) == 0 {
		line("No check results.")
	}

	line("\n## Changed files\n")
	line("%d file(s), +%d −%d\n", len(r.Files), added, removed)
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
	}
	line("\n## Limitations\n")
	bullets(r.Limitations, "")
	return blankLines.ReplaceAllString(b.String(), "\n\n")
}
