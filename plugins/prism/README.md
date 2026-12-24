# PRism in your chat

Pull requests explained for humans, not agents.

A skill that explains a pull request in the AI tool you already use. It follows a request from its entry point (a route, command or job) to the code that changed and back out, then explains each changed function and argument. There is no binary to install. The plugin is [one text file of instructions](https://github.com/sredeepak/PRism/blob/main/plugins/prism/skills/understand-pr/SKILL.md) and [a short shell script](https://github.com/sredeepak/PRism/blob/main/plugins/prism/skills/understand-pr/scripts/check-citations.sh) that checks its citations. You can read both first.

## Install

The skill is not tied to one AI tool, model, programming language or code host. It follows the open [Agent Skills](https://agentskills.io) format.

### Codex, Gemini CLI, Cursor, GitHub Copilot, OpenCode and others

Run this in the repository you review, and pick your tools when asked:

```
npx skills add sredeepak/PRism --skill understand-pr
```

[`skills`](https://github.com/vercel-labs/skills) is an open source installer by Vercel. It needs Node.js and reports installs unless `DISABLE_TELEMETRY=1` is set. To do without it, copy the whole [understand-pr folder](https://github.com/sredeepak/PRism/tree/main/plugins/prism/skills/understand-pr) to `~/.agents/skills/understand-pr`, which many tools read, or to the skills folder your tool documents.

### Claude Code

```
/plugin marketplace add sredeepak/PRism
/plugin install prism@prism
```

### Any other chat

Paste the text of [SKILL.md](https://github.com/sredeepak/PRism/blob/main/plugins/prism/skills/understand-pr/SKILL.md), then the diff. Without access to the repository it can explain the diff, but not trace who calls the code or check its citations.

## Use

From a clone of the repository, give a PR number, URL or branch:

| Tool | Type |
|---|---|
| Claude Code | `/prism:understand-pr 128` |
| Codex | `$understand-pr 128` |
| Any other | `Use the understand-pr skill to explain PR 128` |

Full detail is the default. Add `--brief` for the flow and the questions to settle before approving. Then ask about any numbered step.

### What has been tried

| Tool | Result |
|---|---|
| Claude Code, terminal | Ten runs on real pull requests |
| Codex CLI, Gemini CLI, OpenCode | Each finds the installed skill. No full explanation has been run with a GPT or Gemini model yet |
| Cursor, GitHub Copilot | The installer puts the files in place. Not opened in the tool |
| Plain instructions, with a smaller Claude model | Worked, including the citation check |
| Pasted diff, no repository | Worked, and marked what it could not trace |

Pull requests were fetched from GitHub. GitLab, Azure DevOps and Bitbucket use the commands in the skill but have not had a full run. Neither has Windows, where the citation check needs the shell that comes with Git. Quality depends on the model you choose. [Tell us](https://github.com/sredeepak/PRism/issues) how it does in yours.

### Better call information

In Claude Code, if a [code intelligence plugin](https://code.claude.com/docs/en/plugins/code-intelligence) is installed and the PR is already checked out, the skill also uses its call information.

## The citation check

Before answering, the skill runs a script that looks up each cited line in Git, at the PR's commit, and compares it with the text it was cited for. The answer ends with the count. The script needs only Git and a shell, reads nothing but the repository's history, and sends nothing. In Claude Code this one script runs without a prompt. Other tools may ask first.

It catches made-up files and wrong line numbers. It does not catch a wrong explanation of a real line, or a citation the model left off its list.

## What it does not do

- It does not run, build or check out the PR's code, post comments, or approve.
- It is written by a model, so open the cited lines for anything that matters to your decision.
- Your code goes to the model provider your chat already uses. PRism adds no service of its own.

Read [Decision 0010 — Follow the request, in chat](https://github.com/sredeepak/PRism/blob/main/docs/decisions/0010-request-flow-in-chat.md) for the test results and limitations.
