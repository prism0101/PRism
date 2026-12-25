# 0006 — Explanations for different experience levels

**Withdrawn.** A developer who reviews about ten pull requests a day told us that being sorted into beginner, intermediate or expert does not suit developers. They want full detail by default. The chat skill and the website dropped levels first ([decision 0010](0010-request-flow-in-chat.md)), and `--level` is now gone from the command line tool too:

- There is one explanation, written for a capable engineer who is new to the code. `--detail`, on by default, includes the learning notes.
- JSON schema 0.6 drops `level` and `terms`. Saved model responses that contain them still work; both are ignored.
- `--same-risks-as` stays. It keeps a second review of the same commit on the same risks and findings.

The rest of this page is the original decision, kept for its reasons.

The same explanation cannot serve someone meeting a pattern for the first time and someone who has run it in production. `--level` lets the reader choose.

## Decision

| Level | Reader | What changes |
|---|---|---|
| `beginner` | Can program, but is new to this kind of system | Short steps, a list of terms, foundational concepts. Learning notes are on unless `--learn=false`. |
| `intermediate` (default) | Capable, but new to this code | The explanations PRism already asked for |
| `expert` | Knows the language and this kind of system | Names patterns without explaining them, and spends words on contracts, ordering, failure modes and operations |

- **The level changes how things are explained, not what is reported.** The model is told to give every reader the same risks, findings, severity and confidence. The recommendation policy never sees the level. The next section makes this hold across runs.
- **The reader chooses.** PRism does not guess experience from an account, commit history or job title.
- **The report names the level it was written for.** A saved response records its own level. If that differs from the one requested, the report says so.
- **Levels need a model.** Without one there is nothing to adapt, and the report says so.
- **The instructions are fixed text per level** in the Claude adapter. Neither PR text nor free-form reader descriptions reach the system prompt.
- **JSON schema 0.5** adds `level` and `terms`. Saved responses without a level still work and count as intermediate.

## The same risks for every reader

Live runs at three levels on one pull request reported five, three and three risks, with only two in common. Instructions cannot fix that, because each run is free to choose again.

`--same-risks-as` takes an earlier JSON review of the same commit. The model receives its risks and findings as a numbered list and may only return new wording. PRism keeps the number of items, cited lines, severity and confidence, and an item that comes back missing or incomplete keeps its earlier wording. If the commit differs, nothing is reused and the report says so.

This guarantees the same items, not that the new wording is faithful. It also means that a risk the first review missed stays missed until the pull request changes.

Hosted reviews used to do this too. The website no longer has reader levels, so each new review there looks again. Reuse had also let a missed risk outlive the seven days that reports are kept, because every reworded report seeded the next.

## Limits

- Two live runs can differ even at one level, unless the second uses `--same-risks-as`.
- One level applies to the whole report. Someone can be an expert in Go and a beginner in databases.
- Changing the level means another model call, and its cost.
