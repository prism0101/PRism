# PRism in your chat

Follow a request from a route, command or job to the changed code and back. Ask about a numbered step without leaving the conversation. Choose the workflow your client supports.

## Any chat that accepts text

1. [Choose a focus and copy the prompt](https://prism.deepak.live/#chat), or copy the instructions below the metadata in [SKILL.md](https://github.com/sredeepak/PRism/blob/main/plugins/prism/skills/understand-pr/SKILL.md).
2. Paste into an approved chat, such as ChatGPT, Gemini, Copilot Chat, Cursor, Claude or a local model. Add a question like “What happens if the payment times out and the client retries?”
3. Provide a GitHub PR, GitLab MR or local change if the chat has access. Otherwise paste a sanitized diff and the relevant caller and tests. A private URL alone grants no access.
4. Check the cited lines. If the route is missing, supply the handler or registration code and ask the chat to continue from there.

The prompt picker works without sign-in and takes no code. Your chat's permissions and data policies apply. No PRism binary or additional model key is required.

## Codex and Gemini CLI

Inspect the skill first. From a PRism clone on macOS or Linux, copy the standalone skill into your personal skills directory.

```bash
mkdir -p ~/.agents/skills/understand-pr
cp -i plugins/prism/skills/understand-pr/{SKILL.md,check-citations.sh} ~/.agents/skills/understand-pr/SKILL.md
```

Restart the client in the project you want to review.

- Codex — `$understand-pr 128`
- Gemini CLI — check `gemini skills list --all`, then ask “Use the understand-pr skill to trace the current branch against main.”
- Other clients with skill support — put the same file in their documented skill directory. If discovery fails, paste the instructions directly.

## Claude Code

```
/plugin marketplace add sredeepak/PRism
/plugin install prism@prism
```

Start a new session and use `/prism:understand-pr 128`. Replace 128 with your own PR number or URL.

## Review depth and verification

Detailed tracing is the default (`--detail`). Add `--brief` for the flow and pre-merge checks. Ask about a specific function, error path, data change or test. When available, existing editor definitions and call hierarchy can help verify callers.

The instructions ask the assistant to stay read-only, flag missing evidence and avoid posting or approving. Enforce permissions in your own client. We verified discovery in Codex and Gemini CLI and plugin validation in Claude Code. Model responses and tool access vary.

## Citation checks

With a trusted installation, shell permission and the relevant commits in local Git, the skill uses [check-citations.sh](https://github.com/sredeepak/PRism/blob/main/plugins/prism/skills/understand-pr/check-citations.sh) to compare cited text against committed lines. Inspect it before use. It cannot verify the interpretation. Copy only SKILL.md for a text-only workflow. Without the helper, expect a disclosure that the script did not run.

Read [Decision 0010 — Follow the request, in chat](https://github.com/sredeepak/PRism/blob/main/docs/decisions/0010-request-flow-in-chat.md) for the test results and limitations.
