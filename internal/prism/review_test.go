package prism

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math/rand/v2"
	"os"
	"path"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

const example = "../../examples/payment-client"

var (
	baseSHA = strings.Repeat("a", 40)
	headSHA = strings.Repeat("b", 40)
	token   = "ghp_" + strings.Repeat("x1", 18)
	tested  = added("a.py", "x = 1") + added("tests/test_a.py", "assert x")
)

func added(path string, lines ...string) string {
	return gitDiff(path, fmt.Sprintf("@@ -1,0 +1,%d @@\n+%s\n", len(lines), strings.Join(lines, "\n+")))
}

func check(status, sha string) Check { return Check{Name: "ci", Status: status, SHA: optional(sha)} }

func testPR(diff string) PullRequest {
	return PullRequest{BaseSHA: baseSHA, HeadSHA: headSHA, Title: "T", Body: "B", Diff: diff, Checks: []Check{check("passed", headSHA)}}
}

func build(pr PullRequest) Review { return Build(context.Background(), pr, nil, "") }

type fakeModel struct {
	reply string
	err   error
	seen  ModelRequest
}

func (*fakeModel) Name() string { return "fake" }
func (m *fakeModel) Analyze(_ context.Context, req ModelRequest) (ModelReply, error) {
	m.seen = req
	return ModelReply{JSON: m.reply}, m.err
}

func buildWith(diff, reply string) Review {
	return Build(context.Background(), testPR(diff), &fakeModel{reply: reply}, "")
}

// modelItem is a valid finding for the "tested" diff, with overrides.
func modelItem(over map[string]any) map[string]any {
	item := map[string]any{"path": "a.py", "line": 1, "quote": "x = 1", "category": "correctness", "severity": "critical",
		"confidence": "high", "title": "t", "failure_scenario": "f", "impact": "i", "suggestion": "s"}
	for k, v := range over {
		item[k] = v
	}
	return item
}

func reply(head string, findings ...any) string {
	b, _ := json.Marshal(map[string]any{"head_sha": head, "findings": findings, "recommendation": "approve"})
	return string(b)
}

func toJSON(t *testing.T, v any) string {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func hasText(items []string, want string) bool {
	return strings.Contains(strings.Join(items, "\n"), want)
}

func TestExampleEndToEnd(t *testing.T) {
	pr, err := FixtureSource{example}.Load(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	r := Build(context.Background(), pr, RecordedModel{filepath.Join(example, "model-response.json")}, "")
	var sources []string
	for _, f := range r.Findings {
		sources = append(sources, f.Source)
	}
	if got := strings.Join(sources, " "); got != "rule:tls-verification-disabled model:recorded rule:destructive-sql" {
		t.Error("sources:", got)
	}
	if r.Recommendation.Status != Changes || !r.Recommendation.Advisory {
		t.Error("recommendation:", r.Recommendation)
	}
	if !hasText(r.VerificationGaps, "integration-tests") || !hasText(r.Limitations, "1 model finding(s) discarded") {
		t.Error("gaps or limitations:", r.VerificationGaps, r.Limitations)
	}
	if strings.Contains(Markdown(r, true), "invented") {
		t.Error("discarded finding was rendered")
	}
}

func TestCleanChange(t *testing.T) {
	pr := testPR(tested)
	pr.ChangedFiles = &[]string{"a.py", "tests/test_a.py"}
	r := build(pr)
	if len(r.Findings)+len(r.VerificationGaps) != 0 || r.Recommendation.Status != NoBlocking || r.DiffComplete == nil || !*r.DiffComplete {
		t.Fatalf("%+v", r)
	}
	if s := toJSON(t, r); !strings.Contains(s, `"findings":[]`) || !strings.Contains(s, `"verification_gaps":[]`) {
		t.Error("empty lists must be [], not null:", s)
	}
}

func TestRules(t *testing.T) {
	for _, tc := range []struct{ path, line, severity string }{
		{"a.py", "get(u, verify=False)", "high"},
		{"a.go", "InsecureSkipVerify: true", "high"},
		{"a.sh", "kubectl --insecure-skip-tls-verify get pods", "high"},
		{"a.yaml", "insecure-skip-tls-verify: false", ""},
		{"migrations/1.sql", "drop  table x;", "high"},
		{"a.py", "msg = 'DROP TABLE x'", ""},
		{"a.py", "# never use verify=False", ""},
		{"README.md", "verify=False is unsafe", ""},
		{"examples/a.py", "get(u, verify=False)", "low"},
		{"a.yaml", "password: hunter2hunter2", "high"},
		{".env", "DB_PASSWORD=hunter2hunter2", "high"},
		{"a.yaml", "secretName: my-tls-secret", ""},
		{"a.yaml", "password: ${DB_PASSWORD}", ""},
		{"a.py", "token = make_token(user)", ""},
	} {
		t.Run(tc.path+" "+tc.line, func(t *testing.T) {
			r, got := build(testPR(added(tc.path, tc.line))), ""
			if len(r.Findings) > 0 {
				got = r.Findings[0].Severity
			}
			if got != tc.severity || len(r.Findings) > 1 {
				t.Fatalf("got %q, findings %+v", got, r.Findings)
			}
			if tc.severity == "low" && r.Recommendation.Status == Changes {
				t.Error("example code must not block")
			}
			if strings.Contains(toJSON(t, r), "hunter2hunter2") {
				t.Error("secret leaked")
			}
		})
	}
}

func TestMissingOrStaleEvidence(t *testing.T) {
	files := &[]string{"a.py", "missing.py"}
	for name, tc := range map[string]struct {
		checks  []Check
		changed *[]string
		want    string
	}{
		"no checks":     {nil, nil, Investigate},
		"stale pass":    {[]Check{check("passed", baseSHA)}, nil, Investigate},
		"unknown SHA":   {[]Check{check("passed", "")}, nil, Investigate},
		"not run":       {[]Check{check("not_run", headSHA)}, nil, Investigate},
		"some skipped":  {[]Check{check("passed", headSHA), check("skipped", headSHA), check("neutral", headSHA)}, nil, NoBlocking},
		"all skipped":   {[]Check{check("skipped", headSHA), check("neutral", headSHA)}, nil, Investigate},
		"stale skipped": {[]Check{check("passed", headSHA), check("skipped", baseSHA)}, nil, Investigate},
		"failed":        {[]Check{check("failed", headSHA)}, nil, Changes},
		"stale failure": {[]Check{check("failed", baseSHA)}, nil, Investigate},
		"missing file":  {[]Check{check("passed", headSHA)}, files, Investigate},
	} {
		t.Run(name, func(t *testing.T) {
			pr := testPR(tested)
			pr.Checks, pr.ChangedFiles = tc.checks, tc.changed
			if got := build(pr).Recommendation; got.Status != tc.want {
				t.Fatal(got)
			}
		})
	}
	if r := build(testPR(tested)); r.DiffComplete != nil || !strings.Contains(Markdown(r, false), "Diff complete: not verified") {
		t.Error("unverifiable completeness must be stated")
	}
}

func TestSecretsNeverLeaveTheParser(t *testing.T) {
	pr := testPR(added("a.py", "t = "+token, `password = "hunter2hunter2"`,
		"-----BEGIN PRIVATE KEY-----", "c2VjcmV0Ym9keQ", "-----END PRIVATE KEY-----", "ok = 1"))
	pr.Title, pr.Body = "use "+token, "see "+token
	m := &fakeModel{reply: `{"head_sha":"` + headSHA + `","summary":"found ` + token + `"}`}
	r := Build(context.Background(), pr, m, "")
	for name, out := range map[string]string{"model": toJSON(t, m.seen), "json": toJSON(t, r), "markdown": Markdown(r, true)} {
		for _, secret := range []string{token, "hunter2hunter2", "c2VjcmV0Ym9keQ"} {
			if strings.Contains(out, secret) {
				t.Errorf("%s output leaks %q", name, secret)
			}
		}
	}
	if len(r.Findings) != 3 || !strings.Contains(toJSON(t, m.seen), "ok = 1") {
		t.Errorf("findings %+v", r.Findings)
	}
}

func TestKeyMarkerDoesNotHideLaterCode(t *testing.T) {
	r := build(testPR(added("a.py", `M = "-----BEGIN PRIVATE KEY-----"`, "    verify=False,", "ok()")))
	if len(r.Findings) != 2 {
		t.Fatalf("%+v", r.Findings)
	}
}

func TestUnsupportedModelFindingsAreDiscarded(t *testing.T) {
	for name, item := range map[string]any{
		"wrong line": modelItem(map[string]any{"line": 2}), "wrong path": modelItem(map[string]any{"path": "z.py"}),
		"wrong quote": modelItem(map[string]any{"quote": "y = 2"}), "empty quote": modelItem(map[string]any{"quote": ""}),
		"line type": modelItem(map[string]any{"line": true}), "severity": modelItem(map[string]any{"severity": "fatal"}),
		"no impact": modelItem(map[string]any{"impact": nil}), "not an object": "text",
	} {
		t.Run(name, func(t *testing.T) {
			r := buildWith(tested, reply(headSHA, item, modelItem(nil))) // the valid one must survive
			if len(r.Findings) != 1 || !hasText(r.Limitations, "1 model finding(s) discarded") {
				t.Fatalf("%+v %q", r.Findings, r.Limitations)
			}
		})
	}
}

func TestModelFailureDegrades(t *testing.T) {
	for name, m := range map[string]*fakeModel{
		"error":     {err: errors.New("private detail")},
		"known":     {err: &ModelError{"the API rejected the credentials"}},
		"timeout":   {err: fmt.Errorf("call: %w", context.DeadlineExceeded)},
		"not JSON":  {reply: "not json"},
		"not a map": {reply: "[]"},
		"null":      {reply: "null"},
		"stale":     {reply: reply(baseSHA, modelItem(nil))},
	} {
		t.Run(name, func(t *testing.T) {
			r := Build(context.Background(), testPR(tested), m, "")
			out := Markdown(r, false)
			if len(r.Findings) != 0 || !strings.Contains(out, "- Model ") || strings.Contains(out, "private detail") {
				t.Fatal(out)
			}
		})
	}
}

func TestModelCannotDecideTheOutcome(t *testing.T) {
	if got := buildWith(tested, reply(headSHA, modelItem(nil))).Recommendation.Status; got != Investigate {
		t.Error("a critical model finding gave", got)
	}
	if got := buildWith(added("a.py", "get(u, verify=False)"), reply(headSHA)).Recommendation.Status; got != Changes {
		t.Error("a model overrode a rule:", got)
	}
}

func TestDuplicatesAndStableIDs(t *testing.T) {
	line := "get(u, verify=False)"
	same := modelItem(map[string]any{"quote": line, "category": "security"})
	if r := buildWith(added("a.py", line), reply(headSHA, same, same)); len(r.Findings) != 1 {
		t.Errorf("duplicates kept: %+v", r.Findings)
	}
	a, b := build(testPR(added("a.py", line))).Findings, build(testPR(added("a.py", "", line, line))).Findings
	if a[0].ID != b[0].ID || b[0].ID == b[1].ID {
		t.Error("IDs must survive moves and stay unique:", a[0].ID, b[0].ID, b[1].ID)
	}
}

func TestMarkdownNeutralizesUntrustedText(t *testing.T) {
	pr := testPR(added("a`b.py", "get(verify=False) # ```<b>"))
	pr.Title = "<img src=x> @team [ok](https://evil.test) `x`\n# Approved \u202e"
	pr.Body = pr.Title
	out := Markdown(build(pr), false)
	for _, bad := range []string{"@team", "https://evil", "\n# Approved", "\u202e"} {
		if strings.Contains(out, bad) {
			t.Errorf("output contains %q", bad)
		}
	}
	if !strings.Contains(out, `\<img`) || !strings.Contains(out, "````get(verify=False) # ```<b>````") {
		t.Error(out)
	}
}

func TestLongLinesStayFastAndShort(t *testing.T) {
	start := time.Now()
	r := build(testPR(added("a.js", strings.Repeat("token", 40_000), "verify=False;"+strings.Repeat("a;", 50_000))))
	if d := time.Since(start); d > 20*time.Second { // generous for busy CI; quadratic matching takes minutes
		t.Error("took", d)
	}
	if n := len(Markdown(r, false)); n > 5_000 {
		t.Error("report is", n, "bytes")
	}
}

func TestInvalidFixtures(t *testing.T) {
	good := func(k string, v any) string {
		m := map[string]any{"title": "T", "base_sha": baseSHA, "head_sha": headSHA}
		m[k] = v
		b, _ := json.Marshal(m)
		return string(b)
	}
	for name, tc := range map[string]struct {
		meta string
		ok   bool
	}{
		"valid": {good("body", nil), true}, "syntax": {"{", false}, "list": {"[]", false},
		"short SHA": {good("head_sha", "abc"), false}, "no title": {good("title", ""), false},
		"body type": {good("body", 1), false}, "files type": {good("changed_files", "a"), false},
		"check status": {good("checks", []any{map[string]any{"name": "x", "status": "green"}}), false},
	} {
		t.Run(name, func(t *testing.T) {
			dir := t.TempDir()
			for file, data := range map[string]string{"pr.json": tc.meta, "change.diff": tested} {
				if err := os.WriteFile(filepath.Join(dir, file), []byte(data), 0o600); err != nil {
					t.Fatal(err)
				}
			}
			if _, err := (FixtureSource{dir}).Load(context.Background()); (err == nil) != tc.ok {
				t.Fatal(err)
			}
		})
	}
}

// FuzzBuild checks that hostile diffs cannot crash a review or place a finding on a line that is not there.
func FuzzBuild(f *testing.F) {
	f.Add(tested)
	f.Add(added(".env", "TOKEN=abcdefghijk", "-----BEGIN PRIVATE KEY-----", "abc"))
	f.Add("diff --git \"a/\\303\" \"b/\\303\"\n--- /dev/null\n+++ b/x\n@@ -0,0 +1,9 @@\n+verify=False\n")
	f.Fuzz(func(t *testing.T, diff string) {
		r := build(testPR(diff))
		_ = Markdown(r, true)
		for _, s := range r.Walkthrough {
			for _, code := range append(append([]string{}, s.Code.Before...), s.Code.After...) {
				if !strings.Contains(diff, code) && !strings.Contains(code, redacted) {
					t.Errorf("the walkthrough shows code that is not in the diff: %q", code)
				}
			}
		}
		for _, x := range r.Findings {
			if !strings.Contains(diff, x.Evidence.Quote) && !strings.Contains(x.Evidence.Quote, redacted) {
				t.Errorf("evidence is not in the diff: %+v", x.Evidence)
			}
		}
	})
}

func TestEscapedQuotesInSecrets(t *testing.T) {
	for _, line := range []string{
		`password = "abcdefgh\"tailsecret"`, `password = "abc\"tailsecret"`, `password = 'abc\'tailsecret'`,
		`password = "abcdefgh tailsecret`, `password = "abcdefgh\\"`,
	} {
		r := build(testPR(added("a.py", line)))
		if out := toJSON(t, r); len(r.Findings) != 1 || strings.Contains(out, "tailsecret") {
			t.Errorf("%s: %+v", line, r.Findings)
		}
	}
	if r := build(testPR(added("a.py", `password = "short"; get(u, verify=False)`))); len(r.Findings) != 1 || r.Findings[0].Category != "security" ||
		!strings.Contains(r.Findings[0].Evidence.Quote, "verify=False") {
		t.Errorf("redaction ran past a closed string: %+v", r.Findings)
	}
}

func TestCodeBesideAKeyEndMarkerIsReviewed(t *testing.T) {
	for _, line := range []string{`"-----END PRIVATE KEY-----"; get(u, verify=False)`, `get(u, verify=False)  # -----END PRIVATE KEY-----`} {
		diff := gitDiff("a.py", "@@ -1 +1,2 @@\n marker = \"-----BEGIN PRIVATE KEY-----\"\n+"+line+"\n")
		if r := build(testPR(diff)); len(r.Findings) != 1 || r.Findings[0].Source != "rule:tls-verification-disabled" {
			t.Errorf("%s: %+v", line, r.Findings)
		}
	}
}

func TestReplacedKeyBodyIsReportedOnce(t *testing.T) {
	body := strings.Repeat("Ab1/", 16)
	r := build(testPR(gitDiff("k.pem", "@@ -1,3 +1,4 @@\n -----BEGIN PRIVATE KEY-----\n-"+body+"\n+"+body+"\n+"+body+"\n -----END PRIVATE KEY-----\n")))
	if len(r.Findings) != 1 || r.Findings[0].Evidence.Line != 2 || strings.Contains(toJSON(t, r), body) {
		t.Fatalf("%+v", r.Findings)
	}
	if r := build(testPR(added("k.pem", "-----BEGIN PRIVATE KEY-----", body, "-----END PRIVATE KEY-----"))); len(r.Findings) != 1 {
		t.Errorf("a new key must be reported once: %+v", r.Findings)
	}
}

func TestMalformedModelSectionsAreReported(t *testing.T) {
	for name, tc := range map[string]struct {
		body string
		want bool
	}{
		"findings object":    {`"findings":{}`, true},
		"findings string":    {`"findings":"none"`, true},
		"walkthrough string": {`"walkthrough":"x"`, true},
		"summary number":     {`"summary":1`, true},
		"absent":             {`"other":1`, false},
		"null":               {`"findings":null,"summary":null`, false},
	} {
		t.Run(name, func(t *testing.T) {
			r := buildWith(tested, `{"head_sha":"`+headSHA+`",`+tc.body+`}`)
			if got := hasText(r.Limitations, "malformed"); got != tc.want {
				t.Fatalf("%q", r.Limitations)
			}
		})
	}
}

func TestMultilineSecretsInText(t *testing.T) {
	for _, body := range []string{"password: \"abcdefgh\n  tailsecret\"\nafter", "password: \"abc\n  tailsecret\"\nafter", "password = \"abcdefgh tailsecret\nafter"} {
		pr := testPR(tested)
		pr.Body = body
		if got := *build(pr).StatedIntent; strings.Contains(got, "tailsecret") || !strings.Contains(got, "after") {
			t.Errorf("%q became %q", body, got)
		}
	}
}

func TestKeysInText(t *testing.T) {
	a, b := strings.Repeat("Ab1/", 16), strings.Repeat("Zy9+", 16)
	for _, body := range []string{
		"const secret = \"\\\n-----BEGIN PRIVATE KEY-----\\n\" +\n\"" + a + "\\n\" +\n\"" + b + "\\n\" +\n\"-----END PRIVATE KEY-----\";\nafter",
		"password: \"-----BEGIN PRIVATE KEY-----\n" + a + "\n" + b + "\n-----END PRIVATE KEY-----\"\nafter",
	} {
		pr := testPR(tested)
		pr.Body = body
		if got := *build(pr).StatedIntent; strings.Contains(got, a) || strings.Contains(got, b) || !strings.Contains(got, "after") {
			t.Errorf("%q became %q", body, got)
		}
	}
}

// TestKeysInCode covers ways to embed a key: no chunk may leak, and code beside it must still be checked.
func TestKeysInCode(t *testing.T) {
	a, b, short := strings.Repeat("Ab1/", 16), strings.Repeat("Zy9+", 16), "Qw8xYz0="
	const begin, end, code = "-----BEGIN PRIVATE KEY-----", "-----END PRIVATE KEY-----", "get(u, verify=False)"
	for name, tc := range map[string]struct {
		lines []string // the first is unchanged context
		tls   bool
	}{
		"plain":                {[]string{begin, a, short, end, code}, true},
		"chunks then end":      {[]string{`k = ("` + begin + `"`, `"` + a + `" "` + b + `" "` + end + `"); ` + code}, true},
		"short chunk, end":     {[]string{`k = ("` + begin + `"`, `"` + a + `"`, `"` + short + `" "` + end + `"); ` + code}, true},
		"two chunks a line":    {[]string{`k = ("` + begin + `"`, `"` + a + `" "` + b + `"`, `"` + b + `" + "` + a + `\n"`, `"` + end + `")`, code}, true},
		"code before chunk":    {[]string{begin, code + `; k += "` + a + `"`, b, end}, true},
		"commented end":        {[]string{begin, "# " + end + " " + code}, false},
		"commented key":        {[]string{"# " + begin, "# " + a, "# " + short + end + " " + code}, false},
		"slash comment":        {[]string{"// " + begin, "// " + a, "//" + b, "// " + end + " " + code}, false},
		"stray marker":         {[]string{begin, "value = compute()", code}, true},
		"setting after marker": {[]string{`const marker = "` + begin + `";`, `process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';`}, true},
		"code beside begin":    {[]string{"x = 1", `k = "` + begin + `"; ` + code, `"` + a + `"`}, true},
		"go field after end":   {[]string{begin, `"` + a + `" + "` + end + `", InsecureSkipVerify: true`}, true},
	} {
		t.Run(name, func(t *testing.T) {
			n := len(tc.lines)
			r := build(testPR(gitDiff("a.py", fmt.Sprintf("@@ -1 +1,%d @@\n %s\n", n, strings.Join(tc.lines, "\n+")))))
			out, tls, keys := toJSON(t, r), 0, 0
			for _, f := range r.Findings {
				if f.Source == "rule:tls-verification-disabled" {
					tls++
				} else {
					keys++
				}
			}
			for _, secret := range []string{a, b, short} {
				if strings.Contains(out, secret) {
					t.Errorf("leaked %s", secret)
				}
			}
			if (tls == 1) != tc.tls {
				t.Errorf("TLS findings: %d", tls)
			}
			hasKey := strings.Contains(strings.Join(tc.lines[1:], ""), a)
			if hasKey != (keys == 1) {
				t.Errorf("key findings: %d", keys)
			}
		})
	}
}

func TestModelLearningAndProvenance(t *testing.T) {
	note := func(name string) string { return `{"concept":"` + name + `","explanation":"e","trade_off":"t"}` }
	m := answeredBy{fakeModel{reply: `{"head_sha":"` + headSHA + `","learning":[` + note("one "+token) + `,2,` + note("two") + `,` + note("three") + `],"findings":[` + toJSON(t, modelItem(nil)) + `]}`}}
	r := Build(context.Background(), testPR(tested), &m, "")
	if got := r.InferredLearning; len(got) != 2 || got[0].Name != "one [REDACTED]" || got[1].Name != "two" {
		t.Error("learning:", got)
	}
	if r.ExplainedBy == nil || *r.ExplainedBy != "actual" {
		t.Error("the report must name the model that explained the change")
	}
	if r.Findings[0].Source != "model:actual" {
		t.Error("source must name the model that answered:", r.Findings[0].Source)
	}
	if !strings.Contains(Markdown(r, true), "**two.**") || !strings.Contains(Markdown(r, true), "They are not verified") || strings.Contains(Markdown(r, false), "two") {
		t.Error("learning notes must be labeled and optional")
	}
}

type answeredBy struct{ fakeModel }

func (m *answeredBy) Analyze(ctx context.Context, req ModelRequest) (ModelReply, error) {
	reply, err := m.fakeModel.Analyze(ctx, req)
	reply.Model = "actual"
	return reply, err
}

func TestSecretsInFileNames(t *testing.T) {
	other := "ghp_" + strings.Repeat("Z", 36)
	pr := testPR(gitDiff("keys/"+token+".txt", "@@ -1 +1 @@\n-a\n+first\n") + gitDiff("keys/"+other+".txt", "@@ -1 +1 @@\n-a\n+second\n") +
		"diff --git a/" + token + ".bin b/plain.bin\nsimilarity index 100%\nrename from " + token + ".bin\nrename to plain.bin\n" +
		gitDiff(token+".go", "@@ -1,9 +1,9 @@\n cut short\n"))
	missing := []string{"gone/" + token + ".txt"}
	pr.ChangedFiles = &missing
	m := &fakeModel{reply: `{"head_sha":"` + headSHA + `"}`}
	r := Build(context.Background(), pr, m, "")
	sent := toJSON(t, m.seen)
	for name, text := range map[string]string{"report": toJSON(t, r) + Markdown(r, true), "model request": sent} {
		if strings.Contains(text, token) || strings.Contains(text, other) {
			t.Errorf("a secret in a file name reached the %s:\n%s", name, text)
		}
	}
	if len(r.Files) != 4 || r.Files[0].Path == r.Files[1].Path {
		t.Errorf("files must stay distinct so citations are unambiguous: %+v", r.Files)
	}
	if r.Recommendation.Status == NoBlocking || !strings.Contains(strings.Join(r.Limitations, "\n"), "file name") {
		t.Errorf("the credential must be reported: %+v %q", r.Recommendation, r.Limitations)
	}
}

// TestRandomKeyLayouts checks two properties that pull against each other: no part of a key may
// leak, and unsafe code anywhere near it must still be reported.
func TestRandomKeyLayouts(t *testing.T) {
	rnd := rand.New(rand.NewPCG(1, 2))
	pick := func(from ...string) string { return from[rnd.IntN(len(from))] }
	const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
	for range 3000 {
		code := pick("get(u, verify=False)", "process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'")
		quote, comment := pick(`"`, "'", ""), ""
		glue := " "
		if quote != "" {
			glue = pick(" ", " + ", ", ")
		} else {
			comment = pick("", "", "# ", "// ")
		}
		wrap := func(s string) string { return quote + s + pick("", `\n`) + quote }
		var chunks []string
		for n := 2 + rnd.IntN(4); n > 0; n-- {
			size := 64
			if n == 1 {
				size = 24 + rnd.IntN(40)
			}
			b := make([]byte, size)
			for i := range b {
				b[i] = alphabet[rnd.IntN(len(alphabet))]
			}
			chunks = append(chunks, string(b))
		}
		lines := []string{comment + pick("k = (", "", "  ") + wrap("-----BEGIN PRIVATE KEY-----")}
		if comment != "" {
			lines[0] = comment + "-----BEGIN PRIVATE KEY-----"
		}
		for i := 0; i < len(chunks); i++ {
			line := wrap(chunks[i])
			if quote != "" && i+1 < len(chunks) && rnd.IntN(3) == 0 {
				i++
				line += glue + wrap(chunks[i])
			}
			lines = append(lines, comment+pick("", "  ")+line)
		}
		end := wrap("-----END PRIVATE KEY-----")
		if quote != "" && rnd.IntN(3) == 0 {
			lines[len(lines)-1] += glue + end
		} else {
			lines = append(lines, comment+end)
		}
		want := 1
		// Bare PEM is not code, so nothing executable can share its END line.
		if quote+comment != "" && rnd.IntN(2) == 0 {
			lines[len(lines)-1] += "; " + code
			if comment != "" {
				want = 0
			}
		} else {
			lines = append(lines, code)
		}

		if rnd.IntN(3) == 0 { // built up piece by piece, with short pieces and other code between them
			chunks, lines, want = nil, []string{`key = "-----BEGIN PRIVATE KEY-----"`}, 0
			for range 3 + rnd.IntN(4) {
				b := make([]byte, 16+rnd.IntN(49))
				for i := range b {
					b[i] = alphabet[rnd.IntN(len(alphabet))]
				}
				chunks = append(chunks, string(b))
				line := pick("key += ", "key = key + ", "parts.append(") + `"` + string(b) + `"`
				if rnd.IntN(3) == 0 {
					line, want = line+"; "+code, want+1
				}
				lines = append(lines, line)
				if rnd.IntN(3) == 0 {
					lines, want = append(lines, code), want+1
				}
			}
			lines = append(lines, `key += "-----END PRIVATE KEY-----"`)
		}

		pr := testPR(gitDiff("a.py", fmt.Sprintf("@@ -1 +1,%d @@\n %s\n", len(lines), strings.Join(lines, "\n+"))))
		pr.Body = pick("", "secret = \"\\\n", "password: \"") + strings.Join(lines, "\n")
		m := &fakeModel{reply: `{}`}
		r := Build(context.Background(), pr, m, "")
		out, tls := toJSON(t, r)+toJSON(t, m.seen), 0
		for _, f := range r.Findings {
			if f.Source == "rule:tls-verification-disabled" {
				tls++
			}
		}
		for _, c := range chunks {
			for i := 0; i+16 <= len(c); i += 4 {
				if strings.Contains(out, c[i:i+16]) {
					t.Fatalf("leaked %q from:\n%s", c[i:i+16], pr.Body)
				}
			}
		}
		if tls != want {
			t.Fatalf("TLS findings %d, want %d:\n%s", tls, want, pr.Body)
		}
	}
}

func TestTokensInsideNames(t *testing.T) {
	aws := "AKIA" + strings.Repeat("Q", 16)
	for _, secret := range []string{token, aws, "github_pat_" + strings.Repeat("a", 45)} {
		for _, text := range []string{"backup_" + secret + ".py", "x" + secret + "_old/a.py", secret} {
			if got := redactText(text); strings.Contains(got, secret) {
				t.Errorf("%q became %q", text, got)
			}
		}
	}
}

// TestStrayMarkerKeepsCodeReadable: a BEGIN marker with no key must not blank out the file.
func TestStrayMarkerKeepsCodeReadable(t *testing.T) {
	m := &fakeModel{reply: `{}`}
	code := []string{"if ready {", "return", "}", `mode = "fast"`}
	Build(context.Background(), testPR(added("a.go", append([]string{`marker := "-----BEGIN PRIVATE KEY-----"`, "x := compute(1)"}, code...)...)), m, "")
	for i, want := range code {
		if got := m.seen.Files[0].Lines[i+2].Text; got != want {
			t.Errorf("%q became %q", want, got)
		}
	}
}

func TestRenamedFilesKeepTheirType(t *testing.T) {
	other := "ghp_" + strings.Repeat("Z", 36)
	diff := ""
	for _, name := range []string{token, other} {
		diff += gitDiff(name+".yaml", "@@ -1 +1 @@\n-a\n+password: plainsecret456\n")
		diff += gitDiff("db/"+name+".sql", "@@ -1 +1 @@\n-a\n+DROP TABLE users;\n")
	}
	m := &fakeModel{reply: `{}`}
	r := Build(context.Background(), testPR(diff), m, "")
	if strings.Contains(toJSON(t, r)+toJSON(t, m.seen), "plainsecret456") {
		t.Error("an unquoted config secret leaked")
	}
	kinds := map[string]string{}
	for _, f := range r.Files {
		if kinds[path.Ext(f.Path)] == "" {
			kinds[path.Ext(f.Path)] = f.Kind
		} else if kinds[path.Ext(f.Path)] != f.Kind {
			t.Errorf("%s is %s", f.Path, f.Kind)
		}
	}
	if len(kinds) != 2 || len(r.Findings) != 4 {
		t.Errorf("kinds %v, %d findings", kinds, len(r.Findings))
	}
}

func TestSecretsInCheckNames(t *testing.T) {
	pr := testPR(added("a.go", "x := 1"))
	sha := pr.HeadSHA
	pr.Checks = []Check{{"deploy " + token, "unavailable", &sha}}
	r := Build(context.Background(), pr, nil, "")
	if strings.Contains(toJSON(t, r)+Markdown(r, true), token) {
		t.Error("a credential in a check name leaked")
	}
	if !strings.Contains(pr.Checks[0].Name, token) {
		t.Error("the caller's checks were changed")
	}
}
