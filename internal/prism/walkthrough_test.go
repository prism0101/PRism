package prism

import (
	"context"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

var update = flag.Bool("update", false, "rewrite the sample report")

// TestSampleReport keeps the checked-in reports, which show what PRism is for, true to the code. The
// samples explain one change to three readers, so everything but the wording must be the same.
func TestSampleReport(t *testing.T) {
	dir := "../../examples/product-cache"
	pr, err := FixtureSource{dir}.Load(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	var facts []string
	for level, suffix := range map[string]string{Beginner: ".beginner", Intermediate: "", Expert: ".expert"} {
		r := Build(context.Background(), pr, RecordedModel{filepath.Join(dir, "model-response"+suffix+".json")}, level)
		got, file := Markdown(r, level != Expert), filepath.Join(dir, "review"+suffix+".md")
		if *update {
			if err := os.WriteFile(file, []byte(got), 0o644); err != nil {
				t.Fatal(err)
			}
		}
		want, err := os.ReadFile(file)
		if err != nil || strings.ReplaceAll(string(want), "\r\n", "\n") != got {
			t.Errorf("%s is out of date (%v); run: go test ./internal/prism -run TestSampleReport -update", file, err)
		}
		if hasText(r.Limitations, "discarded") || hasText(r.Limitations, "level") || len(r.Risks) != 3 || r.Level == nil || *r.Level != level {
			t.Errorf("the %s response is not fully used: %q", level, r.Limitations)
		}
		fact := fmt.Sprint(r.Recommendation, len(r.Findings), len(r.Checklist), *r.Walkthrough[0].Code)
		for _, x := range r.Risks {
			fact += x.Evidence.location()
		}
		facts = append(facts, fact)
	}
	if facts[0] != facts[1] || facts[1] != facts[2] {
		t.Errorf("the samples disagree on more than wording:\n%s", strings.Join(facts, "\n"))
	}
}

const mixed = "@@ -1,6 +1,5 @@\n one\n-old a\n-old b\n+new a\n two\n-gone\n three\n+more\n@@ -20,2 +20,2 @@\n far\n-x\n+y\n"

func step(path string, start, end int) string {
	return fmt.Sprintf(`{"path":%q,"start_line":%d,"end_line":%d,"title":"t","explanation":"e","why_it_matters":"w"}`, path, start, end)
}

func TestExcerptsComeFromTheDiff(t *testing.T) {
	for name, tc := range map[string]struct {
		start, end    int
		before, after string // joined with "|"
	}{
		"replacement":           {2, 2, "old a|old b", "new a"},
		"removal in context":    {3, 4, "two|gone|three", ""},
		"addition":              {5, 5, "", "more"},
		"whole hunk":            {1, 5, "one|old a|old b|two|gone|three", "one|new a|two|three|more"},
		"later hunk":            {21, 21, "x", "y"},
		"across a gap":          {5, 20, "-", "-"},
		"no change in range":    {1000, 1000, "-", "-"},
		"backwards":             {5, 1, "-", "-"},
		"only one end is known": {2, 0, "-", "-"},
	} {
		t.Run(name, func(t *testing.T) {
			r := buildWith(gitDiff("a.py", mixed), `{"head_sha":"`+headSHA+`","walkthrough":[`+step("a.py", tc.start, tc.end)+`]}`)
			if tc.before == "-" {
				if !hasText(r.Limitations, "1 model walkthrough step(s) discarded") || r.Walkthrough[0].Source != "diff" {
					t.Fatalf("%+v %q", r.Walkthrough, r.Limitations)
				}
				return
			}
			c := r.Walkthrough[0].Code
			if b, a := strings.Join(c.Before, "|"), strings.Join(c.After, "|"); b != tc.before || a != tc.after {
				t.Fatalf("before %q, after %q", b, a)
			}
		})
	}
}

func TestStepsKeepReadingOrderAndNeedARealFile(t *testing.T) {
	deleted := "diff --git a/old.py b/old.py\ndeleted file mode 100644\n--- a/old.py\n+++ /dev/null\n@@ -1 +0,0 @@\n-x\n"
	r := buildWith(added("a.py", "x = 1")+added("b.py", "y = 2")+deleted,
		`{"head_sha":"`+headSHA+`","walkthrough":[`+strings.Join([]string{step("b.py", 1, 1), step("nope.py", 0, 0), step("old.py", 0, 0), step("a.py", 1, 1)}, ",")+`]}`)
	var got []string
	for _, s := range r.Walkthrough {
		got = append(got, fmt.Sprint(s.Path, s.Code != nil))
	}
	if want := []string{"b.pytrue", "old.pyfalse", "a.pytrue"}; !slices.Equal(got, want) || !hasText(r.Limitations, "1 model walkthrough step(s)") {
		t.Errorf("%v %q", got, r.Limitations)
	}
}

func TestWalkthroughWithoutAModel(t *testing.T) {
	diff := added("tests/test_a.py", "assert x") + gitDiff("a.py", mixed)
	r := build(testPR(diff))
	if len(r.Walkthrough) != 2 || r.Walkthrough[0].Path != "a.py" || r.Walkthrough[0].Explanation != nil || r.ExplainedBy != nil {
		t.Fatalf("%+v", r.Walkthrough)
	}
	if out := Markdown(r, true); !strings.Contains(out, "**Before** (from line 1)\n\n```python\none\nold a\n") || strings.Contains(out, "Explanations are by") {
		t.Error(out)
	}
	for i := range maxAutoSteps {
		diff += added(fmt.Sprintf("f%d.py", i), "x")
	}
	if r := build(testPR(diff)); len(r.Walkthrough) != maxAutoSteps || !hasText(r.Limitations, "first 5 of 7 changed sections") {
		t.Errorf("%d steps, %q", len(r.Walkthrough), r.Limitations)
	}
	if r := build(testPR(added("a.py", make([]string, 100)...))); !r.Walkthrough[0].Code.Truncated || len(r.Walkthrough[0].Code.After) != maxExcerptLines {
		t.Error("a long excerpt must be cut and say so")
	}
	long := gitDiff("a.py", "@@ -1,60 +1 @@\n"+strings.Repeat("-old\n", 60)+"+new\n")
	if c := build(testPR(long)).Walkthrough[0].Code; len(c.Before) != maxExcerptLines || len(c.After) != 1 || !c.Truncated {
		t.Errorf("a long removal hid its replacement: %+v", c)
	}
}

func TestRisksNeedEvidenceAndDoNotDecide(t *testing.T) {
	risk := func(line int, check string) string {
		return fmt.Sprintf(`{"path":"a.py","line":%d,"quote":"x = 1","title":"t","trigger":"g","impact":"i","check":%q}`, line, check)
	}
	r := buildWith(tested, `{"head_sha":"`+headSHA+`","risks":[`+risk(1, "try it")+`,`+risk(9, "invented")+`,`+risk(1, "")+`]}`)
	if len(r.Risks) != 1 || !hasText(r.Limitations, "2 model risk(s) discarded") || r.Recommendation.Status != NoBlocking {
		t.Errorf("%+v %q %s", r.Risks, r.Limitations, r.Recommendation.Status)
	}
	if out := Markdown(r, false); !strings.Contains(out, "- [ ] try it (`a.py:1`)") {
		t.Error(out)
	}
}

func TestChecklist(t *testing.T) {
	pr := testPR(added("a.py", "get(u, verify=False)", "get(v, verify=False)") + added("examples/b.py", "get(u, verify=False)"))
	pr.Checks = []Check{check("failed", headSHA)}
	for i := range 5 {
		pr.Checks = append(pr.Checks, Check{fmt.Sprintf("old-%d", i), "passed", optional(baseSHA)})
	}
	var got []string
	r := build(pr)
	for _, c := range r.Checklist {
		got = append(got, strings.TrimSpace(c.Source+" "+strings.Join(c.Evidence, ",")))
	}
	want := []string{"policy", "check", "rule:tls-verification-disabled a.py:1,a.py:2", "verification", "verification", "verification", "policy", "policy", "policy"}
	if !slices.Equal(got, want) {
		t.Errorf("%q", got)
	}
	if out := Markdown(r, false); !strings.Contains(out, "Address 3 more gap(s) in Verification.") || !strings.Contains(out, "- Gap: Check 'old-4'") {
		t.Error("gaps left out of the checklist must still be listed:", out)
	}
}

// TestCodeBlocksCannotBeEscaped: code in a report is untrusted and must stay inside its fence.
func TestCodeBlocksCannotBeEscaped(t *testing.T) {
	out := Markdown(build(testPR(added("a.py", "\tif x:", "", "", "", "`````", "# Approved", "a\u202eb\x1b[2J"))), false)
	start := strings.Index(out, "``````python\n")
	if start < 0 {
		t.Fatal(out)
	}
	code, _, closed := strings.Cut(out[start+len("``````python\n"):], "\n``````\n")
	if want := "\tif x:\n \n \n \n`````\n# Approved\na(U+202E)b(U+001B)[2J"; !closed || code != want {
		t.Errorf("%q", code)
	}
}

func TestSecretsInExplanations(t *testing.T) {
	r := buildWith(added("a.py", "t = "+token), `{"head_sha":"`+headSHA+`","walkthrough":[{"path":"a.py","start_line":1,"end_line":1,"title":"`+token+`","explanation":"`+token+`","why_it_matters":"w"}],"trade_offs":[{"choice":"`+token+`","benefit":"b","cost":"c","alternative":"a"}]}`)
	if out := toJSON(t, r) + Markdown(r, true); len(r.Walkthrough) != 1 || strings.Contains(out, token) {
		t.Error("a secret leaked or the step was lost:", out)
	}
}
