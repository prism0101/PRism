package gitlab

import (
	"bytes"
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/sredeepak/PRism/internal/prism"
)

const (
	token = "synthetic-token"
	diff  = "diff --git a/a.py b/a.py\n--- a/a.py\n+++ b/a.py\n@@ -1 +1 @@\n-a\n+b\n"
	mr    = "/projects/g%2Fsub%2Fp/merge_requests/7"
)

var (
	base   = strings.Repeat("1", 40)
	head   = strings.Repeat("2", 40)
	merged = strings.Repeat("3", 40)
)

func meta(head, count string) string {
	return fmt.Sprintf(`{"title":"T","description":null,"changes_count":"%s","diff_refs":{"base_sha":"%s","head_sha":"%s"}}`, count, base, head)
}

// fake serves canned answers by escaped path. "PATH #N" is the Nth request, "PATH?page=N" a later page,
// and an answer that starts with a number is an error status.
func fake(t *testing.T, change map[string]string) (*Source, *bytes.Buffer, *[]*http.Request) {
	t.Helper()
	answers := map[string]string{mr: meta(head, "1"), mr + "/raw_diffs": diff, mr + "/diffs": `[{"new_path":"a.py"}]`, mr + "/pipelines": `[]`}
	for k, v := range change {
		answers[k] = v
	}
	var seen []*http.Request
	calls := map[string]int{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seen = append(seen, r)
		key := r.URL.EscapedPath()
		if p := r.URL.Query().Get("page"); p != "" && p != "1" {
			key += "?page=" + p
		}
		calls[key]++
		answer, ok := answers[fmt.Sprintf("%s #%d", key, calls[key])]
		if !ok {
			answer, ok = answers[key]
		}
		var code int
		if !ok {
			code = 404
		} else if n, _ := fmt.Sscanf(answer, "%d", &code); n != 1 {
			fmt.Fprint(w, answer)
			return
		}
		if code == 302 {
			w.Header().Set("Location", "http://example.invalid/")
		}
		w.WriteHeader(code)
		fmt.Fprint(w, "server detail "+token)
	}))
	t.Cleanup(srv.Close)
	var log bytes.Buffer
	s, err := New("https://gitlab.com/g/sub/p/-/merge_requests/7", token, &log)
	if err != nil {
		t.Fatal(err)
	}
	s.api = srv.URL
	return s, &log, &seen
}

func TestNew(t *testing.T) {
	for url, want := range map[string]string{
		"https://gitlab.com/g/p/-/merge_requests/7":                      "g%2Fp 7",
		"https://www.gitlab.com/g/a-b/c.d/p_1/-/merge_requests/70/diffs": "g%2Fa-b%2Fc.d%2Fp_1 70",
		"https://gitlab.com/g/p/-/merge_requests/7?tab=x#note_1":         "g%2Fp 7",
		"http://gitlab.com/g/p/-/merge_requests/7":                       "",
		"https://gitlab.com.evil.test/g/p/-/merge_requests/7":            "",
		"https://evil.test/gitlab.com/g/p/-/merge_requests/7":            "",
		"https://gitlab.com@evil.test/g/p/-/merge_requests/7":            "",
		"https://gitlab.com/g/../-/merge_requests/7":                     "",
		"https://gitlab.com/g/p%2f..%2fx/-/merge_requests/7":             "",
		"https://gitlab.com/g/-/merge_requests/7":                        "",
		"https://gitlab.com/g/p/-/merge_requests/0":                      "",
		"https://gitlab.com/g/p/-/merge_requests/7x":                     "",
		"https://gitlab.com/g/p/-/issues/7":                              "",
	} {
		s, err := New(url, "", nil)
		got := ""
		if err == nil {
			got = s.project + " " + s.number
		}
		if got != want {
			t.Errorf("%s: got %q, %v", url, got, err)
		}
	}
}

func TestLoad(t *testing.T) {
	s, log, seen := fake(t, nil)
	pr, err := s.Load(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if pr.Title != "T" || pr.Body != "" || pr.BaseSHA != base || pr.HeadSHA != head || pr.Diff != diff || !slices.Equal(*pr.ChangedFiles, []string{"a.py"}) || len(pr.Checks) != 0 || log.Len() != 0 {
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

func TestLoadFails(t *testing.T) {
	for name, tc := range map[string]struct {
		change map[string]string
		want   string
	}{
		"moved":      {map[string]string{mr + " #2": meta(base, "1")}, "changed while"},
		"short list": {map[string]string{mr: meta(head, "2")}, "listed 1 of 2"},
		"overflow":   {map[string]string{mr: meta(head, "1000+")}, "larger than GitLab will list"},
		"preparing":  {map[string]string{mr: `{"title":"T","changes_count":null,"diff_refs":null}`}, "still preparing"},
		"bad sha":    {map[string]string{mr: meta("../x", "1")}, "unexpected GitLab response"},
		"not JSON":   {map[string]string{mr: "<html>"}, "could not be read"},
		"private":    {map[string]string{mr: "404"}, "not found on GitLab, or private"},
		"refused":    {map[string]string{mr + "/raw_diffs": "403"}, "refused access"},
		"limited":    {map[string]string{mr: "429"}, "rate limit"},
		"broken":     {map[string]string{mr + "/diffs": "500"}, "HTTP status 500"},
		"other host": {map[string]string{mr: "302"}, "unexpected redirect"},
		"huge":       {map[string]string{mr + "/raw_diffs": strings.Repeat("x", prism.MaxBytes+1)}, "larger than"},
	} {
		s, _, _ := fake(t, tc.change)
		_, err := s.Load(context.Background())
		if err == nil || !strings.Contains(err.Error(), tc.want) || strings.Contains(err.Error(), token) {
			t.Errorf("%s: %v", name, err)
		}
	}
}

func TestChecks(t *testing.T) {
	run := func(id int, sha, status string) string {
		return fmt.Sprintf(`{"id":%d,"project_id":9,"sha":"%s","status":"%s"}`, id, sha, status)
	}
	parents := func(p ...string) string { return `{"parent_ids":["` + strings.Join(p, `","`) + `"]}` }
	const jobs = "/projects/9/pipelines/5/jobs"
	commit := "/projects/9/repository/commits/" + merged
	for name, tc := range map[string]struct {
		pipelines string
		more      map[string]string
		want, log string
	}{
		"jobs": {run(5, head, "failed"), map[string]string{jobs: `[{"name":"a","status":"success"},{"name":"b","status":"failed"},{"name":"c","status":"failed","allow_failure":true},
			{"name":"d","status":"manual","allow_failure":true},{"name":"e","status":"manual"},{"name":"f","status":"running"},{"name":"g","status":"skipped"},{"name":"h","status":"canceled"}]`},
			"GitLab pipeline=failed a=passed b=failed c=neutral d=skipped e=unavailable f=unavailable g=skipped h=unavailable", ""},
		"merged result":     {run(5, merged, "success"), map[string]string{commit: parents(base, head), jobs: `[]`}, "GitLab pipeline=passed", ""},
		"train, then own":   {run(6, merged, "success") + "," + run(5, head, "success"), map[string]string{commit: parents(base, base), jobs: `[]`}, "GitLab pipeline=passed", ""},
		"failed train":      {run(6, merged, "failed") + "," + run(5, head, "success"), map[string]string{commit: parents(base, base), jobs: `[]`}, "GitLab pipeline=failed@other GitLab pipeline=passed", ""},
		"older commit only": {run(5, merged, "success"), map[string]string{commit: parents(base)}, "GitLab pipelines=unavailable", "no recent pipeline tested"},
		// A later commit on top of the head is not a merge of it.
		"child of head":  {run(5, merged, "success"), map[string]string{commit: parents(head)}, "GitLab pipelines=unavailable", "no recent pipeline tested"},
		"deleted commit": {run(5, merged, "success"), nil, "GitLab pipelines=unavailable", "no recent pipeline tested"},
		"commit refused": {run(5, merged, "success"), map[string]string{commit: "403"}, "GitLab pipelines=unavailable", "refused access"},
		"bad commit":     {run(5, "../../x", "success"), nil, "GitLab pipelines=unavailable", "could not be read"},
		"jobs hidden":    {run(5, head, "success"), map[string]string{jobs: "403"}, "GitLab jobs=unavailable GitLab pipeline=passed", "refused access"},
	} {
		change := map[string]string{mr + "/pipelines": "[" + tc.pipelines + "]"}
		for k, v := range tc.more {
			change[k] = v
		}
		s, log, _ := fake(t, change)
		pr, err := s.Load(context.Background())
		if err != nil {
			t.Fatal(name, err)
		}
		var got []string
		for _, c := range pr.Checks {
			at := ""
			if *c.SHA != head {
				at = "@other"
			}
			got = append(got, c.Name+"="+c.Status+at)
		}
		if strings.Join(got, " ") != tc.want || (tc.log == "") != (log.Len() == 0) || !strings.Contains(log.String(), tc.log) {
			t.Errorf("%s:\ngot  %v\nwant %s\nlog %q", name, got, tc.want, log)
		}
	}
	s, _, _ := fake(t, map[string]string{mr + "/pipelines": "403"})
	if pr, err := s.Load(context.Background()); err != nil || len(pr.Checks) != 1 || pr.Checks[0].Status != "unavailable" {
		t.Error(err, pr.Checks)
	}
}

func TestPages(t *testing.T) {
	full := strings.Repeat(`{"new_path":"a.py"},`, perPage)
	s, _, _ := fake(t, map[string]string{mr: meta(head, "101"), mr + "/diffs": "[" + strings.TrimSuffix(full, ",") + "]", mr + "/diffs?page=2": `[{"new_path":"b.py"}]`})
	if pr, err := s.Load(context.Background()); err != nil || len(*pr.ChangedFiles) != 101 {
		t.Error(err)
	}
}
