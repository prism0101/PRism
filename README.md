# PRism

**Understand. Learn. Verify. Merge.**

PRism is an early-stage open-source project exploring human-centric pull request intelligence for human- and AI-written code. It aims to help engineers understand changes, retain engineering knowledge, and make evidence-informed decisions about software reliability.

## Why PRism?

More code reviews do not necessarily mean more human understanding. PRism aims to complement existing review systems by making engineering intent, implementation trade-offs, historical context, verification gaps and possible production impact understandable to people.

## Try it

Requires Go 1.25 or later. It makes no network calls unless you pass `--model`.

```bash
go build -o prism-review ./cmd/prism-review
```

```bash
./prism-review --learn --model-response examples/payment-client/model-response.json examples/payment-client
```

The example is synthetic, and its model response is a hand-written file, not real model output. Leave out `--model-response` for rules only, or add `--format json` for the versioned schema.

### Use a live model

This sends the PR title, description and diff to the Claude API, which bills you. Secrets are redacted first, but only on a best-effort basis, so use it only on code you may share.

```bash
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

Replace `MODEL_NAME` with an ID from the [model list](https://platform.claude.com/docs/en/about-claude/models/overview). `--effort` trades cost for depth.

```bash
./prism-review --learn --model MODEL_NAME examples/payment-client
```

If the call fails, you still get the rules-based review, with the reason under its limitations.

### Review your own change

For a real GitHub PR, follow the **[step-by-step reviewer guide](docs/reviewer-guide.md)**: install PRism, fetch the PR head without checking it out, create the fixture, generate a report, validate findings, and submit a human review.

To review your own change, make a directory with `change.diff` (from `git diff BASE...HEAD`) and `pr.json`, using [the example](examples/payment-client/pr.json) as a template.

The exit code is 0 whenever a review is produced, whatever it recommends, and 2 for invalid input. Use `--expect-head SHA` to reject a stale fixture.

## Project status

| Capability | Status |
|---|---|
| Local fixture to Markdown or JSON review | Implemented |
| Rules: likely secrets, disabled TLS verification, destructive SQL | Implemented |
| Verification gaps, stale checks, truncated diffs | Implemented |
| Model boundary that discards findings whose cited line does not match | Implemented |
| Live explanations, learning notes and findings from Claude | Implemented, tested against a fake server only |
| Other model providers, GitHub adapter | Not implemented |
| History retrieval, external review bots, benchmarks | Not implemented |

Known limitations:

- Rules match text patterns line by line, so they miss things and can be wrong. In test and example files, TLS and SQL matches are rated low severity. Effectiveness has not been measured.
- Without a model, the walkthrough describes what changed structurally, not what it means.
- A valid citation proves that a model quoted a real line, not that its claim is right.
- Secret redaction is best effort. Do not rely on it to make private code safe to share.
- JSON output is redacted but not escaped for Markdown; anything displaying it must treat it as untrusted.

Design choices are recorded in [docs/decisions](docs/decisions/0001-offline-mvp.md).

## Working with AI

Read [AGENTS.md](AGENTS.md) before contributing. Reusable skills:
- [PRism development](.agents/skills/prism-development/SKILL.md)
- [PR review](.agents/skills/prism-review/SKILL.md)

Codex and Claude Code are first-class contributors with shared instructions, not separate product architectures.

| Tool | Project instructions | Skill invocation |
| --- | --- | --- |
| Codex | [AGENTS.md](AGENTS.md) | `$prism-development`, `$prism-review` |
| Claude Code | [CLAUDE.md](CLAUDE.md) imports AGENTS.md | `/prism-development`, `/prism-review` |

Start either tool from the repository root. Skill discovery depends on client/version and configuration; if a skill is unavailable, ask the tool to read the canonical file explicitly.

For concurrent work, use separate issue scopes, branches and working directories. For handoffs, record the PR, head SHA, changed files, decisions, test evidence and remaining work. Either tool may implement or review, and a human maintainer decides when to merge.

The repository also includes entry-point instructions for Copilot and Cursor.

## Contributing

Start with a small scoped proposal and reproducible test cases. Keep findings evidence-backed, protect private code and credentials, and document limitations. Avoid committing employer/client source or sensitive data. License selection and contribution governance are pending.
