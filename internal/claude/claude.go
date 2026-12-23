// Package claude connects PRism to the Claude API.
package claude

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"regexp"
	"slices"

	"github.com/anthropics/anthropic-sdk-go/v2"
	"github.com/anthropics/anthropic-sdk-go/v2/option"

	"github.com/sredeepak/PRism/internal/prism"
	"github.com/sredeepak/PRism/internal/prompt"
)

const (
	// DefaultEffort balances depth and cost. Higher levels think longer and cost more.
	DefaultEffort = "medium"
)

// Efforts are the accepted effort levels.
var Efforts = []string{"low", "medium", "high", "xhigh", "max"}

// Provider metadata is shown only in these forms, so a response cannot put its own text in a report.
var (
	modelID   = regexp.MustCompile(`^claude-[a-z0-9-]{1,40}$`)
	requestID = regexp.MustCompile(`^req_[A-Za-z0-9]{1,40}$`)
)

// Model implements prism.Model.
type Model struct {
	name, effort string
	log          io.Writer
	client       anthropic.Client
}

// New returns a model by its exact API name. Credentials come from the environment, for example
// ANTHROPIC_API_KEY. log receives token counts, never PR text.
func New(name, effort string, log io.Writer, opts ...option.RequestOption) *Model {
	return &Model{name: name, effort: cmp.Or(effort, DefaultEffort), log: log, client: anthropic.NewClient(opts...)}
}

// Name returns the requested model.
func (m *Model) Name() string { return m.name }

// Analyze sends the redacted change and returns the model's JSON. prism validates every part of it.
func (m *Model) Analyze(ctx context.Context, req prism.ModelRequest) (prism.ModelReply, error) {
	var none prism.ModelReply
	text, err := prompt.Build(req)
	if err != nil {
		return none, err
	}
	stream := m.client.Beta.Messages.NewStreaming(ctx, anthropic.BetaMessageNewParams{
		Model:     m.name,
		MaxTokens: prompt.MaxOutputTokens,
		System:    []anthropic.BetaTextBlockParam{{Text: prompt.Instructions(req.Level)}},
		Messages:  []anthropic.BetaMessageParam{anthropic.NewBetaUserMessage(anthropic.NewBetaTextBlock(text))},
		OutputConfig: anthropic.BetaOutputConfigParam{
			Effort: anthropic.BetaOutputConfigEffort(m.effort),
			Format: anthropic.BetaJSONOutputFormatParam{Schema: json.RawMessage(prompt.Schema)},
		},
		// If a safety check declines the request, the API retries it on another Claude model.
		Fallbacks: anthropic.BetaFallbacksParamOfDefault(),
		Betas:     []anthropic.AnthropicBeta{anthropic.AnthropicBetaServerSideFallback2026_07_01},
	})
	defer stream.Close()
	var msg anthropic.BetaMessage
	for stream.Next() {
		if err := msg.Accumulate(stream.Current()); err != nil {
			return none, fail("the reply could not be read")
		}
	}
	if err := stream.Err(); err != nil {
		return none, explain(err)
	}
	answered := m.name
	if modelID.MatchString(string(msg.Model)) {
		answered = string(msg.Model)
	}
	fmt.Fprintf(m.log, "prism-review: %s used %d input and %d output tokens\n", answered, msg.Usage.InputTokens, msg.Usage.OutputTokens)

	switch msg.StopReason {
	case anthropic.BetaStopReasonEndTurn:
	case anthropic.BetaStopReasonRefusal:
		return none, fail("the model declined the request")
	case anthropic.BetaStopReasonMaxTokens:
		return none, fail("the reply hit the %d token limit", prompt.MaxOutputTokens)
	case anthropic.BetaStopReasonSchemaEnforcementFailed:
		return none, fail("the reply did not match the requested format")
	default:
		return none, fail("the reply ended early")
	}
	text = ""
	for _, block := range msg.Content {
		if b, ok := block.AsAny().(anthropic.BetaTextBlock); ok {
			text = b.Text // the JSON is in the last text block
		}
	}
	return prompt.Reply(text, answered, req)
}

func fail(format string, args ...any) error {
	return &prism.ModelError{Reason: fmt.Sprintf(format, args...)}
}

// explain gives a reason that is useful but never repeats the provider's error text.
func explain(err error) error {
	var api *anthropic.Error
	if !errors.As(err, &api) {
		if errors.Is(err, context.DeadlineExceeded) || errors.Is(err, context.Canceled) {
			return err
		}
		return fail("could not reach the Claude API; check the network and credentials")
	}
	switch api.StatusCode {
	case 401, 403:
		return fail("the Claude API rejected the credentials (HTTP %d)", api.StatusCode)
	case 404:
		return fail("the Claude API does not know this model (HTTP 404)")
	case 429:
		return fail("the Claude API rate limit was reached (HTTP 429)")
	}
	id := "unknown"
	if requestID.MatchString(api.RequestID) {
		id = api.RequestID
	}
	return fail("Claude API error (HTTP %d, request %s)", api.StatusCode, id)
}

// ValidEffort reports whether the API accepts this effort level.
func ValidEffort(effort string) bool { return slices.Contains(Efforts, effort) }
