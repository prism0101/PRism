# 0003: Claude as the first live model

Status: proposed

## Decision

`--model NAME` sends the redacted title, description and diff to the Claude API and asks for an explanation first, findings second. Without the flag, PRism makes no network calls. The flag is the authorization that `AGENTS.md` requires.

- **One provider, behind the existing interface.** `internal/claude` implements `prism.Model`. The core does not import it, so another provider is another small package.
- **The official Go SDK**, for streaming, bounded retries and credential lookup. This is the first third-party dependency. It raises the minimum Go version to 1.25 and adds several indirect modules.
- **No default model.** Users choose the cost and data-retention terms by naming one.
- **Bounded.** One request, at most 400 KB of prompt, 32,000 output tokens and five minutes including retries. A larger change is refused, not cut, because a review of half a change looks complete.
- **Refusal fallback is on.** If a safety check declines a request, the API may answer with another Claude model. Findings name the model that answered.
- **Output stays untrusted.** Citations must match the diff, learning notes are labeled as unverified, and the model cannot decide the recommendation.

## Limits

- Tested against a fake server only. Explanation quality, cost and latency on real changes have not been measured.
- The model sees only the diff, not the rest of the repository.
- Redaction is best effort, so anything it misses is sent.
