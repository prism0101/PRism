# PRism

**Understand. Learn. Verify. Merge.**

PRism is an early-stage open-source project exploring human-centric pull request intelligence for human- and AI-written code. It aims to help engineers understand changes, retain engineering knowledge, and make evidence-informed decisions about software reliability.

## Why PRism?

More code reviews do not necessarily mean more human understanding. PRism aims to complement existing review systems by making engineering intent, implementation trade-offs, historical context, verification gaps and possible production impact understandable to people.

## Try it

Requires Go 1.25 or later. It uses the network only when you give it a GitHub URL or pass `--model`.

```bash
go build -o prism-review ./cmd/prism-review
```

```bash
./prism-review --learn --model-response examples/product-cache/model-response.json examples/product-cache
```

**[See the report it prints](examples/product-cache/review.md)**: what changed, the code before and after, the trade-offs, the concept behind it, what could go wrong in production, and what to check before merging.

The example is synthetic, and its explanations are hand-written, not real model output. Leave out `--model-response` to see what works without a model: before-and-after code, rules and gaps, but no explanations. `--learn` adds the learning notes. Add `--format json` for the versioned schema.

### Review a GitHub pull request

```bash
./prism-review --learn https://github.com/OWNER/REPO/pull/NUMBER
```

This only reads: PRism never comments, approves or merges. Public repositories need no token, but GitHub limits anonymous use. For private ones, set `GH_TOKEN`. The simplest source is the `gh` CLI:

```bash
GH_TOKEN=$(gh auth token) ./prism-review --learn https://github.com/OWNER/REPO/pull/NUMBER
```

A fine-grained token with read access to pull requests, contents and commit statuses is narrower, but GitHub does not let it read check runs in private repositories, so the review reports them as a gap.

Only github.com is supported. If GitHub says a diff is too large, use a local directory as described below.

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

To review a change that is not on GitHub, make a directory with `change.diff` (from `git diff BASE...HEAD`) and `pr.json`, using [the example](examples/payment-client/pr.json) as a template.

The exit code is 0 whenever a review is produced, whatever it recommends, and 2 for invalid input. Use `--expect-head SHA` to reject any other revision.

## Project status

| Capability | Status |
|---|---|
| Local fixture to Markdown or JSON review | Implemented |
| Read a pull request and its checks from github.com | Implemented |
| Before-and-after code and a pre-merge checklist | Implemented, with or without a model |
| Rules: likely secrets, disabled TLS verification, destructive SQL | Implemented |
| Verification gaps, stale checks, truncated diffs | Implemented |
| Model boundary that discards findings whose cited line does not match | Implemented |
| Walkthrough, trade-offs, concepts, production risks and findings explained by Claude | Implemented, tested against a fake server only |
| Other model providers and code hosts, posting to GitHub | Not implemented |
| Explanations by experience level, diagrams, questions about a change | Not implemented |
| History retrieval, external review bots, benchmarks | Not implemented |

Known limitations:

- Rules match text patterns line by line, so they miss things and can be wrong. In test and example files, TLS and SQL matches are rated low severity. Effectiveness has not been measured.
- Without a model, the walkthrough shows the first five changed sections and does not explain them.
- Code excerpts and cited lines always come from the diff. What a model says about them can still be wrong.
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

Try the [first contribution walkthrough](CONTRIBUTING.md), read the [code of conduct](CODE_OF_CONDUCT.md), or [suggest a review improvement](https://github.com/sredeepak/PRism/issues/new/choose). Please follow the [security policy](SECURITY.md) for sensitive reports.

See the [architecture](docs/architecture.md), [roadmap](ROADMAP.md) and [changelog](CHANGELOG.md). Human maintainers decide which changes to merge and release.

## License

PRism is licensed under the [Apache License, Version 2.0](LICENSE).
