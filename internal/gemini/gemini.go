// Package gemini connects PRism to Google's Gemini API.
package gemini

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/sredeepak/PRism/internal/prism"
	"github.com/sredeepak/PRism/internal/prompt"
)

const (
	endpoint    = "https://generativelanguage.googleapis.com/v1beta/models/"
	maxReply    = 4 << 20 // bytes
	maxAttempts = 3
)

var modelID = regexp.MustCompile(`^gemini-[a-z0-9.-]{1,40}$`)

// ValidModel reports whether name looks like a Gemini model. It is safe in a URL and a report.
func ValidModel(name string) bool { return modelID.MatchString(name) }

// Model implements prism.Model.
type Model struct {
	name, level, key, url string
	log                   io.Writer
	client                *http.Client
	wait                  time.Duration
}

// New returns a model by its exact API name. log receives token counts, never PR text.
func New(name, effort, key string, log io.Writer) *Model {
	level := effort
	if effort == "xhigh" || effort == "max" {
		level = "high" // the most Gemini offers
	}
	return &Model{name: name, level: level, key: key, url: endpoint, log: log, wait: 3 * time.Second,
		// Go would repeat the key header on a redirect to another host.
		client: &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
}

// Name returns the requested model.
func (m *Model) Name() string { return m.name }

type part struct {
	Text    string `json:"text"`
	Thought bool   `json:"thought,omitempty"`
}
type content struct {
	Role  string `json:"role,omitempty"`
	Parts []part `json:"parts"`
}

// Analyze sends the redacted change and returns the model's JSON. prism validates every part of it.
func (m *Model) Analyze(ctx context.Context, req prism.ModelRequest) (prism.ModelReply, error) {
	var none prism.ModelReply
	if m.key == "" {
		return none, fail("GEMINI_API_KEY is not set")
	}
	text, err := prompt.Build(req)
	if err != nil {
		return none, err
	}
	body, err := json.Marshal(map[string]any{
		"systemInstruction": content{Parts: []part{{Text: prompt.Instructions(req)}}},
		"contents":          []content{{Role: "user", Parts: []part{{Text: text}}}},
		"generationConfig": map[string]any{
			"maxOutputTokens":    prompt.MaxOutputTokens,
			"responseMimeType":   "application/json",
			"responseJsonSchema": prompt.Schema(req),
			"thinkingConfig":     map[string]any{"thinkingLevel": m.level},
		},
	})
	if err != nil {
		return none, err
	}
	raw, err := m.send(ctx, body)
	if err != nil {
		return none, err
	}
	var reply struct {
		Candidates []struct {
			Content      content
			FinishReason string
		}
		PromptFeedback struct{ BlockReason string }
		UsageMetadata  struct{ PromptTokenCount, CandidatesTokenCount, ThoughtsTokenCount int }
		ModelVersion   string
	}
	if json.Unmarshal(raw, &reply) != nil {
		return none, fail("the reply could not be read")
	}
	answered := m.name
	if ValidModel(reply.ModelVersion) {
		answered = reply.ModelVersion
	}
	used := reply.UsageMetadata
	fmt.Fprintf(m.log, "prism-review: %s used %d input and %d output tokens\n", answered, used.PromptTokenCount, used.CandidatesTokenCount+used.ThoughtsTokenCount)
	if len(reply.Candidates) == 0 {
		if reply.PromptFeedback.BlockReason != "" {
			return none, fail("the model declined the request")
		}
		return none, fail("the reply was empty")
	}
	switch first := reply.Candidates[0]; first.FinishReason {
	case "STOP":
		var out strings.Builder
		for _, p := range first.Content.Parts {
			if !p.Thought {
				out.WriteString(p.Text)
			}
		}
		return prompt.Reply(out.String(), answered, req)
	case "MAX_TOKENS":
		return none, fail("the reply hit the %d token limit", prompt.MaxOutputTokens)
	case "SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "RECITATION":
		return none, fail("the model declined the request")
	default:
		return none, fail("the reply ended early")
	}
}

// send retries only when the API is overloaded or limits requests, which on the free tier is common and
// often clears within a minute. A limit needs the longer wait.
func (m *Model) send(ctx context.Context, body []byte) ([]byte, error) {
	for attempt := 1; ; attempt++ {
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, m.url+m.name+":generateContent", bytes.NewReader(body))
		if err != nil {
			return nil, err
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("x-goog-api-key", m.key)
		resp, err := m.client.Do(req)
		if err != nil {
			return nil, unreachable(ctx, err)
		}
		raw, err := io.ReadAll(io.LimitReader(resp.Body, maxReply+1))
		resp.Body.Close()
		if err != nil {
			return nil, unreachable(ctx, err)
		}
		wait := m.wait * time.Duration(attempt)
		if resp.StatusCode == http.StatusTooManyRequests {
			wait *= 8
		}
		if (resp.StatusCode == http.StatusServiceUnavailable || resp.StatusCode == http.StatusTooManyRequests) && attempt < maxAttempts {
			select {
			case <-ctx.Done():
				return nil, ctx.Err()
			case <-time.After(wait):
				continue
			}
		}
		if resp.StatusCode != http.StatusOK {
			return nil, explain(resp.StatusCode)
		}
		if len(raw) > maxReply {
			return nil, fail("the reply was too large")
		}
		return raw, nil
	}
}

func fail(format string, args ...any) error {
	return &prism.ModelError{Reason: fmt.Sprintf(format, args...)}
}

func unreachable(ctx context.Context, err error) error {
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return err
	}
	return fail("could not reach the Gemini API; check the network")
}

// explain gives a reason that is useful but never repeats the provider's error text.
func explain(status int) error {
	switch status {
	case 401, 403:
		return fail("the Gemini API rejected the credentials (HTTP %d)", status)
	case 404:
		return fail("the Gemini API does not offer this model to this account (HTTP 404)")
	case 429:
		return fail("the Gemini API quota was reached, or this account's plan does not include the model (HTTP 429)")
	case 503:
		return fail("the Gemini API is overloaded; try again later (HTTP 503)")
	}
	return fail("Gemini API error (HTTP %d)", status)
}
