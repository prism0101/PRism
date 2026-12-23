# PRism

**Understand. Learn. Verify. Merge.**

PRism is an early-stage open-source project exploring human-centric pull request intelligence for human- and AI-written code. It aims to help engineers understand changes, retain engineering knowledge, and make evidence-informed decisions about software reliability.

## Why PRism?

More code reviews do not necessarily mean more human understanding. PRism aims to complement existing review systems by making engineering intent, implementation trade-offs, historical context, verification gaps and possible production impact understandable to people.

## Planned MVP

- Analyze a PR diff and metadata with a local fixture or GitHub integration.
- Provide concise explanations with optional code-level learning.
- Present actionable, evidence-linked findings and uncertainty.
- Identify verification gaps and plausible production failure modes.
- Keep merge decisions human-controlled.

## Project status

Bootstrap phase: repository instructions and agent skills only. No functional review engine or validated effectiveness claims yet. The project aims to be language-, model-, host- and coding-agent agnostic; integrations will be added incrementally.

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
