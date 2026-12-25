# PRism · Understand a pull request

AI writes code faster than people can read it. PRism helps you understand a change before you approve it: it follows one request from its entry point, through the changed functions, and back out to the caller.

![Choosing which AI tool explains a pull request in VS Code](https://raw.githubusercontent.com/prism0101/PRism/main/docs/assets/vscode-explain.png)

- **PRism: Explain a Pull Request** uses the AI tool you already have. You get the flow step by step, what each changed function and argument does, one input before and after the change, and what to check before approving.
- **PRism: Trace Request from Cursor** steps through callers and calls with your language extension, without AI.

No binary, PRism account or extra API key. The extension is one readable file, [extension.js](extension.js), plus the [understand-pr skill](../plugins/prism/README.md). It is an early preview: [tell us](https://github.com/prism0101/PRism/issues) the first step it gets wrong.

## Explain a pull request

[Install PRism from the Marketplace](https://marketplace.visualstudio.com/items?itemName=prism0101.prism-pr). Open a clone of the repository, then do one of these:

- Run **PRism: Explain a Pull Request** from the Command Palette, or from the **…** menu in Source Control. Type a number, link, branch or route and press Enter. On a feature branch, its name is already filled in.
- With [GitHub Pull Requests](https://marketplace.visualstudio.com/items?itemName=GitHub.vscode-pull-request-github) installed, right-click a pull request in its list and choose the same command.

The first time, pick where the answer should appear. PRism remembers it, so next time the explanation starts right away. To change it, use the gear in the box where you type the number.

| Choice | What happens |
| --- | --- |
| Copilot chat | Opens VS Code's own chat with `/understand-pr` and the skill in this extension. Needs Copilot or a model you added. It may ask before each command: PRism only needs to read, so `git fetch`, `git diff`, `git show`, `git log` and `git grep` are fine to allow, once or for the session |
| Claude Code panel | Shown if you have Claude's extension. Fills in the request; you press Enter. VS Code asks once to open the link, and Claude may ask to read PRism's skill file. Allowing that one read is enough |
| Claude Code in the terminal | Starts it with this extension's skill loaded, so it does not ask to read files elsewhere |
| Codex, Gemini CLI, Copilot CLI, OpenCode | Opens a terminal and starts that tool with one sentence. It must be installed |
| Copy the prompt | Copies the full instructions, for any other chat that can read the repository |

PRism sends nothing to the internet itself. The tool you pick reads the code under its own data policy. The answer ends with questions you can ask next: reply with a letter, a step number or your own question. Without the extension, [install the skill](../plugins/prism/README.md) and ask in your chat.

## Compare with the review page

**PRism: Open Review Page on This Computer** opens PRism's own page at http://localhost:8080 in your browser, on the change you last explained. Read its before-and-after code, automatic checks and pre-merge list beside the explanation in your chat.

- It needs [Docker](https://docs.docker.com/get-started/get-docker/) or the [`prism-review` command](https://github.com/prism0101/PRism#install-the-command-without-a-clone). The first time, Docker downloads about 4 MB.
- It runs in a terminal named **PRism · page**. Close that terminal to stop it and delete its reports.
- The extension talks only to that page. The page reads the change from github.com or gitlab.com. For private repositories or AI explanations, [start it yourself with your keys](https://github.com/prism0101/PRism#3-add-private-repositories-or-ai-explanations); the command then uses the page that is already running.
- For a branch or route there is no link to open, so it shows the start page.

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

## Build it yourself

Without Node.js, [download a build](https://github.com/prism0101/PRism#install-the-command-without-a-clone) and install its `prism-pr.vsix`.

You need Node.js and a clone of PRism. This builds `vscode/prism-pr.vsix`:

```bash
node vscode/package.mjs
```

```bash
code --install-extension vscode/prism-pr.vsix
```

If the `code` command is missing, use **Extensions: Install from VSIX...** in the Command Palette.

## Test it

Run `node --test vscode/extension.test.js` from PRism's root. The explain and review page commands were also clicked through in VS Code 1.151 on Linux, with stand-ins for GitHub's list and Claude's panel. A full explanation has been run on Windows with version 0.3.0. Tracing from the cursor has only been tested against a simulated editor.

 For manual QA, try an unfamiliar PR before reading the author's explanation. Record the first incorrect or missing hop, the source line that corrects it and whether you could predict a test outcome. Remove private details before sharing feedback.
