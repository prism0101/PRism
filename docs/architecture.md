# How a PRism review works

```mermaid
flowchart TD
    A["GitHub PR, GitLab MR or pr.json + change.diff"] --> B["Parse revisions and diff"]
    B --> C["Local rules and verification gaps"]
    B --> D["Optional explanation from a recording, Claude or Gemini"]
    D --> E["Check cited lines"]
    C --> F["Markdown or JSON report"]
    E --> F
    F --> G["Human verifies evidence and decides"]
```

[Run a review](reviewer-guide.md) or follow the [payment example](../examples/payment-client/pr.json) and its [diff](../examples/payment-client/change.diff) through the CLI.

1. **Read the change.** The [CLI](../cmd/prism-review) accepts a github.com pull request URL, a gitlab.com merge request URL or a fixture directory. The metadata describes the PR and checks. The diff supplies the actual lines. Use `--expect-head` when you know the revision you intend to review.
2. **Collect evidence.** The [Go core](../internal/prism) parses the diff, tracks file and line locations, applies text rules and identifies verification gaps. Missing context limits what a reviewer can conclude.
3. **Optionally add explanations.** The default review uses local rules. A recorded response exercises the model boundary offline. The live provider receives redacted review data only when selected with `--model`. See [the provider decision](decisions/0003-live-model.md). Redaction is best effort.
4. **Validate and present.** Walkthrough steps cite line ranges, and PRism copies the code before and after from the redacted diff. Steps, risks and findings with mismatched evidence are discarded. A matching citation still needs human judgment. Markdown adds a checklist and optional learning notes. JSON consumers must safely render untrusted strings.

## What to verify

Run `go run ./cmd/prism-review --detail examples/payment-client` from the repository root. Compare the before and after excerpts against the diff. Check whether the reported evidence covers the revision you plan to merge. A successful CLI exit means a report was produced. Read its limitations and verify the change yourself.

See [the human review decision](decisions/0005-human-review-experience.md) for the presentation choices.
