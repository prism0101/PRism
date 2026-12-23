# 0005 — Human-first review experience

PRism is a human understanding layer for every kind of engineer, not another automated approval bot. We prioritize comprehension, learning and evidence-led verification over the number of issues detected or PRs merged.

## Decision

- Default Markdown is a concise reviewer-facing report: what changed, review focus, file walkthrough, findings, conditional reliability considerations, verification evidence and an actionable checklist.
- The existing `--learn` option adds bounded **before/after** code examples and optional educational notes. Examples come only from the redacted actual diff, include base/head line numbers and are explicitly incomplete. Maximum three files, four removed and four added lines in each selected edit; long lines are shortened. No context is invented, and absence of one side means no removed/added line in that edit, not that the entire file was absent.
- Keep deterministic safety recommendations unchanged. The checklist prioritizes medium-or-higher findings, current failed checks and verification gaps, with limits and pointers to the full report. No checkbox implies automated approval.
- Preserve the versioned JSON output; excerpts are Markdown-only presentation data. Do not use this change to add a dashboard, new provider, automatic merge, or unverified runtime claims.
- The code review skill reflects this product priority for human and AI contributors.

## Try the experience

From a trusted PRism checkout:

```bash
go run ./cmd/prism-review examples/payment-client
go run ./cmd/prism-review --learn --model-response examples/payment-client/model-response.json examples/payment-client
```

The second example uses a synthetic recorded response, not a live model. Local rules are limited; without a model, explanations remain structural. Redaction is best effort and the full diff must still be reviewed; do not publish private code without permission.

## Next increments

1. Improve semantic explanations and trade-offs grounded in evidence; offer experience-level and role-specific views rather than generic tutorials.
2. Make selected code examples more relevant to the review's stated intent and important findings, without unbounded output.
3. Add optional architecture diagrams when actual dependency evidence supports them, along with relevant historical engineering decisions.
4. Evaluate reviewer comprehension, false positives, review time and subsequent defects on reproducible examples. Do not claim fewer production incidents without evidence.
