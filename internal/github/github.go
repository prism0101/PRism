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
	timeout       = time.Minute      // for the change itself, all requests together
	checksTimeout = 20 * time.Second // for its checks, so slow ones cannot use up the time above
	perPage       = 100
	maxPages      = 30 // GitHub lists at most 3,000 files
)

// The host is fixed, so a pasted URL cannot send the token anywhere else.
var pullURL = regexp.MustCompile(`^https://(?:www\.)?github\.com/([A-Za-z0-9-]+)/([A-Za-z0-9._-]+)/pull/([1-9][0-9]{0,9})(?:[/?#].*)?$`)

// Source is one pull request. It implements prism.Source.
type Source struct {
	api, repo, number, token string
	client                   *http.Client
	log                      io.Writer
	checksTimeout            time.Duration
}

// New accepts a pull request URL. token may be empty for public repositories.
func New(url, token string, log io.Writer) (*Source, error) {
	m := pullURL.FindStringSubmatch(url)
	if m == nil || strings.Trim(m[2], ".") == "" {
		return nil, errors.New("not a GitHub pull request URL; expected https://github.com/OWNER/REPO/pull/NUMBER")
	}
	return &Source{
		api: "https://api.github.com", repo: m[1] + "/" + m[2], number: m[3], token: token, log: log, checksTimeout: checksTimeout,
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
func (s *Source) Load(parent context.Context) (prism.PullRequest, error) {
	ctx, cancel := context.WithTimeout(parent, timeout)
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
	checksCtx, cancelChecks := context.WithTimeout(parent, s.checksTimeout)
	defer cancelChecks()
	pr.Checks = s.checks(checksCtx, pr.HeadSHA)
	if err := parent.Err(); err != nil { // the caller gave up; a checks timeout alone is only a gap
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
	CheckSuite struct{ ID int64 } `json:"check_suite"`
}

// workflow identifies what started a GitHub Actions run. Equal values mean a re-run.
type workflow struct {
	ID     int64  `json:"workflow_id"`
	Event  string `json:"event"`
	Branch string `json:"head_branch"`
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

	var workflows map[int64]workflow
	if slices.ContainsFunc(runs, func(r checkRun) bool { return slices.ContainsFunc(runs, r.mayBeRerunAs) }) {
		var err error
		if workflows, err = s.workflows(ctx, sha); err != nil {
			fmt.Fprintf(s.log, "prism-review: could not tell re-runs apart, so older failures are kept: %v\n", err)
		}
	}
	for _, r := range runs {
		if !superseded(r, runs, workflows) {
			add(r.Name, runStatus(r))
		}
	}
	slices.SortStableFunc(checks, func(a, b prism.Check) int {
		return cmp.Or(cmp.Compare(a.Name, b.Name), cmp.Compare(a.Status, b.Status))
	})
	return checks
}

// workflows maps check suites to the workflow that made them. One page is enough: a suite missing
// from it only means that its failures are kept.
func (s *Source) workflows(ctx context.Context, sha string) (map[int64]workflow, error) {
	var batch struct {
		Runs []struct {
			workflow
			Suite        int64      `json:"check_suite_id"`
			PullRequests []struct{} `json:"pull_requests"`
		} `json:"workflow_runs"`
	}
	if err := s.getJSON(ctx, fmt.Sprintf("/actions/runs?head_sha=%s&per_page=%d", sha, perPage), &batch); err != nil {
		return nil, err
	}
	found := map[int64]workflow{}
	for _, r := range batch.Runs {
		// With several pull requests on one commit, a run may have tested another one's merge.
		if r.Suite != 0 && r.ID != 0 && len(r.PullRequests) < 2 {
			found[r.Suite] = r.workflow
		}
	}
	return found, nil
}

func (r checkRun) sameCheck(newer checkRun) bool {
	return newer.ID > r.ID && newer.Name == r.Name && newer.App == r.App
}

// mayBeRerunAs reports whether r failed and newer looks like a finished re-run of it. Only the
// workflow can settle it, because two workflows can share a job name.
func (r checkRun) mayBeRerunAs(newer checkRun) bool {
	status := runStatus(newer)
	return r.sameCheck(newer) && r.App.Slug == "github-actions" && r.CheckSuite != newer.CheckSuite &&
		runStatus(r) == "failed" && (status == "passed" || status == "failed")
}

// superseded reports whether a newer run replaces r: either r was cancelled, which is what
// concurrency limits leave behind, or r failed and the same workflow ran again. Any other repeat is
// kept, because dropping it could hide a failure.
func superseded(r checkRun, runs []checkRun, workflows map[int64]workflow) bool {
	return slices.ContainsFunc(runs, func(o checkRun) bool {
		if r.Conclusion == "cancelled" {
			return r.sameCheck(o) && o.Conclusion != "cancelled"
		}
		was, known := workflows[r.CheckSuite.ID]
		return known && r.mayBeRerunAs(o) && workflows[o.CheckSuite.ID] == was
	})
}

func runStatus(r checkRun) string {
	switch r.Conclusion {
	case "success":
		return "passed"
	case "failure", "timed_out", "startup_failure":
		return "failed"
	case "skipped", "neutral":
		return r.Conclusion
	}
	return "unavailable" // still running, cancelled, stale or waiting for someone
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
