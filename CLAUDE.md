# PRism instructions for Claude Code

@AGENTS.md

Use the shared skills via the project-local Claude entry points:
- `/prism:understand-pr` — follow a request through a change in this conversation. Install it first: see [the plugin guide](plugins/prism/README.md).
- `/prism-review` — PR review and explanation.
- `/prism-development` — implementation and testing.

The canonical walkthrough lives at `plugins/prism/skills/understand-pr/SKILL.md`. Development and review workflows live under `.agents/skills/`. Read the relevant canonical SKILL.md when invoked. Follow the shared branch and handoff protocol; any authorized assistant may implement or independently review. Do not assume access to another agent's chat, tools or credentials.
