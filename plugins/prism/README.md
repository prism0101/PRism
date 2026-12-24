# PRism in your chat

Pull requests explained for humans, not agents.

A skill that explains a pull request where you already work: the Claude Code terminal, or its extension inside VS Code. It follows a request from its entry point (a route, command or job) to the code that changed and back out, then explains each changed function and argument. There is no binary to install: the plugin is [one text file of instructions](https://github.com/sredeepak/PRism/blob/main/plugins/prism/skills/understand-pr/SKILL.md) that you can read first.

## Install

In Claude Code:

```
/plugin marketplace add sredeepak/PRism
/plugin install prism@prism
```

## Use

From a clone of the repository, with the PR's number, URL or branch:

```
/prism:understand-pr 128
/prism:understand-pr 128 --brief
```

Full detail is the default. `--brief` gives the flow and the questions to settle before approving. Then ask about any numbered step.

### Codex and other agents

Copy [SKILL.md](https://github.com/sredeepak/PRism/blob/main/plugins/prism/skills/understand-pr/SKILL.md) to `~/.agents/skills/understand-pr/SKILL.md` and start a new session. In Codex, use `$understand-pr 128`. Any chat that can read your repository can also follow the file as instructions. Only Claude Code has been tried.

### Better call information

If a [code intelligence plugin](https://code.claude.com/docs/en/plugins/code-intelligence) is installed and the PR is already checked out, the skill also uses its call information.

## What it does not do

- It does not run, build or check out the PR's code, post comments, or approve.
- It is written by a model, so open the cited lines for anything that matters to your decision.
- Your code goes to the model provider your chat already uses. PRism adds no service of its own.

Read [Decision 0010 — Follow the request, in chat](https://github.com/sredeepak/PRism/blob/main/docs/decisions/0010-request-flow-in-chat.md) for the test results and limitations.
