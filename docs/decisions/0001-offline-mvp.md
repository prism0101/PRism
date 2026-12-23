# 0001: Offline MVP

Status: proposed

## Decisions

- **Python, standard library only.** It keeps the tool easy to self-host and audit. The cost is hand-written validation instead of a schema library. Revisit if the schema grows.
- **Local fixture before GitHub.** Reviews are reproducible without credentials. `PullRequestSource` is where a host adapter goes.
- **Redact first.** Likely secrets are removed straight after parsing, so rules, models and output only see redacted text.
- **Models must quote their evidence.** A finding is kept only if its path, head line and quote match the diff. This stops invented locations, not wrong reasoning.
- **Fixed recommendation policy.** Failed checks and high-confidence rule findings lead to "changes recommended". Model findings can lead only to "needs investigation", so text injected into a PR cannot decide the outcome through a model.
- **Finding IDs ignore line numbers.** They hash the source, category, path and flagged line, so an ID survives code moving within a file. It changes if the line is edited.

## Deferred

A live model provider, a GitHub adapter, webhooks, storage and history retrieval.
