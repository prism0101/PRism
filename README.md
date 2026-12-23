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

The repository also includes entry-point instructions for Claude, Copilot and Cursor. If your tool does not automatically discover these instructions, explicitly ask it to read AGENTS.md and the relevant skill.

## Contributing

Start with a small scoped proposal and reproducible test cases. Keep findings evidence-backed, protect private code and credentials, and document limitations. Avoid committing employer/client source or sensitive data. License selection and contribution governance are pending.
