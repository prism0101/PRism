# 0005 — Human-first review experience

PRism is a human understanding layer for every kind of engineer, not another automated approval bot. We prioritize comprehension, learning and evidence-led verification over the number of issues detected or PRs merged.

## Decision

The report follows a reader's questions: what changed, a code walkthrough, trade-offs, concepts, production risks, then findings, a checklist and verification evidence. See the [sample](../../examples/product-cache/review.md).

- **The model points at code; PRism prints it.** A walkthrough step cites a line range, and the code before and after is copied from the redacted diff within one hunk. A wrong explanation is possible, but invented code is not. Steps, risks and findings with bad citations are discarded, and the report says so.
- **Before and after is always shown**, because understanding the change is the point of the report. Excerpts are bounded to 40 lines a side. Without a model, the first five changed sections are shown without explanations.
- **`--learn` adds educational notes**, kept separate from merge requirements.
- **Risks are not findings.** A risk is something to prepare for even if the code is right. It needs a cited line and a specific check, and it does not change the recommendation, because nearly every change has some.
- **Trade-offs are labeled as inference.** PRism cannot know why the author chose something.
- **The checklist is assembled by code, not by the model**, from failed checks, medium-or-higher findings, risks and verification gaps, with limits and pointers to the full report. No checkbox implies automated approval.
- **The recommendation policy is unchanged.**
- **The JSON schema is now 0.4**, so other tools can show the same walkthrough. A file's `explanation` moved to `walkthrough`, `inferred_learning` holds objects, and `explained_by`, `trade_offs`, `risks` and `checklist` are new. Saved model responses need the new format.

The first version kept excerpts out of JSON and behind `--learn`. Explanations need both: a step is only useful beside its code.

## Try the experience

From a trusted PRism checkout:

```bash
go run ./cmd/prism-review examples/payment-client
go run ./cmd/prism-review --learn --model-response examples/product-cache/model-response.json examples/product-cache
```

The second example uses a synthetic recorded response, not a live model. Redaction is best effort and the full diff must still be reviewed; do not publish private code without permission.

## Limits

- Tested with hand-written responses and a fake server only. Whether real explanations help people understand changes has not been measured.
- A step shows one hunk of one file, so a change spread across files needs several steps.
- The model sees only the diff, so its risks cannot account for code elsewhere.

## Next increments

1. Judge live explanations on real changes. Experience levels were tried and removed ([decision 0006](0006-experience-levels.md)); role-specific views are not started.
2. Add architecture diagrams when actual dependency evidence supports them, along with relevant historical engineering decisions.
3. Answer questions about a change.
4. Evaluate reviewer comprehension, false positives, review time and subsequent defects on reproducible examples. Do not claim fewer production incidents without evidence.
