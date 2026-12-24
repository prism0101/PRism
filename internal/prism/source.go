package prism

import (
	"context"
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

// MaxBytes limits each input, whether read from disk or from a host.
const MaxBytes = 5_000_000

// ValidSHA reports whether s is a full lowercase commit SHA, and so safe to put in a URL path.
func ValidSHA(s string) bool { return fullSHA.MatchString(s) }

var fullSHA = regexp.MustCompile(`^[0-9a-f]{40}(?:[0-9a-f]{24})?$`)

// PullRequest is the host-neutral input to a review.
type PullRequest struct {
	BaseSHA, HeadSHA string
	Title, Body      string
	Diff             string
	Checks           []Check
	ChangedFiles     *[]string // the host's own list, used to detect a truncated diff; nil if unknown
}

// Source loads a pull request. Host adapters implement it.
type Source interface {
	Load(context.Context) (PullRequest, error)
}

// Validate checks what the review relies on. Every Source must call it.
func (pr PullRequest) Validate() error {
	switch {
	case strings.TrimSpace(pr.Title) == "":
		return errors.New("title must be a non-empty string")
	case !fullSHA.MatchString(pr.BaseSHA):
		return errors.New("base_sha must be a full lowercase commit SHA")
	case !fullSHA.MatchString(pr.HeadSHA):
		return errors.New("head_sha must be a full lowercase commit SHA")
	}
	for _, c := range pr.Checks {
		if c.Name == "" {
			return errors.New("each check needs a name")
		}
		if !slices.Contains(checkStatuses, c.Status) {
			return fmt.Errorf("check status must be one of %s", strings.Join(checkStatuses, ", "))
		}
	}
	return nil
}

// FixtureSource is a directory holding pr.json (metadata) and change.diff (git unified diff).
type FixtureSource struct{ Dir string }

// Load reads and validates the fixture.
func (s FixtureSource) Load(context.Context) (PullRequest, error) {
	var none PullRequest
	raw, err := readLimited(filepath.Join(s.Dir, "pr.json"))
	if err != nil {
		return none, err
	}
	diff, err := readLimited(filepath.Join(s.Dir, "change.diff"))
	if err != nil {
		return none, err
	}
	return ParseFixture(raw, diff)
}

// ParseFixture validates the same two inputs whether selected in the UI or read from disk.
func ParseFixture(raw, diff string) (PullRequest, error) {
	var none PullRequest
	if len(raw) > MaxBytes || len(diff) > MaxBytes {
		return none, errors.New("fixture input exceeds size limit")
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
	pr := PullRequest{
		BaseSHA: meta.BaseSHA, HeadSHA: meta.HeadSHA, Title: meta.Title, Body: meta.Body,
		Diff: diff, Checks: meta.Checks, ChangedFiles: meta.ChangedFiles,
	}
	if err := pr.Validate(); err != nil {
		return none, err
	}
	return pr, nil
}

func readLimited(path string) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, MaxBytes+1))
	if err != nil {
		return "", err
	}
	if len(data) > MaxBytes {
		return "", fmt.Errorf("%s is larger than the %d byte limit", path, MaxBytes)
	}
	return strings.ToValidUTF8(string(data), "\uFFFD"), nil
}
