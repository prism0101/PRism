# PRism instructions for Claude Code

@AGENTS.md

Use the shared skills via the project-local Claude entry points:
- `/prism-trace` — follow a request through the checked-out change in this conversation. Detail is on by default.
- `/prism-review` — PR review and explanation.
- `/prism-development` — implementation and testing.

The canonical workflows live under .agents/skills/. Read the relevant canonical SKILL.md when invoked. Follow the shared branch and handoff protocol; either Claude Code or Codex may implement or independently review. Do not assume access to another agent's chat, tools or credentials.
