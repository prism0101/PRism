# PRism

**Understand. Learn. Verify. Merge.**

PRism is an early-stage open-source project exploring human-centric pull request intelligence for human- and AI-written code. It aims to help engineers understand changes, retain engineering knowledge, and make evidence-informed decisions about software reliability.

## Why PRism?

More code reviews do not necessarily mean more human understanding. PRism aims to complement existing review systems by making engineering intent, implementation trade-offs, historical context, verification gaps and possible production impact understandable to people.

## Try it

Requires Python 3.11 or later. There are no runtime dependencies, and it makes no network calls.

```bash
python3 -m venv .venv && .venv/bin/pip install -e '.[dev]'
```

```bash
.venv/bin/prism-review examples/payment-client --learn --model-response examples/payment-client/model-response.json
```

The example is synthetic, and its model response is a hand-written file, not real model output. Leave out `--model-response` for rules only, or add `--format json` for the versioned schema.

To review your own change, make a directory with `change.diff` (from `git diff BASE...HEAD`) and `pr.json`, using [the example](examples/payment-client/pr.json) as a template.

The exit code is 0 whenever a review is produced, whatever it recommends, and 2 for invalid input. Use `--expect-head SHA` to reject a stale fixture.

## Project status

| Capability | Status |
|---|---|
| Local fixture to Markdown or JSON review | Implemented |
| Rules: likely secrets, disabled TLS verification, destructive SQL | Implemented |
| Verification gaps, stale checks, truncated diffs | Implemented |
| Model boundary that discards findings whose cited line does not match | Implemented, replay only |
| Live model provider, GitHub adapter | Not implemented |
| History retrieval, external review bots, benchmarks | Not implemented |

Known limitations:

- Rules match text patterns line by line, so they miss things and can be wrong. Effectiveness has not been measured.
- Without a model, the walkthrough describes what changed structurally, not what it means.
- A valid citation proves that a model quoted a real line, not that its claim is right.
- Secret redaction is best effort. Do not rely on it to make private code safe to share.
- JSON output is redacted but not escaped; anything displaying it must treat it as untrusted.

Design choices are recorded in [docs/decisions](docs/decisions/0001-offline-mvp.md).

## Working with AI

Read [AGENTS.md](AGENTS.md) before contributing. Reusable skills:
- [PRism development](.agents/skills/prism-development/SKILL.md)
- [PR review](.agents/skills/prism-review/SKILL.md)

Codex reads these files directly. Claude Code reads the same files through `CLAUDE.md` and symlinks in `.claude/skills/`; on Windows, enable Git symlink support (`core.symlinks=true`) before cloning. There are also entry points for Copilot and Cursor. If your tool does not automatically discover these instructions, explicitly ask it to read AGENTS.md and the relevant skill.

## Contributing

Start with a small scoped proposal and reproducible test cases. Keep findings evidence-backed, protect private code and credentials, and document limitations. Avoid committing employer/client source or sensitive data. License selection and contribution governance are pending.
