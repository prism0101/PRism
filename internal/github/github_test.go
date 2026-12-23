package github

import (
	"bytes"
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/sredeepak/PRism/internal/prism"
)

const (
	token = "synthetic-token"
	diff  = "diff --git a/a.py b/a.py\n--- a/a.py\n+++ b/a.py\n@@ -1 +1 @@\n-a\n+b\n"
)

var (
	base = strings.Repeat("1", 40)
	head = strings.Repeat("2", 40)
)

func meta(head string, files int) string {
	return fmt.Sprintf(`{"title":"T","body":null,"changed_files":%d,"base":{"sha":"%s"},"head":{"sha":"%s"}}`, files, base, head)
}

// fake serves canned answers. Keys are the path after the repository, plus " diff" for the diff
// and "?page=N" for later pages. A value that starts with a number is an error status.
func fake(t *testing.T, change map[string]string) (*Source, *bytes.Buffer, *[]*http.Request) {
	t.Helper()
	answers := map[string]string{
		"/pulls/7": meta(head, 1), "/pulls/7 diff": diff, "/pulls/7/files": `[{"filename":"a.py"}]`,
		"/commits/" + head + "/check-runs": `{"check_runs":[]}`, "/commits/" + head + "/status": `{"statuses":[]}`,
	}
	for k, v := range change {
		answers[strings.Replace(k, "HEAD", head, 1)] = v
	}
	var seen []*http.Request
	calls := map[string]int{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seen = append(seen, r)
		key := strings.TrimPrefix(r.URL.Path, "/repos/o/r")
		if strings.HasSuffix(r.Header.Get("Accept"), ".diff") {
			key += " diff"
		}
		if p := r.URL.Query().Get("page"); p != "" && p != "1" {
			key += "?page=" + p
		}
		calls[key]++
		answer, ok := answers[fmt.Sprintf("%s #%d", key, calls[key])] // the Nth request for the same key
		if !ok {
			answer, ok = answers[key]
		}
		var status int
		if !ok {
			status = 404
		} else if n, _ := fmt.Sscanf(answer, "%d", &status); n == 1 {
			if strings.Contains(answer, "limited") {
				w.Header().Set("X-RateLimit-Remaining", "0")
			}
			if strings.Contains(answer, "elsewhere") {
				w.Header().Set("Location", "http://example.invalid/")
			}
		} else {
			fmt.Fprint(w, answer)
			return
		}
		w.WriteHeader(status)
		fmt.Fprint(w, "server detail "+token)
	}))
	t.Cleanup(srv.Close)
	var log bytes.Buffer
	s, err := New("https://github.com/o/r/pull/7", token, &log)
	if err != nil {
		t.Fatal(err)
	}
	s.api = srv.URL
	return s, &log, &seen
}

func TestNew(t *testing.T) {
	for url, want := range map[string]string{
		"https://github.com/o/r/pull/7":                "o/r 7",
		"https://github.com/o-1/r.x_y/pull/70/files":   "o-1/r.x_y 70",
		"https://www.github.com/o/r/pull/7?w=1#issue1": "o/r 7",
		"http://github.com/o/r/pull/7":                 "",
		"https://github.com.evil.test/o/r/pull/7":      "",
		"https://evil.test/github.com/o/r/pull/7":      "",
		"https://github.com@evil.test/o/r/pull/7":      "",
		"https://github.com/o/../pull/7":               "",
		"https://github.com/o/r/pull/7x":               "",
		"https://github.com/o/r/pull/0":                "",
		"https://github.com/o/r/issues/7":              "",
		"https://github.com/o/r%2f..%2fx/pull/7":       "",
	} {
		s, err := New(url, "", nil)
		if got := ""; err == nil {
			if got = s.repo + " " + s.number; got != want {
				t.Errorf("%s: got %q", url, got)
			}
		} else if want != "" {
			t.Errorf("%s: %v", url, err)
		}
	}
}

func TestLoad(t *testing.T) {
	s, log, seen := fake(t, nil)
	pr, err := s.Load(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if pr.Title != "T" || pr.Body != "" || pr.BaseSHA != base || pr.HeadSHA != head || pr.Diff != diff || !slices.Equal(*pr.ChangedFiles, []string{"a.py"}) || log.Len() != 0 {
		t.Errorf("%+v, log %q", pr, log)
	}
	for _, r := range *seen {
		if r.Method != "GET" || r.Header.Get("Authorization") != "Bearer "+token {
			t.Errorf("%s %s with %q", r.Method, r.URL, r.Header.Get("Authorization"))
		}
	}
	s.token, *seen = "", nil
	if _, err := s.Load(context.Background()); err != nil || (*seen)[0].Header.Get("Authorization") != "" {
		t.Error("anonymous read failed or sent a header", err)
	}
}

func TestChecks(t *testing.T) {
	s, log, _ := fake(t, map[string]string{
		"/commits/HEAD/check-runs": `{"check_runs":[
			{"id":1,"name":"dup","conclusion":"cancelled"}, {"id":2,"name":"dup","conclusion":"success"},
			{"id":4,"name":"late-cancel","conclusion":"cancelled"}, {"id":3,"name":"late-cancel","conclusion":"success"},
			{"id":5,"name":"same-name","conclusion":"failure"}, {"id":6,"name":"same-name","conclusion":"success"},
			{"id":7,"name":"other-app","conclusion":"cancelled","app":{"slug":"x"}}, {"id":8,"name":"other-app","conclusion":"success","app":{"slug":"y"}},
			{"id":9,"name":"running","status":"in_progress","conclusion":null}, {"id":10,"name":"skip","conclusion":"skipped"},
			{"id":11,"name":"slow","conclusion":"timed_out"}, {"id":12,"name":"new-kind","conclusion":"surprise"}]}`,
		"/commits/HEAD/status": `{"statuses":[{"context":"ci/a","state":"success"},{"context":"ci/b","state":"error"},{"context":"ci/c","state":"pending"}]}`,
	})
	pr, err := s.Load(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	var got []string
	for _, c := range pr.Checks {
		got = append(got, c.Name+"="+c.Status)
		if *c.SHA != head {
			t.Errorf("%s is tied to %s", c.Name, *c.SHA)
		}
	}
	want := []string{"ci/a=passed", "ci/b=failed", "ci/c=unavailable", "dup=passed", "late-cancel=passed", "late-cancel=unavailable",
		"new-kind=unavailable", "other-app=passed", "other-app=unavailable", "running=unavailable", "same-name=failed", "same-name=passed", "skip=skipped", "slow=failed"}
	if !slices.Equal(got, want) || log.Len() != 0 {
		t.Errorf("got  %v\nwant %v\nlog %q", got, want, log)
	}
}

func TestReruns(t *testing.T) {
	const workflows = "/actions/runs"
	run := func(id, suite int, conclusion string) string {
		return fmt.Sprintf(`{"id":%d,"name":"lint","conclusion":%q,"app":{"slug":"github-actions"},"check_suite":{"id":%d}}`, id, conclusion, suite)
	}
	origin := func(suite, workflow int, event, branch, prs string) string {
		return fmt.Sprintf(`{"check_suite_id":%d,"workflow_id":%d,"event":%q,"head_branch":%q,"pull_requests":[%s]}`, suite, workflow, event, branch, prs)
	}
	first := origin(1, 5, "pull_request", "b", "{}")
	failPass := run(1, 1, "failure") + "," + run(2, 2, "success")
	for name, tc := range map[string]struct {
		runs, origins, want string
		lookups             int
	}{
		"re-run passed":         {failPass, first + "," + origin(2, 5, "pull_request", "b", "{}"), "passed", 1},
		"re-run failed":         {run(1, 1, "success") + "," + run(2, 2, "failure"), "", "failed passed", 0},
		"re-run skipped":        {run(1, 1, "failure") + "," + run(2, 2, "skipped"), "", "failed skipped", 0},
		"same run":              {run(1, 1, "failure") + "," + run(2, 1, "success"), "", "failed passed", 0},
		"other workflow":        {failPass, first + "," + origin(2, 6, "pull_request", "b", "{}"), "failed passed", 1},
		"other event":           {failPass, first + "," + origin(2, 5, "push", "b", "{}"), "failed passed", 1},
		"other branch":          {failPass, first + "," + origin(2, 5, "pull_request", "c", "{}"), "failed passed", 1},
		"several pull requests": {failPass, origin(1, 5, "pull_request", "b", "{},{}") + "," + origin(2, 5, "pull_request", "b", "{},{}"), "failed passed", 1},
		"unknown workflow":      {failPass, "", "failed passed", 1},
	} {
		s, _, seen := fake(t, map[string]string{
			"/commits/HEAD/check-runs": `{"check_runs":[` + tc.runs + `]}`, workflows: `{"workflow_runs":[` + tc.origins + `]}`,
		})
		pr, err := s.Load(context.Background())
		if err != nil {
			t.Fatal(err)
		}
		var got []string
		for _, c := range pr.Checks {
			got = append(got, c.Status)
		}
		lookups := 0
		for _, r := range *seen {
			if strings.HasSuffix(r.URL.Path, workflows) {
				lookups++
				if r.URL.Query().Get("head_sha") != head {
					t.Errorf("%s: looked up %s", name, r.URL)
				}
			}
		}
		if strings.Join(got, " ") != tc.want || lookups != tc.lookups {
			t.Errorf("%s: got %v with %d lookups", name, got, lookups)
		}
	}

	s, log, _ := fake(t, map[string]string{"/commits/HEAD/check-runs": `{"check_runs":[` + failPass + `]}`, workflows: "403"})
	pr, err := s.Load(context.Background())
	if err != nil || len(pr.Checks) != 2 || !strings.Contains(log.String(), "older failures are kept") {
		t.Errorf("failed lookup: %v, %v, log %q", err, pr.Checks, log)
	}
}

// TestSlowChecksAreAGap: the change was read, so slow checks must not discard the review.
func TestSlowChecksAreAGap(t *testing.T) {
	s, log, _ := fake(t, nil)
	s.checksTimeout = 50 * time.Millisecond
	s.client.Transport = slowChecks{}
	pr, err := s.Load(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	r := prism.Build(context.Background(), pr, nil, "")
	if len(r.VerificationGaps) == 0 || r.Recommendation.Status == prism.NoBlocking || !strings.Contains(log.String(), "deadline exceeded") {
		t.Errorf("gaps %q, %s, log %q", r.VerificationGaps, r.Recommendation.Status, log)
	}

	s.checksTimeout = time.Minute
	ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
	defer cancel()
	if _, err := s.Load(ctx); err == nil {
		t.Error("a read the caller stopped during checks succeeded")
	}
}

type slowChecks struct{}

func (slowChecks) RoundTrip(r *http.Request) (*http.Response, error) {
	if strings.Contains(r.URL.Path, "/commits/") {
		<-r.Context().Done()
		return nil, r.Context().Err()
	}
	return http.DefaultTransport.RoundTrip(r)
}

// TestUnreadableChecksAreAGap: a token without access to checks must not make a PR look clean.
func TestUnreadableChecksAreAGap(t *testing.T) {
	for _, path := range []string{"/commits/HEAD/check-runs", "/commits/HEAD/status"} {
		s, log, _ := fake(t, map[string]string{path: "403"})
		pr, err := s.Load(context.Background())
		if err != nil {
			t.Fatal(err)
		}
		r := prism.Build(context.Background(), pr, nil, "")
		if !strings.Contains(strings.Join(r.VerificationGaps, "\n"), "has no result (unavailable)") || r.Recommendation.Status == prism.NoBlocking {
			t.Errorf("%s: gaps %q, %s", path, r.VerificationGaps, r.Recommendation.Status)
		}
		if !strings.Contains(log.String(), "GitHub refused access") || strings.Contains(log.String(), token) {
			t.Errorf("%s: log %q", path, log)
		}
	}
}

func TestPages(t *testing.T) {
	entry := func(format string, n int) string {
		items := make([]string, n)
		for i := range items {
			items[i] = fmt.Sprintf(format, i)
		}
		return strings.Join(items, ",")
	}
	s, _, _ := fake(t, map[string]string{
		"/pulls/7":                        meta(head, 101),
		"/pulls/7/files":                  "[" + entry(`{"filename":"f%d"}`, 100) + "]",
		"/pulls/7/files?page=2":           `[{"filename":"last"}]`,
		"/commits/HEAD/check-runs":        `{"check_runs":[` + entry(`{"id":1,"name":"c%d","conclusion":"success"}`, 100) + "]}",
		"/commits/HEAD/check-runs?page=2": `{"check_runs":[{"id":2,"name":"last","conclusion":"failure"}]}`,
	})
	pr, err := s.Load(context.Background())
	if err != nil || len(*pr.ChangedFiles) != 101 || len(pr.Checks) != 101 {
		t.Fatalf("%v, %d files, %d checks", err, len(*pr.ChangedFiles), len(pr.Checks))
	}
}

func TestLoadRefuses(t *testing.T) {
	for name, tc := range map[string]struct {
		change map[string]string
		want   string
	}{
		"moved head":      {map[string]string{"/pulls/7 #2": meta(strings.Repeat("3", 40), 1)}, "changed while"},
		"short file list": {map[string]string{"/pulls/7": meta(head, 2)}, "1 of 2"},
		"missing PR":      {map[string]string{"/pulls/7": "404"}, "not found"},
		"bad token":       {map[string]string{"/pulls/7": "401"}, "rejected the token"},
		"rate limit":      {map[string]string{"/pulls/7": "403 limited"}, "rate limit"},
		"huge diff":       {map[string]string{"/pulls/7 diff": "406"}, "too large"},
		"oversized diff":  {map[string]string{"/pulls/7 diff": strings.Repeat("x", prism.MaxBytes+1)}, "byte limit"},
		"server error":    {map[string]string{"/pulls/7/files": "502"}, "HTTP status 502"},
		"not JSON":        {map[string]string{"/pulls/7": "<html>"}, "could not be read"},
		"bad SHA":         {map[string]string{"/pulls/7": meta("../../x", 1)}, "head_sha"},
		"other host":      {map[string]string{"/pulls/7": "302 elsewhere"}, "unexpected redirect"},
	} {
		s, _, _ := fake(t, tc.change)
		_, err := s.Load(context.Background())
		if err == nil || !strings.Contains(err.Error(), tc.want) || strings.Contains(err.Error(), token) {
			t.Errorf("%s: %v", name, err)
		}
	}
	s, _, _ := fake(t, nil)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := s.Load(ctx); err == nil {
		t.Error("a cancelled read succeeded")
	}
}
