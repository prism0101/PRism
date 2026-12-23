// Package prism builds evidence-linked, advisory pull request reviews.
package prism

import (
	"crypto/sha256"
	"encoding/hex"
	"slices"
	"strconv"
	"strings"
)

// SchemaVersion must change whenever the JSON output changes shape.
const SchemaVersion = "0.5"

// Recommendation statuses.
const (
	NoBlocking  = "no_blocking_concerns_in_reviewed_scope"
	Investigate = "needs_investigation"
	Changes     = "changes_recommended"
)

var (
	severities  = []string{"critical", "high", "medium", "low", "info"} // most severe first
	confidences = []string{"high", "medium", "low"}
	// "skipped" and "neutral" are deliberate outcomes. "not_run" and "unavailable" are missing evidence.
	checkStatuses = []string{"passed", "failed", "skipped", "neutral", "unavailable", "not_run"}
)

// Evidence is one line of the reviewed head revision.
type Evidence struct {
	Path  string `json:"path"`
	Line  int    `json:"line"`
	Side  string `json:"side"`
	SHA   string `json:"sha"`
	Quote string `json:"quote"`
}

// Finding is a claim to confirm, not a proven defect.
type Finding struct {
	ID              string   `json:"id"`
	Source          string   `json:"source"` // "rule:<name>" or "model:<name>"
	Category        string   `json:"category"`
	Severity        string   `json:"severity"`
	Confidence      string   `json:"confidence"`
	Title           string   `json:"title"`
	Evidence        Evidence `json:"evidence"`
	FailureScenario string   `json:"failure_scenario"`
	Impact          string   `json:"impact"`
	Suggestion      string   `json:"suggestion"`
}

// Check is a CI or test result. SHA is nil when the commit it ran on is unknown.
type Check struct {
	Name   string  `json:"name"`
	Status string  `json:"status"`
	SHA    *string `json:"sha"`
}

// FileChange summarizes one changed file.
type FileChange struct {
	Path     string   `json:"path"`
	OldPath  *string  `json:"old_path"`
	Status   string   `json:"status"`
	Kind     string   `json:"kind"`
	Added    int      `json:"added"`
	Removed  int      `json:"removed"`
	Sections []string `json:"sections"`
}

// Excerpt is code copied from the redacted diff, never from a model. Before is empty for purely new
// code and After for purely removed code. The start lines are 0 for an empty side.
type Excerpt struct {
	OldStart  int      `json:"old_start"`
	NewStart  int      `json:"new_start"`
	Before    []string `json:"before"`
	After     []string `json:"after"`
	Truncated bool     `json:"truncated"`
}

// Step is one stop in the walkthrough. Its text is model inference; Source is "diff" if there is none.
type Step struct {
	Source       string   `json:"source"`
	Path         string   `json:"path"`
	Title        *string  `json:"title"`
	Explanation  *string  `json:"explanation"`
	WhyItMatters *string  `json:"why_it_matters"`
	Code         *Excerpt `json:"code"`
}

// TradeOff is a design choice visible in the change. It is inferred, not the author's stated reason.
type TradeOff struct {
	Choice      string `json:"choice"`
	Benefit     string `json:"benefit"`
	Cost        string `json:"cost"`
	Alternative string `json:"alternative"`
}

// Term is a technical word from the explanations, for readers who are new to it.
type Term struct {
	Term    string `json:"term"`
	Meaning string `json:"meaning"`
}

// Concept is an engineering idea the reader needs for this change.
type Concept struct {
	Name        string `json:"concept"`
	Explanation string `json:"explanation"`
	TradeOff    string `json:"trade_off"`
}

// Risk is something to prepare for in production, even if the code is right. It is not a defect and
// does not change the recommendation. The cited line is verified; the claim about it is not.
type Risk struct {
	Source   string   `json:"source"`
	Title    string   `json:"title"`
	Trigger  string   `json:"trigger"`
	Impact   string   `json:"impact"`
	Check    string   `json:"check"`
	Evidence Evidence `json:"evidence"`
}

// ChecklistItem is one thing to do before merging. Evidence lists "path:line" locations.
type ChecklistItem struct {
	Action   string   `json:"action"`
	Source   string   `json:"source"`
	Evidence []string `json:"evidence"`
}

// Recommendation is always advisory.
type Recommendation struct {
	Status   string   `json:"status"`
	Reasons  []string `json:"reasons"`
	Advisory bool     `json:"advisory"`
}

// Review is the versioned output.
type Review struct {
	SchemaVersion    string          `json:"schema_version"`
	BaseSHA          string          `json:"base_sha"`
	HeadSHA          string          `json:"head_sha"`
	Title            string          `json:"title"`
	StatedIntent     *string         `json:"stated_intent"`
	ExplainedBy      *string         `json:"explained_by"` // the model that answered, if one did
	Level            *string         `json:"level"`        // the reader the explanations were written for
	InferredSummary  *string         `json:"inferred_summary"`
	Terms            []Term          `json:"terms"`         // from the model, not verified
	DiffComplete     *bool           `json:"diff_complete"` // nil: no changed-file list to check against
	Files            []FileChange    `json:"files"`
	Walkthrough      []Step          `json:"walkthrough"` // in reading order
	TradeOffs        []TradeOff      `json:"trade_offs"`
	Risks            []Risk          `json:"risks"`
	Checklist        []ChecklistItem `json:"checklist"`
	Findings         []Finding       `json:"findings"`
	Learning         []string        `json:"learning"`
	InferredLearning []Concept       `json:"inferred_learning"` // from the model, not verified
	Reliability      []string        `json:"reliability"`
	Checks           []Check         `json:"checks"`
	VerificationGaps []string        `json:"verification_gaps"`
	Limitations      []string        `json:"limitations"`
	Recommendation   Recommendation  `json:"recommendation"`
}

// findingID is stable while the flagged line is unchanged, even if it moves within the file.
// Line numbers, SHAs and model wording are left out because they vary between runs.
func findingID(source, category, path, quote string, occurrence int) string {
	key := []string{source, category, path, strings.Join(strings.Fields(quote), " "), strconv.Itoa(occurrence)}
	sum := sha256.Sum256([]byte(strings.Join(key, "\x00")))
	return "PR-" + hex.EncodeToString(sum[:])[:12]
}

// dedupe drops repeats, keeps order and never returns nil, so JSON shows [] rather than null.
func dedupe(items []string) []string {
	out := []string{}
	for _, s := range items {
		if !slices.Contains(out, s) {
			out = append(out, s)
		}
	}
	return out
}

func truncate(s string, max int, suffix string) string {
	if r := []rune(s); len(r) > max {
		return string(r[:max]) + suffix
	}
	return s
}
