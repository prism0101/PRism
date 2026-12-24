# PRism in your chat

Follow a request from a route, command or job to the changed code and back. Ask about a numbered step without leaving the conversation. Choose the workflow your client supports.

## Any chat that accepts text

1. [Choose a focus and copy the prompt](https://prism.deepak.live/#chat), or copy the instructions below the metadata in [SKILL.md](https://github.com/prism0101/PRism/blob/main/plugins/prism/skills/understand-pr/SKILL.md).
2. Paste into an approved chat, such as ChatGPT, Gemini, Copilot Chat, Cursor, Claude or a local model. Add a question like “What happens if the payment times out and the client retries?”
3. Provide a GitHub PR, GitLab MR or local change if the chat has access. Otherwise paste a sanitized diff and the relevant caller and tests. A private URL alone grants no access.
4. Check the cited lines. If the route is missing, supply the handler or registration code and ask the chat to continue from there.

The prompt picker works without sign-in and takes no code. Your chat's permissions and data policies apply. No PRism binary or additional model key is required.

## macOS, Linux and other Unix systems

This installs the skill for the AI tools you have, and a `prism-pr` command that starts a review. Read [install.sh](https://github.com/prism0101/PRism/blob/main/install.sh) first; it copies three text files into your home folder and needs only Git.

```bash
git clone https://github.com/prism0101/PRism.git
```

```bash
sh PRism/install.sh
```

Then, in a clone of the repository you review:

```bash
prism-pr 128
```

It starts Claude Code, Codex, Gemini CLI, Copilot CLI, Cursor's agent or OpenCode, whichever it finds first. Add `--with codex` to choose, or `--brief` for less. Pull the clone and run `install.sh` again to update; `sh PRism/install.sh --uninstall` removes it.

## VS Code

[Install the extension from the Marketplace](https://marketplace.visualstudio.com/items?itemName=prism0101.prism-pr), or search Extensions for `prism0101.prism-pr`. It includes the skill, and adds **PRism: Explain a Pull Request** to the Command Palette and to GitHub's pull request list.

## Codex, Gemini CLI, Cursor, GitHub Copilot, OpenCode and others

This works on any system with Node.js, including Windows. Inspect the skill first. Then run this in the repository you review, and pick your tools when asked:

```bash
npx skills add prism0101/PRism --skill understand-pr
```

[`skills`](https://github.com/vercel-labs/skills) is an open source installer by Vercel. It needs Node.js and reports installs unless `DISABLE_TELEMETRY=1` is set. To do without it, copy the whole folder from a PRism clone on macOS or Linux:

```bash
mkdir -p ~/.agents/skills
cp -R plugins/prism/skills/understand-pr ~/.agents/skills/
```

Restart the client in the project you want to review.

- Codex — `$understand-pr 128`
- Gemini CLI — check `gemini skills list --all`, then ask “Use the understand-pr skill to trace the current branch against main.”
- Other clients with skill support — put the same folder in their documented skill directory. If discovery fails, paste the instructions directly.

## Claude Code

```
/plugin marketplace add prism0101/PRism
/plugin install prism@prism
```

Start a new session and use `/prism:understand-pr 128`. Replace 128 with your own PR number or URL.

## Review depth and verification

Detailed tracing is the default (`--detail`). Add `--brief` for the flow and pre-merge checks. Ask about a specific function, error path, data change or test. When available, existing editor definitions and call hierarchy can help verify callers.

The instructions ask the assistant to stay read-only, flag missing evidence and avoid posting or approving. Enforce permissions in your own client. Model responses and tool access vary.

## What has been tried

| Tool | Result |
|---|---|
| Claude Code, terminal | Runs on six real pull requests, including three with this version |
| Codex CLI, Gemini CLI, OpenCode | Each finds the installed skill. No full explanation has been run with a GPT or Gemini model yet |
| Cursor, GitHub Copilot | The installer puts the files in place. Not opened in the tool |
| Plain instructions, with a smaller Claude model | Worked, including the citation check |
| Pasted diff, no repository | Worked with a Claude model, and marked what it could not trace |

GitLab, Azure DevOps, Bitbucket and Windows have not had a full run. On Windows the citation check needs the shell that comes with Git. [Tell us](https://github.com/prism0101/PRism/issues) how it does in your tool.

## Citation checks

With a trusted installation, shell permission and the relevant commits in local Git, the skill uses [check-citations.sh](https://github.com/prism0101/PRism/blob/main/plugins/prism/skills/understand-pr/scripts/check-citations.sh) to compare cited text against committed lines. Inspect it before use. It cannot verify the interpretation. Copy only SKILL.md for a text-only workflow. Without the helper, expect a disclosure that the script did not run.

Read [Decision 0010 — Follow the request, in chat](https://github.com/prism0101/PRism/blob/main/docs/decisions/0010-request-flow-in-chat.md) for the test results and limitations.
