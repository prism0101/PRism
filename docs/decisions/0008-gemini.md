# 0008: Gemini as a second model provider

Status: proposed

## Decision

`--model gemini-...` sends the redacted change to Google's Gemini API, using `GEMINI_API_KEY`. The name chooses the provider; there is still no default model.

- `internal/prompt` holds the instructions, response schema and size limits, so both providers are asked for the same review. Validation in the core is unchanged.
- The adapter uses the standard library. One request does not justify another SDK.
- Only an "overloaded" or "quota reached" reply is retried, at most twice, waiting up to 48 seconds for a quota. On the free tier both come and go within a minute. Redirects are not followed, because Go would repeat the key header on another host.
- The website names the provider before a review starts, and says that Google may use free-tier input.

## Limits

- Gemini has no equivalent of the refusal fallback in [0003](0003-live-model.md). A declined request gives the rules-based review.
- `--effort xhigh` and `max` are sent as `high`.
- Quality depends on the model. Compare reports before changing the hosted one.
