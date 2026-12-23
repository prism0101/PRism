# 0006 — Explanations for different experience levels

The same explanation cannot serve someone meeting a pattern for the first time and someone who has run it in production. `--level` lets the reader choose.

## Decision

| Level | Reader | What changes |
|---|---|---|
| `beginner` | Can program, but is new to this kind of system | Short steps, a list of terms, foundational concepts. Learning notes are on unless `--learn=false`. |
| `intermediate` (default) | Capable, but new to this code | The explanations PRism already asked for |
| `expert` | Knows the language and this kind of system | Names patterns without explaining them, and spends words on contracts, ordering, failure modes and operations |

See one change at each level: [beginner](../../examples/product-cache/review.beginner.md), [intermediate](../../examples/product-cache/review.md), [expert](../../examples/product-cache/review.expert.md).

- **The level changes how things are explained, not what is reported.** The model is told to give every reader the same risks, findings, severity and confidence. The recommendation policy never sees the level.
- **The reader chooses.** PRism does not guess experience from an account, commit history or job title.
- **The report names the level it was written for.** A saved response records its own level. If that differs from the one requested, the report says so.
- **Levels need a model.** Without one there is nothing to adapt, and the report says so.
- **The instructions are fixed text per level** in the Claude adapter. Neither PR text nor free-form reader descriptions reach the system prompt.
- **JSON schema 0.5** adds `level` and `terms`. Saved responses without a level still work and count as intermediate.

## Limits

- Tested with hand-written responses and a fake server only. Whether a live model keeps the levels distinct, or the risks the same, has not been measured. Two live runs can differ even at one level.
- One level applies to the whole report. Someone can be an expert in Go and a beginner in databases.
- Changing the level means another model call, and its cost.
