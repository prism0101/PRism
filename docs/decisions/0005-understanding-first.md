# 0005: Understanding comes before bug detection

Status: proposed

## Context

Many tools ask whether something is wrong with a change. PRism should also help the person reviewing it understand the change, why it matters, how to maintain it and what could go wrong in production.

## Decision

The report is ordered for a reader: what changed, a code walkthrough, trade-offs, concepts, production risks, then findings and a checklist. See the [sample](../../examples/product-cache/review.md).

- **The model points at code; PRism prints it.** A walkthrough step cites a line range, and the code before and after is copied from the redacted diff. A wrong explanation is possible, but invented code is not. Steps, risks and findings with bad citations are discarded, and the report says so.
- **Risks are not findings.** A risk is something to prepare for even if the code is right. It needs a cited line and a specific check, and it does not change the recommendation, because nearly every change has some.
- **Trade-offs are labeled as inference.** PRism cannot know why the author chose something.
- **The checklist is assembled by code, not by the model**, from failed checks, findings, risks and verification gaps.
- **It still works without a model.** The report then shows the first changed sections before and after, without explanations.
- **Learning notes are shown by default.** `--learn=false` hides them.
- **The JSON schema is now 0.4.** A file's `explanation` moved to `walkthrough`, `inferred_learning` holds objects, and `explained_by`, `trade_offs`, `risks` and `checklist` are new. Saved model responses need the new format.

## Limits

- Tested with hand-written responses and a fake server only. Whether real explanations help people understand changes has not been measured.
- A step shows one unbroken part of one file, at most 40 lines a side, so a change spread across files needs several steps.
- The model sees only the diff, so its risks cannot account for code elsewhere.

## Next

1. Explanations adapted to the reader's experience.
2. Visual explanations of architectural changes.
3. Questions about a change.
