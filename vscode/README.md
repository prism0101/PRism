# Understand a pull request before you approve it

Type a PR number. Get the path a request takes through the change, what each changed function does, and what could go wrong, with a file and line for every step. It runs in the AI tool you already use.

![Typing a pull request number in VS Code, choosing a tool, and reading the explanation in Claude Code](https://raw.githubusercontent.com/prism0101/PRism/main/docs/assets/vscode-demo.gif)

*A real run on [PRism #21](https://github.com/prism0101/PRism/pull/21) with Claude Code. The wait of about two minutes is cut. Newer answers put what to check first.*

## Try it in a minute

1. Open a clone of any repository.
2. Press `Ctrl+Shift+P` (`Cmd+Shift+P` on a Mac) and run **PRism: Explain a Pull Request**.
3. Type a PR number and press Enter. Pick your AI tool; PRism asks only once.

No PRism account, no extra API key, nothing else to install.

## What you get

| Part of the answer | What it tells you |
| --- | --- |
| **In one line** | What changed for a user or caller |
| **Before you approve** | What matters most, first: risks, docs the code does not live up to, missing tests |
| **The flow** | Numbered steps from the route, command or job to the changed code and back |
| **Watch it run** | One example input, before and after the change |
| **Each changed function** | What it is for, every argument and where it comes from, how it can fail |
| **Ask next** | Reply `A`, `B` or `C`, a step number, or your own question |

Stop after the second part on an easy change, or read on when you need to understand it. Here is the first point of an answer about [Flask #5637](https://github.com/pallets/flask/pull/5637), which adds a list of trusted hosts:

> **A `before_request` callback that returns a response serves untrusted hosts anyway.** The failed check isn't raised on the spot. It is stored as `request.routing_exception` (`src/flask/ctx.py:325`) and only raised inside `dispatch_request` (`src/flask/app.py:891`).

We ran Flask 3.1.0 to check, and it does. Answers are written by an AI model and can be wrong, so open the lines they cite.

## Use the AI tool you have

| Tool | What happens |
| --- | --- |
| Claude Code panel | Fills in the request. You press Enter |
| Claude Code in the terminal | Starts right away with PRism's instructions loaded |
| Copilot chat | Opens VS Code's own chat with `/understand-pr` |
| Codex, Gemini CLI, Copilot CLI, OpenCode | Opens a terminal and starts the tool |
| Any other chat | Copies the full instructions for you to paste |

- **Change the tool:** use the gear in the box where you type the number.
- **More ways in:** the **…** menu in Source Control, or right-click a PR in [GitHub Pull Requests](https://marketplace.visualstudio.com/items?itemName=GitHub.vscode-pull-request-github). You can also type a link, a branch or a route such as `POST /pay`.
- **Several repositories in one window:** open the common folder. PRism asks which repository the change is in, the one you are looking at first, and tells the AI what else is open, so that it can look for effects there.
- **If your tool asks for permission:** PRism only needs to read. `git fetch`, `git diff`, `git show`, `git log` and `git grep` are fine to allow, and so are its own instructions and its scripts: `read-change.sh` prints just the changed functions, `check-change.sh` lists gaps such as a package or route that nothing mentions, and `check-citations.sh` checks the cited lines and keeps the notes of a map you turned on.

## Read it as a page, beside the code

**With Claude Code in the terminal, there is nothing to copy.** When the explanation is done, PRism asks if it should open the page. For every other tool, copy the answer and run **PRism: Read a Copied Explanation**. In a terminal, `/copy` may first ask which part: choose the full response.

![An explanation in VS Code: labelled points with buttons, next to the code that a point cites](https://raw.githubusercontent.com/prism0101/PRism/main/docs/assets/vscode-reading-view.png)

- **Open code** shows the line as it is in the pull request.
- **Copy as comment** copies a point for you to paste into the review. PRism never posts anything.
- **Checked** keeps track of the points you have dealt with, until you close the page.
- **The flow is drawn as boxes,** grouped by file, with new and changed steps in color and the places where the path stops early.
- Functions stay folded until you want the detail.

It opens only when you ask for it. The page has no network access.

## Jump from a step to its code

- **In a terminal that PRism opened,** hold Ctrl (Cmd on macOS) and click a `file:line` in the answer.
- **In any chat,** copy the answer and run **PRism: Walk Through a Copied Explanation**. Move up and down the steps to see each line. The list stays open while you click in the code. Press Enter to hide it and go on with the arrows above the code, or Esc to stop.

The line opens as it is in the pull request, even if you have not checked it out. If PRism cannot tell which commit that is, it opens your own copy and says so.

## See the points where you review

Choose **Show beside the code** when an explanation is ready, or copy an answer and run **PRism: Show Points Beside the Code**. The reading view does the same. Each point then sits under its line, in your files and in diffs, also those of the GitHub Pull Requests extension.

- **Copy as Comment** gives you the text, to paste as your own review comment.
- **Checked** hides a point you are done with. VS Code's **Comments** list shows them all.
- What each changed function is for is folded, behind a small sign beside its line.
- **PRism: Hide Points Beside the Code** takes them away.

If the pull request is not checked out, open its files from PRism or from a diff. The files in your file list lack its lines.

Only you see them. PRism cannot post to GitHub or GitLab.

![PRism's note under a changed line in a diff, with buttons to copy it or mark it as checked](https://raw.githubusercontent.com/prism0101/PRism/main/docs/assets/vscode-points.png)

## See the change as a graph

Run **PRism: Draw a Graph of a Change** and type a number or pick the current branch. Or click **See it as a graph** in the reading view.

![A graph of a change: the picked function in the middle, what calls it on the left, what it calls on the right](https://raw.githubusercontent.com/prism0101/PRism/main/docs/assets/vscode-graph.png)

- **What changed** is in color: new, changed and removed functions. What calls them is on the left, what they call on the right.
- **Click a box** to see its callers, its calls and its tests. Click a line to open it.
- **Other repositories** in the same window appear when their code uses an address that the change touches.
- **Whole repository** shows its modules, how strongly they are tied, and which ones the change touches.

PRism reads the graph from Git on your computer, without an AI, so it costs nothing. A full line was read from the code. A dashed line only matches by name. Calls through an interface, a callback or a framework can be missing.

## Look up what you do not know

Right-click in the code and pick **PRism: Explain What Is on the Screen**. It lists the concepts there, such as a mutex or a presigned URL, and the language features, such as a Go interface or a Rust borrow. Pick one to read what it is, what it solves and what to look for. The last entry says how the language is structured.

While you review, hovering shows the same cards: in files opened from a pull request, and in files that the explanation you opened last names. Elsewhere hovers stay quiet. If the explanation says why something matters in this change, the card says so too.

The cards are written by hand and come with the extension, so they cost nothing and send nothing. There are cards for Go, Rust, Python, TypeScript, JavaScript, Java and C++. A card is found by the look of the line, so it can now and then be the wrong one.

## Keep a map of the repository

Run **PRism: Keep a Map of This Repository** once. From then on, each explanation leaves short notes on what the product, its modules and functions are for, and later explanations build on them.

- **Hover over a function** that has a note to see what it is for.
- **PRism: Show Where This Line Belongs,** also in the right-click menu, goes from a line up to its function, its module and what the product does. It can ask your AI tool about just that line.
- Every note says that an AI wrote it, and whether the file has changed since.
- Notes about a pull request join the map only after it is merged.

The map is a hidden folder, `.prism`, in your clone. Git ignores it, so it is never committed, but backup and sync tools may copy it. Delete the folder to turn the map off.

## See the change in your browser

**PRism: Open Review Page on This Computer** opens PRism's own page at http://localhost:8080 in your browser, on the change you last explained. Read its before-and-after code, automatic checks and pre-merge list beside the explanation in your chat.

![PRism's review page on localhost, with changed code, checks and a list of sections](https://raw.githubusercontent.com/prism0101/PRism/main/docs/assets/vscode-review-page.png)

- It needs [Docker](https://docs.docker.com/get-started/get-docker/) or the [`prism-review` command](https://github.com/prism0101/PRism#install-the-command-without-a-clone). The first time, Docker downloads about 4 MB. On Windows it can also use Docker installed inside WSL.
- It runs in a terminal named **PRism · page**. Close that terminal to stop it and delete its reports.
- The extension talks only to that page. The page reads the change from github.com or gitlab.com. For private repositories or AI explanations, [start it yourself with your keys](https://github.com/prism0101/PRism#3-add-private-repositories-or-ai-explanations); the command then uses the page that is already running.
- For a branch or route there is no link to open, so it shows the start page.

## Trace callers from the cursor

1. Check out the pull request, or use an existing checkout, and open a changed file from disk. Diff views, remote workspaces and untrusted folders are not supported. Use an isolated checkout for unfamiliar changes: language servers can run build scripts.
2. Enable the language extension for that repository, for example rust-analyzer for Rust, and wait for it to finish indexing. Place the cursor anywhere in a changed function and run **PRism: Trace Request from Cursor**.
3. **Follow a caller** goes toward the route. The list can be incomplete: in our trials rust-analyzer missed production callers in two of three pull requests and showed only tests. Use **Search for this name** before deciding that nothing else calls it.
4. **Follow a call** moves into an implementation. **Go to definition** and **Inspect type and documentation** help with one symbol. Esc ends the trace. Changing direction from an earlier location replaces that side of the path.
5. **Preview chat prompt** shows a prompt with the locations you visited. It is copied only after you confirm.

The editor shows candidate locations in one workspace folder. It cannot prove runtime order, bridge every macro or match callbacks across queues. The chat verifies the path against source and tests. Restart the trace after edits or a branch change.

## Your code stays with the tool you chose

PRism sends nothing to the internet itself. Claude Code hands a finished explanation to PRism through one private file on your computer, which is deleted once read, and only in a terminal that PRism opened. The AI tool you pick reads the code under its own data policy, so use one your team allows. The extension is eight readable files, [extension.js](extension.js), [reader.js](reader.js), [map.js](map.js), [cards.js](cards.js), [graph.js](graph.js), [graphview.js](graphview.js), [remarks.js](remarks.js) and [answers.js](answers.js), plus [the instructions](../plugins/prism/skills/understand-pr/SKILL.md).

This is an early preview. [Tell us](https://github.com/prism0101/PRism/issues) the first step it gets wrong. [Use PRism without VS Code](../plugins/prism/README.md) · [Build or test this extension](DEVELOPING.md)
