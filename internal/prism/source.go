package prism

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
)

const maxBytes = 5_000_000

var fullSHA = regexp.MustCompile(`^[0-9a-f]{40}(?:[0-9a-f]{24})?$`)

// PullRequest is the host-neutral input to a review.
type PullRequest struct {
	BaseSHA, HeadSHA string
	Title, Body      string
	Diff             string
	Checks           []Check
	ChangedFiles     *[]string // the host's own list, used to detect a truncated diff; nil if unknown
}

// Source loads a pull request. Host adapters implement it; only FixtureSource exists today.
type Source interface {
	Load() (PullRequest, error)
}

// FixtureSource is a directory holding pr.json (metadata) and change.diff (git unified diff).
type FixtureSource struct{ Dir string }

// Load reads and validates the fixture.
func (s FixtureSource) Load() (PullRequest, error) {
	var none PullRequest
	raw, err := readLimited(filepath.Join(s.Dir, "pr.json"))
	if err != nil {
		return none, err
	}
	var meta struct {
		Title        string    `json:"title"`
		Body         string    `json:"body"`
		BaseSHA      string    `json:"base_sha"`
		HeadSHA      string    `json:"head_sha"`
		ChangedFiles *[]string `json:"changed_files"`
		Checks       []Check   `json:"checks"`
	}
	if err := json.Unmarshal([]byte(raw), &meta); err != nil {
		return none, fmt.Errorf("pr.json is invalid: %w", err)
	}
	switch {
	case strings.TrimSpace(meta.Title) == "":
		return none, errors.New("title must be a non-empty string")
	case !fullSHA.MatchString(meta.BaseSHA):
		return none, errors.New("base_sha must be a full lowercase commit SHA")
	case !fullSHA.MatchString(meta.HeadSHA):
		return none, errors.New("head_sha must be a full lowercase commit SHA")
	}
	for _, c := range meta.Checks {
		if c.Name == "" {
			return none, errors.New("each check needs a name")
		}
		if !slices.Contains(checkStatuses, c.Status) {
			return none, fmt.Errorf("check status must be one of %s", strings.Join(checkStatuses, ", "))
		}
	}
	diff, err := readLimited(filepath.Join(s.Dir, "change.diff"))
	if err != nil {
		return none, err
	}
	return PullRequest{
		BaseSHA: meta.BaseSHA, HeadSHA: meta.HeadSHA, Title: meta.Title, Body: meta.Body,
		Diff: diff, Checks: meta.Checks, ChangedFiles: meta.ChangedFiles,
	}, nil
}

func readLimited(path string) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, maxBytes+1))
	if err != nil {
		return "", err
	}
	if len(data) > maxBytes {
		return "", fmt.Errorf("%s is larger than the %d byte limit", path, maxBytes)
	}
	return strings.ToValidUTF8(string(data), "\uFFFD"), nil
}
