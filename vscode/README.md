# Trace a request inside a PR

This is a source-only VS Code prototype. No npm install, compiled PRism executable, API key or Marketplace install is needed. Review [extension.js](extension.js) and [package.json](package.json) before loading them. Installing an extension still means trusting code. Use an isolated checkout for unfamiliar changes. Keep Workspace Trust enabled and review what your language server runs.

## Start in chat without the extension

Install the [understand-pr skill](../plugins/prism/README.md). It needs nothing from this folder. Use only a chat service allowed to read the repository.

- Claude Code — `/prism:understand-pr POST /path`
- Codex — `$understand-pr POST /path`
- Gemini CLI — ask “Use the understand-pr skill to trace POST /path.”
- Text-only chat — [copy a prompt](https://prism.deepak.live/#chat) and add a sanitized diff and relevant callers.
- Any repository-aware chat — use the skill text as instructions, then give it a route, symbol or PR link.

Detail is on by default. Try `--brief` for a quick pass. Ask “Where is the response header actually written?” in the same conversation. You should get evidence inline. No new document per PR.

## Add editor navigation

1. Clone PRism to a separate, trusted directory. From its root on macOS or Linux, run `code --new-window --extensionDevelopmentPath="$PWD/vscode" /path/to/review-checkout`. On Windows use absolute paths for both directories. This opens an Extension Development Host. The extension is available only in that window.
2. Use [GitHub Pull Requests](https://marketplace.visualstudio.com/items?itemName=GitHub.vscode-pull-request-github) to check out the PR, or use a pre-existing checkout. Verify the commit. Open the actual working file on the changed side. Virtual diffs, remote workspaces and untrusted folders are unsupported.
3. Enable the language extension for that repository, for example rust-analyzer for Rust. Wait for indexing. Place the cursor on a changed function and run **PRism: Trace Request from Cursor** from the Command Palette.
4. **Follow a caller** toward a route. Pick a numbered location to inspect a call site. The list can be incomplete: in our trials rust-analyzer missed production callers in two of three pull requests and showed only tests. Use **Search for this name** before deciding that nothing else calls it. **Follow a call** moves into an implementation. Use **Go to definition** for indirection and **Inspect type and documentation** for a symbol. Esc ends the trace. Start again on an argument to inspect it directly. Changing direction from an earlier location replaces that side of the path.
5. **Preview chat prompt** shows the exact single-line prompt. Confirm **Copy** only if the paths may be shared. Paste it into an approved repository-aware chat, never a shell. PRism neither opens the terminal nor sends code. Your chat tool may independently read and transmit files.

No PR API integration or automatic route discovery is required. The editor shows candidate locations in one workspace folder. It cannot prove runtime order, bridge every macro or match callbacks across queues. The chat verifies the path against source and tests. Restart the trace after edits or a branch change.

## Reproduce the Rust checks

Read-only exercises on public source. These are expectations from reading diffs and tests, not results from executing the Rust application.

| PR | Start with | What the trace must distinguish |
| --- | --- | --- |
| [Axum #2903](https://github.com/tokio-rs/axum/pull/2903) | POST to an existing GET route | Registration fills default method fallbacks. An explicit per-route fallback survives. An unknown path follows a different branch. |
| [Axum #3465](https://github.com/tokio-rs/axum/pull/3465) | `mna_fallback_not_405` | The handler chooses 404. Follow the future to `RouteFuture::poll` to explain why the framework no longer inserts Allow. Compare 405 and a supplied header. |
| [Axum #3981](https://github.com/tokio-rs/axum/pull/3981) | `explicit_root_route_nested_router` | Compare the mount point with its trailing-slash variant. Check `RootNestBehavior` during registration and request extensions during dispatch. A handler name alone cannot distinguish the URLs. |

Run `node --test vscode/extension.test.js` from PRism's root for mocked provider tests. For manual QA, try an unfamiliar PR before reading the author's explanation. Record the first incorrect or missing hop, the source line that corrects it and whether you could predict a test outcome. Remove private details before sharing feedback.
