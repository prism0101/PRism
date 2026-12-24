// Package gitlab reads merge requests from gitlab.com. It only sends GET requests.
package gitlab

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
	"strconv"
	"strings"
	"time"

	"github.com/prism0101/PRism/internal/prism"
)

const (
	timeout       = time.Minute      // for the change itself, all requests together
	checksTimeout = 20 * time.Second // for its pipeline, so a slow one cannot use up the time above
	perPage       = 100
	maxPages      = 30
	maxPipelines  = 5 // how many recent pipelines to look at for one that tested the head commit
	pipelineName  = "GitLab pipeline"
)

// The host is fixed, so a pasted URL cannot send the token anywhere else. Projects can sit in nested groups.
var mergeURL = regexp.MustCompile(`^https://(?:www\.)?gitlab\.com/((?:[A-Za-z0-9_][A-Za-z0-9_.-]*/)+[A-Za-z0-9_][A-Za-z0-9_.-]*)/-/merge_requests/([1-9][0-9]{0,9})(?:[/?#].*)?$`)

// Source is one merge request. It implements prism.Source.
type Source struct {
	api, project, number, token string
	client                      *http.Client
	log                         io.Writer
	checksTimeout               time.Duration
}

// New accepts a merge request URL. token may be empty for public projects.
func New(url, token string, log io.Writer) (*Source, error) {
	m := mergeURL.FindStringSubmatch(url)
	if m == nil {
		return nil, errors.New("not a GitLab merge request URL; expected https://gitlab.com/GROUP/PROJECT/-/merge_requests/NUMBER")
	}
	return &Source{
		api: "https://gitlab.com/api/v4", project: strings.ReplaceAll(m[1], "/", "%2F"), number: m[2], token: token, log: log, checksTimeout: checksTimeout,
		client: &http.Client{CheckRedirect: sameHost},
	}, nil
}

// sameHost follows redirects for renamed projects but never to another host.
func sameHost(req *http.Request, via []*http.Request) error {
	if first := via[0].URL; len(via) > 3 || req.URL.Host != first.Host || req.URL.Scheme != first.Scheme {
		return errors.New("unexpected redirect")
	}
	return nil
}

type merge struct {
	Title       string
	Description string
	Count       string `json:"changes_count"` // "3", or "1000+" when GitLab stopped counting
	Refs        struct {
		Base string `json:"base_sha"`
		Head string `json:"head_sha"`
	} `json:"diff_refs"`
}

// Load fetches the merge request. It fails rather than mix two revisions or review part of a diff.
func (s *Source) Load(parent context.Context) (prism.PullRequest, error) {
	ctx, cancel := context.WithTimeout(parent, timeout)
	defer cancel()
	var none prism.PullRequest
	path := "/projects/" + s.project + "/merge_requests/" + s.number

	var before, after merge
	if err := s.getJSON(ctx, path, &before); err != nil {
		return none, err
	}
	diff, err := s.get(ctx, path+"/raw_diffs")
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
	if before.Refs != after.Refs {
		return none, errors.New("the merge request changed while it was being read; run the command again")
	}
	if after.Refs.Head == "" {
		return none, errors.New("GitLab is still preparing this merge request, or it has no changes; try again later")
	}
	if want, err := strconv.Atoi(cmp.Or(after.Count, "0")); err != nil {
		return none, errors.New("the merge request is larger than GitLab will list in full; review it from a local directory instead (see the README)")
	} else if len(files) != want {
		return none, fmt.Errorf("GitLab listed %d of %d changed files; run the command again", len(files), want)
	}
	pr := prism.PullRequest{
		BaseSHA: after.Refs.Base, HeadSHA: after.Refs.Head, Title: after.Title, Body: after.Description,
		Diff: strings.ToValidUTF8(string(diff), "\uFFFD"), ChangedFiles: &files,
	}
	if err := pr.Validate(); err != nil {
		return none, fmt.Errorf("unexpected GitLab response: %w", err)
	}
	checksCtx, cancelChecks := context.WithTimeout(parent, s.checksTimeout)
	defer cancelChecks()
	pr.Checks = s.checks(checksCtx, path, pr.HeadSHA)
	if err := parent.Err(); err != nil { // the caller gave up; a checks timeout alone is only a gap
		return none, fmt.Errorf("reading from GitLab: %w", err)
	}
	return pr, pr.Validate()
}

func (s *Source) files(ctx context.Context, path string) ([]string, error) {
	names := []string{}
	for page := 1; page <= maxPages; page++ {
		var batch []struct {
			Name string `json:"new_path"`
		}
		if err := s.getJSON(ctx, fmt.Sprintf("%s/diffs?per_page=%d&page=%d", path, perPage, page), &batch); err != nil {
			return nil, err
		}
		for _, f := range batch {
			names = append(names, f.Name)
		}
		if len(batch) < perPage {
			break
		}
	}
	return names, nil
}

type pipeline struct {
	ID      int64
	Project int64 `json:"project_id"` // a fork runs its own pipelines
	SHA     string
	Status  string
}

type job struct {
	Name     string
	Status   string
	Optional bool `json:"allow_failure"`
}

// checks returns the newest pipeline that tested the head commit, and its jobs. Results that cannot
// be read become an "unavailable" check, so the review reports a gap instead of looking complete.
func (s *Source) checks(ctx context.Context, path, head string) []prism.Check {
	checks := []prism.Check{}
	add := func(name, status, sha string) {
		checks = append(checks, prism.Check{Name: name, Status: status, SHA: &sha})
	}
	missing := func(name string, err error) {
		fmt.Fprintf(s.log, "prism-review: could not read all %s: %v\n", name, err)
		add(name, "unavailable", head)
	}

	var recent []pipeline
	if err := s.getJSON(ctx, fmt.Sprintf("%s/pipelines?per_page=%d", path, maxPipelines), &recent); err != nil {
		missing("GitLab pipelines", err)
		return checks
	}
	var found *pipeline
	for i, p := range recent {
		ok, err := s.tested(ctx, p, head)
		if err != nil {
			missing("GitLab pipelines", err)
			return checks
		}
		if ok {
			found = &recent[i]
			break
		}
		// A merge train tests a commit that may not contain the head. Its failure still matters, and
		// keeping its own commit stops it from counting as a result for the head.
		if p.Status == "failed" && prism.ValidSHA(p.SHA) {
			add(pipelineName, "failed", p.SHA)
		}
	}
	if found == nil {
		if len(recent) > 0 {
			missing("GitLab pipelines", errors.New("no recent pipeline tested the current commit"))
		}
		return checks
	}
	// The whole pipeline can fail through parts that are not listed as jobs, such as child pipelines.
	add(pipelineName, status(found.Status, false), head)
	for page := 1; ; page++ {
		var batch []job
		err := s.getJSON(ctx, fmt.Sprintf("/projects/%d/pipelines/%d/jobs?per_page=%d&page=%d", found.Project, found.ID, perPage, page), &batch)
		for _, j := range batch {
			add(j.Name, status(j.Status, j.Optional), head)
		}
		if err == nil && len(batch) == perPage && page == maxPages {
			err = errors.New("too many results")
		}
		if err != nil {
			missing("GitLab jobs", err)
		}
		if err != nil || len(batch) < perPage {
			break
		}
	}
	slices.SortStableFunc(checks, func(a, b prism.Check) int {
		return cmp.Or(cmp.Compare(a.Name, b.Name), cmp.Compare(a.Status, b.Status))
	})
	return checks
}

// tested reports whether p ran on head, or on GitLab's temporary merge of head into the target branch.
func (s *Source) tested(ctx context.Context, p pipeline, head string) (bool, error) {
	if p.SHA == head {
		return true, nil
	}
	if !prism.ValidSHA(p.SHA) { // it becomes part of the next URL
		return false, errors.New("GitLab sent a response that could not be read")
	}
	var commit struct {
		Parents []string `json:"parent_ids"`
	}
	err := s.getJSON(ctx, fmt.Sprintf("/projects/%d/repository/commits/%s", p.Project, p.SHA), &commit)
	if errors.Is(err, errNotFound) { // GitLab deletes temporary commits after a while
		return false, nil
	}
	return len(commit.Parents) > 1 && slices.Contains(commit.Parents, head), err
}

// status maps a pipeline or job. GitLab lets an optional job fail or wait without blocking the merge.
func status(s string, optional bool) string {
	switch {
	case s == "success":
		return "passed"
	case s == "failed" && optional:
		return "neutral"
	case s == "failed":
		return "failed"
	case s == "skipped", s == "manual" && optional:
		return "skipped"
	}
	return "unavailable" // still running, canceled or waiting for someone
}

func (s *Source) getJSON(ctx context.Context, path string, v any) error {
	data, err := s.get(ctx, path)
	if err != nil {
		return err
	}
	if json.Unmarshal(data, v) != nil {
		return errors.New("GitLab sent a response that could not be read")
	}
	return nil
}

// get makes one request, without retries. Its errors never repeat the response body.
func (s *Source) get(ctx context.Context, path string) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.api+path, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "prism-review")
	if s.token != "" {
		req.Header.Set("Authorization", "Bearer "+s.token)
	}
	res, err := s.client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("reading from GitLab: %w", err)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, s.statusError(res.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, prism.MaxBytes+1))
	if err != nil {
		return nil, fmt.Errorf("reading from GitLab: %w", err)
	}
	if len(data) > prism.MaxBytes {
		return nil, fmt.Errorf("GitLab's response is larger than the %d byte limit", prism.MaxBytes)
	}
	return data, nil
}

var errNotFound = errors.New("not found on GitLab, or private")

func (s *Source) statusError(code int) error {
	hint := "set GITLAB_TOKEN to a token that can read this project"
	if s.token != "" {
		hint = "check that GITLAB_TOKEN can read this project"
	}
	switch code {
	case http.StatusTooManyRequests:
		return errors.New("GitLab's rate limit was reached; try later")
	case http.StatusUnauthorized, http.StatusForbidden:
		return fmt.Errorf("GitLab refused access; %s", hint)
	case http.StatusNotFound:
		return fmt.Errorf("%w; %s", errNotFound, hint)
	default:
		return fmt.Errorf("GitLab answered with HTTP status %d", code)
	}
}
