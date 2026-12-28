# Build and test the VS Code extension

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

Run `node --test vscode/extension.test.js` from PRism's root. The explain and review page commands were also clicked through in VS Code 1.151 on Linux, with stand-ins for GitHub's list and Claude's panel. The right-click item was then clicked in GitHub Pull Requests 0.188.0 itself, with a simulated sign-in and one public pull request as data. Points beside the code were tried there as well, in the diff of PRism #21, with GitHub's answers simulated: they stood under their lines and nothing was sent to GitHub. Terminal links and the walk-through were used on a real answer about PRism #21, in a clone where that commit was not checked out. A full explanation has been run on Windows with version 0.3.0. Tracing was run in VS Code on Linux with the Go extension on [Cobra #2044](https://github.com/spf13/cobra/pull/2044) and with rust-analyzer on [axum #3465](https://github.com/tokio-rs/axum/pull/3465), with the cursor on a function name and inside a body. The callers it listed matched a text search. Other languages, and tracing on Windows or macOS, have not been tried.

For manual QA, try an unfamiliar PR before reading the author's explanation. Record the first incorrect or missing hop, the source line that corrects it and whether you could predict a test outcome. Remove private details before sharing feedback.
