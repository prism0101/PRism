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
	for _, want := range []string{"**Before** (from line 10)", "    value = fetch()\n", "**After** (from line 10)", "    value = cache.get(key)\n    if value is None: value = fetch()\n"} {
		if !strings.Contains(plain, want) {
			t.Errorf("missing %q: before and after must not depend on --learn", want)
		}
	}
	if learned != plain {
		t.Error("--learn changed a report that has no learning notes")
	}
	tls := build(testPR(added("a.py", "get(u, verify=False)")))
	if strings.Contains(Markdown(tls, false), "What you can learn") || !strings.Contains(Markdown(tls, true), "Optional learning, separate from merge requirements") {
		t.Error("education should be optional and separate from merge requirements")
	}
}

func TestHumanReviewExamplesAreRedactedAndBounded(t *testing.T) {
	diff := gitDiff("secrets.py", "@@ -1 +1,6 @@\n-password = \"oldsecret123\"\n+password = \"newsecret456\"\n+one\n+two\n+three\n+four\n+five\n")
	diff += added("second.py", strings.Repeat("x", 1000))
	for _, name := range []string{"third.py", "fourth.py", "fifth.py", "sixth.py"} {
		diff += added(name, "x = 1")
	}
	r := build(testPR(diff))
	out := Markdown(r, true)
	for _, secret := range []string{"oldsecret123", "newsecret456", strings.Repeat("x", maxQuote+1)} {
		if strings.Contains(out, secret) {
			t.Errorf("unredacted or unbounded example: %q", secret)
		}
	}
	if len(r.Walkthrough) != maxAutoSteps || strings.Contains(out, "`sixth.py`\n\n**New code**") {
		t.Errorf("expected bounded excerpts: %+v", r.Walkthrough)
	}
	if !strings.Contains(out, "**New code**") || !strings.Contains(out, "[REDACTED]") {
		t.Error("missing added-only label or redaction")
	}
}

func TestHumanReviewExampleCannotBreakMarkdownFence(t *testing.T) {
	r := build(testPR(added("sample.js", "````<script>bad</script>", "a\u202eb")))
	out := Markdown(r, true)
	if !strings.Contains(out, "`````javascript\n````<script>bad</script>") || !strings.Contains(out, "a(U+202E)b") || strings.Contains(out, "\u202e") {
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
	if len(r.Walkthrough) != 2 || len(r.Walkthrough[0].Code.Before) != 1 || len(r.Walkthrough[0].Code.After) != 0 {
		t.Fatalf("unrelated hunks were paired: %+v", r.Walkthrough)
	}
	if !strings.Contains(Markdown(r, true), "**Removed code**") {
		t.Error("deletion-only excerpt needs an explicit label")
	}
}
