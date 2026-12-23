package prism

import (
	"fmt"
	"strings"
	"unicode"
)

const (
	maxExampleFiles = 3
	maxExampleLines = 4
	maxExampleRunes = 160
	maxChecklist    = 3
)

type exampleLine struct {
	number int
	text   string
}

type changeExample struct {
	path          string
	before, after []exampleLine
	beforeOmitted int
	afterOmitted  int
}

// changeExamples selects the first contiguous edit in up to three files.
// Call only after both sides of the diff and paths have been redacted.
func changeExamples(files []*DiffFile) []changeExample {
	var out []changeExample
	for _, f := range files {
		if f.Binary {
			continue
		}
		e := changeExample{path: f.Path()}
		started := false
		var lastOld, lastNew, hunk int
		for i, l := range f.Lines {
			for hunk < len(f.hunkStarts) && i == f.hunkStarts[hunk] {
				if started {
					goto done
				}
				hunk++
			}
			switch l.Kind {
			case '-':
				// Do not join separate edit groups or discontinuous hunks.
				if lastNew != 0 || (lastOld != 0 && l.Old != lastOld+1) {
					goto done
				}
				started, lastOld = true, l.Old
				if len(e.before) < maxExampleLines {
					e.before = append(e.before, exampleLine{l.Old, truncate(l.Text, maxExampleRunes, "…")})
				} else {
					e.beforeOmitted++
				}
			case '+':
				if lastNew != 0 && l.New != lastNew+1 {
					goto done
				}
				started, lastNew = true, l.New
				if len(e.after) < maxExampleLines {
					e.after = append(e.after, exampleLine{l.New, truncate(l.Text, maxExampleRunes, "…")})
				} else {
					e.afterOmitted++
				}
			default:
				if started {
					goto done
				}
			}
		}
	done:
		if started {
			out = append(out, e)
			if len(out) == maxExampleFiles {
				break
			}
		}
	}
	return out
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

func writeExampleSide(b *strings.Builder, title, empty string, lines []exampleLine, omitted int) {
	fmt.Fprintf(b, "**%s**\n\n", title)
	if len(lines) == 0 {
		fmt.Fprintln(b, empty)
		fmt.Fprintln(b)
		return
	}
	var content strings.Builder
	for _, l := range lines {
		fmt.Fprintf(&content, "%d | %s\n", l.number, excerptText(l.text))
	}
	// A longer fence ensures code containing Markdown cannot close the block.
	longest := 2
	for _, run := range backticks.FindAllString(content.String(), -1) {
		longest = max(longest, len(run))
	}
	fence := strings.Repeat("`", longest+1)
	fmt.Fprintf(b, "%stext\n%s%s\n\n", fence, content.String(), fence)
	if omitted > 0 {
		fmt.Fprintf(b, "%d additional changed line(s) omitted from this excerpt.\n\n", omitted)
	}
}

func writeCodeComparisons(b *strings.Builder, examples []changeExample) {
	if len(examples) == 0 {
		return
	}
	fmt.Fprintln(b, "\n## Before and after")
	fmt.Fprintln(b, "\nSelected changed lines from the first edit in up to three files. Not complete code; excerpts may be redacted or shortened. Read the full diff for context.")
	for _, e := range examples {
		fmt.Fprintf(b, "\n### %s\n\n", mdCode(e.path))
		writeExampleSide(b, "Before (base lines)", "No removed lines in this edit.", e.before, e.beforeOmitted)
		writeExampleSide(b, "After (head lines)", "No added lines in this edit.", e.after, e.afterOmitted)
	}
}

// writeReviewerChecklist turns existing evidence into a bounded human action list.
// It does not add findings, execute checks or change the recommendation.
func writeReviewerChecklist(b *strings.Builder, r Review) {
	fmt.Fprintln(b, "\n## Before merging")
	fmt.Fprintln(b, "\nReviewer checklist (not an automated approval):")
	fmt.Fprintln(b, "- [ ] Confirm this is still the PR head and inspect the full diff.")
	high := 0
	for _, f := range r.Findings {
		if f.Severity != "critical" && f.Severity != "high" && f.Severity != "medium" {
			continue
		}
		high++
		if high <= maxChecklist {
			fmt.Fprintf(b, "- [ ] Verify %s (%s): %s\n", mdText(truncate(f.Title, maxQuote, "…")), mdCode(f.ID), mdText(truncate(f.Suggestion, maxQuote, "…")))
		}
	}
	if high > maxChecklist {
		fmt.Fprintf(b, "- [ ] Review %d additional medium-or-higher finding(s) in Findings.\n", high-maxChecklist)
	}
	failed := 0
	for _, c := range r.Checks {
		if c.Status == "failed" && current(c, r.HeadSHA) {
			failed++
			if failed <= maxChecklist {
				fmt.Fprintf(b, "- [ ] Investigate failed check: %s.\n", mdText(truncate(c.Name, maxQuote, "…")))
			}
		}
	}
	if failed > maxChecklist {
		fmt.Fprintf(b, "- [ ] Investigate %d additional failed check(s) in Verification.\n", failed-maxChecklist)
	}
	for _, gap := range r.VerificationGaps[:min(len(r.VerificationGaps), maxChecklist)] {
		fmt.Fprintf(b, "- [ ] Resolve or document: %s\n", mdText(truncate(gap, maxQuote, "…")))
	}
	if len(r.VerificationGaps) > maxChecklist {
		fmt.Fprintf(b, "- [ ] Address %d additional verification gap(s) in Verification.\n", len(r.VerificationGaps)-maxChecklist)
	}
	if len(r.Reliability) > 0 {
		fmt.Fprintln(b, "- [ ] Assess the relevant failure modes and rollout or rollback considerations above.")
	}
	if r.DiffComplete == nil || !*r.DiffComplete {
		fmt.Fprintln(b, "- [ ] Establish full review coverage; diff completeness is not established.")
	}
	fmt.Fprintln(b, "- [ ] Follow required CI, code owner and human approval policies.")
}
