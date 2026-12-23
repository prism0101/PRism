// Package github reads pull requests from github.com. It only sends GET requests.
package github

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/sredeepak/PRism/internal/prism"
)

const (
	timeout  = time.Minute // for all requests together
	perPage  = 100
	maxPages = 30 // GitHub lists at most 3,000 files
)

// The host is fixed, so a pasted URL cannot send the token anywhere else.
var pullURL = regexp.MustCompile(`^https://(?:www\.)?github\.com/([A-Za-z0-9-]+)/([A-Za-z0-9._-]+)/pull/([1-9][0-9]{0,9})(?:[/?#].*)?$`)

// Source is one pull request. It implements prism.Source.
type Source struct {
	api, repo, number, token string
	client                   *http.Client
	log                      io.Writer
}

// New accepts a pull request URL. token may be empty for public repositories.
func New(url, token string, log io.Writer) (*Source, error) {
	m := pullURL.FindStringSubmatch(url)
	if m == nil || strings.Trim(m[2], ".") == "" {
		return nil, errors.New("not a GitHub pull request URL; expected https://github.com/OWNER/REPO/pull/NUMBER")
	}
	return &Source{
		api: "https://api.github.com", repo: m[1] + "/" + m[2], number: m[3], token: token, log: log,
		client: &http.Client{CheckRedirect: sameHost},
	}, nil
}

// sameHost follows redirects for renamed repositories but never to another host.
func sameHost(req *http.Request, via []*http.Request) error {
	if first := via[0].URL; len(via) > 3 || req.URL.Host != first.Host || req.URL.Scheme != first.Scheme {
		return errors.New("unexpected redirect")
	}
	return nil
}

type pull struct {
	Title        string
	Body         string
	ChangedFiles int `json:"changed_files"`
	Base, Head   struct{ SHA string }
}

// Load fetches the pull request. It fails rather than mix two revisions or review part of a diff.
func (s *Source) Load(ctx context.Context) (prism.PullRequest, error) {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	var none prism.PullRequest
	path := "/pulls/" + s.number

	var before, after pull
	if err := s.getJSON(ctx, path, &before); err != nil {
		return none, err
	}
	diff, err := s.get(ctx, path, "application/vnd.github.diff")
	if err != nil {
		return none, err
	}
	files, err := s.files(ctx, path)
	if err != nil {
		return none, err
	}
	// The diff and file list are not addressed by commit, so confirm that nothing moved meanwhile.
	if err := s.getJSON(ctx, path, &after); err != nil {
		return none, err
	}
	if before.Head != after.Head || before.Base != after.Base {
		return none, errors.New("the pull request changed while it was being read; run the command again")
	}
	if len(files) != after.ChangedFiles {
		return none, fmt.Errorf("GitHub listed %d of %d changed files; run the command again", len(files), after.ChangedFiles)
	}
	pr := prism.PullRequest{
		BaseSHA: after.Base.SHA, HeadSHA: after.Head.SHA, Title: after.Title, Body: after.Body,
		Diff: strings.ToValidUTF8(string(diff), "\uFFFD"), ChangedFiles: &files,
	}
	// Validate first: the head SHA becomes part of the next URLs.
	if err := pr.Validate(); err != nil {
		return none, fmt.Errorf("unexpected GitHub response: %w", err)
	}
	pr.Checks = s.checks(ctx, pr.HeadSHA)
	if err := ctx.Err(); err != nil {
		return none, fmt.Errorf("reading from GitHub: %w", err)
	}
	return pr, pr.Validate()
}

func (s *Source) files(ctx context.Context, path string) ([]string, error) {
	names := []string{}
	for page := 1; page <= maxPages; page++ {
		var batch []struct{ Filename string }
		if err := s.getJSON(ctx, fmt.Sprintf("%s/files?per_page=%d&page=%d", path, perPage, page), &batch); err != nil {
			return nil, err
		}
		for _, f := range batch {
			names = append(names, f.Filename)
		}
		if len(batch) < perPage {
			break
		}
	}
	return names, nil
}

type checkRun struct {
	ID         int64
	Name       string
	Status     string
	Conclusion string
	App        struct{ Slug string }
}

// checks returns check runs and commit statuses for the head commit. Results that cannot be read
// become an "unavailable" check, so the review reports a gap instead of looking complete.
func (s *Source) checks(ctx context.Context, sha string) []prism.Check {
	checks := []prism.Check{}
	add := func(name, status string) { checks = append(checks, prism.Check{Name: name, Status: status, SHA: &sha}) }
	missing := func(name string, err error) {
		fmt.Fprintf(s.log, "prism-review: could not read all %s: %v\n", name, err)
		add(name, "unavailable")
	}

	var runs []checkRun
	for page := 1; ; page++ {
		var batch struct {
			CheckRuns []checkRun `json:"check_runs"`
		}
		err := s.getJSON(ctx, fmt.Sprintf("/commits/%s/check-runs?per_page=%d&page=%d", sha, perPage, page), &batch)
		runs = append(runs, batch.CheckRuns...)
		if err == nil && len(batch.CheckRuns) == perPage && page == maxPages {
			err = errors.New("too many results")
		}
		if err != nil {
			missing("GitHub check runs", err)
		}
		if err != nil || len(batch.CheckRuns) < perPage {
			break
		}
	}
	for _, r := range runs {
		if !superseded(r, runs) {
			add(r.Name, runStatus(r))
		}
	}

	for page := 1; ; page++ {
		var batch struct {
			Statuses []struct{ Context, State string }
		}
		err := s.getJSON(ctx, fmt.Sprintf("/commits/%s/status?per_page=%d&page=%d", sha, perPage, page), &batch)
		for _, c := range batch.Statuses {
			add(c.Context, commitStatus(c.State))
		}
		if err == nil && len(batch.Statuses) == perPage && page == maxPages {
			err = errors.New("too many results")
		}
		if err != nil {
			missing("GitHub commit statuses", err)
		}
		if err != nil || len(batch.Statuses) < perPage {
			break
		}
	}
	slices.SortStableFunc(checks, func(a, b prism.Check) int {
		return cmp.Or(cmp.Compare(a.Name, b.Name), cmp.Compare(a.Status, b.Status))
	})
	return checks
}

// superseded reports whether r was cancelled and a newer run of the same check exists, which is
// what concurrency limits leave behind. Any other repeat is kept: two workflows can share a job
// name, and dropping one could hide a failure.
func superseded(r checkRun, runs []checkRun) bool {
	return r.Conclusion == "cancelled" && slices.ContainsFunc(runs, func(o checkRun) bool {
		return o.ID > r.ID && o.Name == r.Name && o.App == r.App && o.Conclusion != "cancelled"
	})
}

func runStatus(r checkRun) string {
	switch r.Conclusion {
	case "success":
		return "passed"
	case "failure", "timed_out", "startup_failure":
		return "failed"
	case "skipped":
		return "not_run"
	}
	return "unavailable" // still running, cancelled, neutral, stale or waiting for someone
}

func commitStatus(state string) string {
	switch state {
	case "success":
		return "passed"
	case "failure", "error":
		return "failed"
	}
	return "unavailable"
}

func (s *Source) getJSON(ctx context.Context, path string, v any) error {
	data, err := s.get(ctx, path, "application/vnd.github+json")
	if err != nil {
		return err
	}
	if json.Unmarshal(data, v) != nil {
		return errors.New("GitHub sent a response that could not be read")
	}
	return nil
}

// get makes one request, without retries. Its errors never repeat the response body.
func (s *Source) get(ctx context.Context, path, accept string) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.api+"/repos/"+s.repo+path, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", accept)
	req.Header.Set("User-Agent", "prism-review")
	req.Header.Set("X-GitHub-Api-Version", "2022-11-28")
	if s.token != "" {
		req.Header.Set("Authorization", "Bearer "+s.token)
	}
	res, err := s.client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("reading from GitHub: %w", err)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, s.statusError(res)
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, prism.MaxBytes+1))
	if err != nil {
		return nil, fmt.Errorf("reading from GitHub: %w", err)
	}
	if len(data) > prism.MaxBytes {
		return nil, fmt.Errorf("GitHub's response is larger than the %d byte limit", prism.MaxBytes)
	}
	return data, nil
}

func (s *Source) statusError(res *http.Response) error {
	hint := "set GH_TOKEN to a token that can read this repository"
	if s.token != "" {
		hint = "check that your GitHub token can read this repository"
	}
	switch code := res.StatusCode; {
	case code == http.StatusTooManyRequests, code == http.StatusForbidden && (res.Header.Get("X-RateLimit-Remaining") == "0" || res.Header.Get("Retry-After") != ""):
		if s.token == "" {
			return errors.New("GitHub's rate limit was reached; set GH_TOKEN for a higher one, or try later")
		}
		return errors.New("GitHub's rate limit was reached; try later")
	case code == http.StatusUnauthorized:
		return errors.New("GitHub rejected the token in GH_TOKEN or GITHUB_TOKEN")
	case code == http.StatusForbidden:
		return fmt.Errorf("GitHub refused access; %s", hint)
	case code == http.StatusNotFound:
		return fmt.Errorf("not found on GitHub, or private; %s", hint)
	case code == http.StatusNotAcceptable:
		return errors.New("the diff is too large for GitHub's API; review it from a local directory instead (see the README)")
	default:
		return fmt.Errorf("GitHub answered with HTTP status %d", code)
	}
}
