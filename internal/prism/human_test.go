package prism

import (
	"strings"
	"testing"
)

func TestHumanReviewCodeComparison(t *testing.T) {
	diff := gitDiff("cache.py", "@@ -10,2 +10,3 @@\n-    value = fetch()\n+    value = cache.get(key)\n+    if value is None: value = fetch()\n     return value\n")
	r := build(testPR(diff))
	plain, learned := Markdown(r, false), Markdown(r, true)
	for _, want := range []string{"## What changed", "## Before merging", "- [ ] Confirm this is still the PR head"} {
		if !strings.Contains(plain, want) {
			t.Errorf("missing %q from concise review", want)
		}
	}
	if strings.Contains(plain, "## Before and after") || strings.Contains(plain, "## Learning") {
		t.Error("code comparisons and education should be optional")
	}
	for _, want := range []string{"## Before and after", "Before (base lines)", "10 |     value = fetch()", "After (head lines)", "10 |     value = cache.get(key)", "11 |     if value is None: value = fetch()", "Optional learning, separate from merge requirements"} {
		if !strings.Contains(learned, want) {
			t.Errorf("missing %q from learning review", want)
		}
	}
	if strings.Contains(toJSON(t, r), "value = cache.get") {
		t.Error("presentation-only examples must not change the JSON schema")
	}
}

func TestHumanReviewExamplesAreRedactedAndBounded(t *testing.T) {
	diff := gitDiff("secrets.py", "@@ -1 +1,6 @@\n-password = \"oldsecret123\"\n+password = \"newsecret456\"\n+one\n+two\n+three\n+four\n+five\n")
	diff += added("second.py", strings.Repeat("x", 1000))
	diff += added("third.py", "x = 1")
	diff += added("fourth.py", "x = 2")
	r := build(testPR(diff))
	out := Markdown(r, true)
	for _, secret := range []string{"oldsecret123", "newsecret456", strings.Repeat("x", 161)} {
		if strings.Contains(out, secret) {
			t.Errorf("unredacted or unbounded example: %q", secret)
		}
	}
	if len(r.changeExamples) != maxExampleFiles || !strings.Contains(out, "2 additional changed line(s) omitted") {
		t.Errorf("expected bounded excerpts: %+v", r.changeExamples)
	}
	if strings.Contains(out, "### `fourth.py`") {
		t.Error("fourth file should not have a code example")
	}
	if !strings.Contains(out, "No removed lines in this edit.") || !strings.Contains(out, "[REDACTED]") {
		t.Error("missing added-only label or redaction")
	}
}

func TestHumanReviewExampleCannotBreakMarkdownFence(t *testing.T) {
	r := build(testPR(added("sample.txt", "````<script>bad</script>", "a\u202eb")))
	out := Markdown(r, true)
	if !strings.Contains(out, "`````text\n1 | ````<script>bad</script>") || !strings.Contains(out, "a(U+202E)b") || strings.Contains(out, "\u202e") {
		t.Error(out)
	}
}

func TestHumanReviewerChecklistUsesEvidence(t *testing.T) {
	pr := testPR(added("a.py", "get(u, verify=False)"))
	pr.Checks = []Check{check("failed", headSHA), {Name: "old-ci", Status: "passed", SHA: optional(baseSHA)}}
	r := build(pr)
	out := Markdown(r, false)
	for _, want := range []string{"- [ ] Verify ", r.Findings[0].ID, "- [ ] Investigate failed check: ci.", "- [ ] Resolve or document: Check 'old-ci'", "diff completeness is not established", "The merge decision is yours."} {
		if !strings.Contains(out, want) {
			t.Errorf("missing %q", want)
		}
	}
	if r.Recommendation.Status != Changes {
		t.Errorf("presentation must not change recommendation: %+v", r.Recommendation)
	}
}

func TestHumanReviewDoesNotPairSeparateHunks(t *testing.T) {
	diff := gitDiff("a.py", "@@ -1 +0,0 @@\n-oldA()\n@@ -10,0 +10 @@\n+newB()\n")
	r := build(testPR(diff))
	if len(r.changeExamples) != 1 || len(r.changeExamples[0].before) != 1 || len(r.changeExamples[0].after) != 0 {
		t.Fatalf("unrelated hunks were paired: %+v", r.changeExamples)
	}
	if !strings.Contains(Markdown(r, true), "No added lines in this edit.") {
		t.Error("deletion-only excerpt needs an explicit label")
	}
}
