# PRism for VS Code

Understand a pull request without leaving the editor. **This is an early preview and is not on the Marketplace yet.**

- **PRism: Explain a Pull Request** follows a request to the changed code and back, in the AI tool you already use.
- **PRism: Trace Request from Cursor** steps through callers and calls yourself, with no AI.

It adds no binary, account or API key. The code is one readable file, [extension.js](extension.js), plus the [understand-pr skill](../plugins/prism/README.md).

## Install

You need Node.js and a clone of PRism. Build the extension file, then install it:

```bash
node vscode/package.mjs
```

```bash
code --install-extension vscode/prism-pr.vsix
```

If the `code` command is missing, use **Extensions: Install from VSIX...** in the Command Palette. To remove it, uninstall **PRism** in the Extensions view.

## Explain a pull request

Open a clone of the repository, then do one of these:

- Run **PRism: Explain a Pull Request** from the Command Palette and enter a number, URL, branch or route.
- With [GitHub Pull Requests](https://marketplace.visualstudio.com/items?itemName=GitHub.vscode-pull-request-github) installed, right-click a pull request in its list and choose the same command.

Then pick where the answer should appear. Your last choice is offered first.

| Choice | What happens |
| --- | --- |
| Chat in VS Code | Opens chat with `/understand-pr` and the skill in this extension. Needs Copilot or a model you added |
| Claude Code, Codex, Gemini CLI, Copilot CLI, OpenCode | Opens a terminal and starts that tool with one sentence. It must be installed |
| Copy the prompt | For any other chat that can read the repository |

PRism sends nothing itself. The tool you pick reads the code under its own data policy. Without the extension, [install the skill](../plugins/prism/README.md) and ask in your chat.

## Trace callers from the cursor

1. Check out the pull request, or use an existing checkout, and open a changed file from disk. Diff views, remote workspaces and untrusted folders are not supported. Use an isolated checkout for unfamiliar changes: language servers can run build scripts.
2. Enable the language extension for that repository, for example rust-analyzer for Rust, and wait for it to finish indexing. Place the cursor on a changed function and run **PRism: Trace Request from Cursor**.
3. **Follow a caller** goes toward the route. The list can be incomplete: in our trials rust-analyzer missed production callers in two of three pull requests and showed only tests. Use **Search for this name** before deciding that nothing else calls it.
4. **Follow a call** moves into an implementation. **Go to definition** and **Inspect type and documentation** help with one symbol. Esc ends the trace. Changing direction from an earlier location replaces that side of the path.
5. **Preview chat prompt** shows a prompt with the locations you visited. It is copied only after you confirm.

The editor shows candidate locations in one workspace folder. It cannot prove runtime order, bridge every macro or match callbacks across queues. The chat verifies the path against source and tests. Restart the trace after edits or a branch change.

## Reproduce the Rust checks

Read-only exercises on public source. These are expectations from reading diffs and tests, not results from executing the Rust application.

| PR | Start with | What the trace must distinguish |
| --- | --- | --- |
| [Axum #2903](https://github.com/tokio-rs/axum/pull/2903) | POST to an existing GET route | Registration fills default method fallbacks. An explicit per-route fallback survives. An unknown path follows a different branch. |
| [Axum #3465](https://github.com/tokio-rs/axum/pull/3465) | `mna_fallback_not_405` | The handler chooses 404. Follow the future to `RouteFuture::poll` to explain why the framework no longer inserts Allow. Compare 405 and a supplied header. |
| [Axum #3981](https://github.com/tokio-rs/axum/pull/3981) | `explicit_root_route_nested_router` | Compare the mount point with its trailing-slash variant. Check `RootNestBehavior` during registration and request extensions during dispatch. A handler name alone cannot distinguish the URLs. |

## Test it

Run `node --test vscode/extension.test.js` from PRism's root. The explain command was also clicked through in VS Code 1.151 on Linux, up to the sign-in of the chat, with a stand-in for GitHub's list. Tracing from the cursor has only been tested against a simulated editor.

 For manual QA, try an unfamiliar PR before reading the author's explanation. Record the first incorrect or missing hop, the source line that corrects it and whether you could predict a test outcome. Remove private details before sharing feedback.
