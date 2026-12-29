# Changelog

## Unreleased

### Added

- **PRism: Review a Pull Request** turns a change into a few stops, each with one question and the code that decides it. Repeated edits are folded, a script checks that every edit is in a stop, and your questions are ready to copy at the end. With Claude Code, Copilot or no AI. See [decision 0013](docs/decisions/0013-review-by-idea.md). From extension 0.11.0.
- `understand-pr` points out when a change stops handling a value that other code still writes. On [Gson #3144](https://github.com/google/gson/pull/3144) this led to a map that Gson can no longer read back. Tried on a Java and a C++ pull request, which are now in the test set. From extension 0.10.2.
- The extension's README has a first review step by step, one table of all commands, and pictures of the walk-through, the cards, the map and tracing. From extension 0.10.1.
- With Claude Code in the terminal, there is no need to copy an explanation: PRism offers to open it when it is done. **Show beside the code** now says how many points there are and opens the first one. From extension 0.10.0.
- **PRism: Show Points Beside the Code** puts each point of an explanation under its line, in files and in diffs, also those of the GitHub Pull Requests extension. Only you see them, and PRism cannot post them. From extension 0.9.0.
- **PRism: Draw a Graph of a Change** shows which function calls which around a change: what is new, changed or removed, its callers, what it calls, its addresses, its tests, and the other open repositories that use an address. A second tab shows the modules of the whole repository. It is read from Git without an AI, and says which links are sure and which match by name only. From extension 0.8.0.
- For several repositories, the script shows the functions that use what changed and who uses their result, and lists the tests that call a changed address.
- Cards on 26 concepts, such as a mutex, and on language features of Go, Rust, Python, TypeScript, JavaScript, Java and C++: what it is, what it solves and what to look for. **PRism: Explain What Is on the Screen** lists them, and hovering shows them in files under review. Explanations have a short part **Worth knowing** that says why one matters in this change. From extension 0.7.0.
- A local map of a repository, off until you turn it on with **PRism: Keep a Map of This Repository**. Explanations leave short notes on what the product, modules and functions are for, and later ones reuse them. Hover over a function to see its note, or go up from any line with **PRism: Show Where This Line Belongs**. See [decision 0012](docs/decisions/0012-knowledge-map.md). From extension 0.6.0.
- Several repositories in one VS Code window: PRism asks which one a change is in, and looks for its effects in the others. From extension 0.5.0.
- Explanations begin with a short product summary that says which capability the change touches, and have a small picture of where the change sits. The reading view draws the flow as boxes, grouped by file.
- **PRism: Read a Copied Explanation** shows an answer as a page beside the code: labelled points with buttons to open the code or copy a comment, clickable steps and folded functions. From VS Code extension 0.4.0.
- Points in `understand-pr` answers are labelled Fix, Ask or Note. In chat panels, arguments are in a table.
- `understand-pr` says when a change is already merged, checks its points against the main branch as it is now, and takes the title from the merge when no GitHub or GitLab tool is there. From VS Code extension 0.3.9.
- `understand-pr` runs a small script that lists gaps in a change the same way every time: packages the code or its tests need but no list names, routes missing from a document that lists the others, new functions no test names, and promises added to documents. It reads Git only. From VS Code extension 0.3.8.
- A [test set](evals/README.md) of nine known pull requests, to score explanations instead of judging them by eye.
- Walking through a copied explanation: the list stays open while you click in the code, arrows above the code go to the next and previous step, and copying something else does not lose your place. From VS Code extension 0.3.7.
- Jump from a step to its code in VS Code: click a `file:line` in PRism's terminal, or run **PRism: Walk Through a Copied Explanation** for an answer from any chat. Lines open as they are in the pull request, without checking it out. From extension 0.3.6.
- `understand-pr` explains every changed function and each of its arguments again. The limit of four functions and 900 words is gone; `--brief` is there for a quick review. In VS Code from 0.3.5.
- `understand-pr` answers start with **Before you approve**: the points most likely to change a reviewer's decision, broken promises included. The flow and function details follow for those who read on. In VS Code from 0.3.4.
- VS Code extension 0.3.3 has a new Marketplace page with a recorded run. `understand-pr` always reads changed documents, keeps lines short enough for a terminal, and uses plain Git commands, so Claude Code asks for permission less often.
- VS Code extension 0.3.2: "Copilot chat" replaces the unclear name "Chat in VS Code", and the Claude Code panel comes first for people who have it. Maintainers can publish new versions from GitHub Actions, with no stored token.
- `understand-pr` answers now have a **Promises** part: each limit or guarantee the change states, whether the code keeps it, and what happens the second time. It also asks what one user or request can leave behind in anything shared.
- VS Code extension 0.3.1: the AI tool is asked for once, the current branch is filled in, and explanations can start in the Claude Code panel. **PRism: Open Review Page on This Computer** opens the same change on a local page to compare. Copying the prompt now gives any chat the full instructions.
- `understand-pr` tests documented limits and guarantees against the code, keeps answers shorter and terminal-friendly, and ends with questions to ask next.
- Install the command with `go install`, or download Linux and macOS builds and the VS Code extension, with checksums, from the `Downloadable builds` workflow.
- `prism-review serve` and a container image open the review workspace on your own computer, with no account. Private changes work with your own token, and two local files work without a code host. See [decision 0011](docs/decisions/0011-local-workspace.md).
- `install.sh` for macOS, Linux and other Unix systems, with a `prism-pr` command that starts a review in the AI tool you have.
- The VS Code extension is [on the Marketplace](https://marketplace.visualstudio.com/items?itemName=prism0101.prism-pr). It includes the skill and explains a pull request from the Command Palette or GitHub's pull request list.
- Copy a focused review prompt into any text chat and trace a PR, MR, local change or pasted diff without installing a binary.

- `understand-pr`, a shared skill for any AI coding tool that explains a pull request in chat by following a request from its entry point to the changed code. An optional script checks citations against local Git commits. See [the plugin](plugins/prism/README.md).
- Local CLI reviews of PR metadata and unified diffs, with Markdown and versioned JSON output.
- Rules for likely secrets, disabled TLS verification and destructive SQL, plus warnings for gaps in verification.
- Optional recorded responses and opt-in Claude explanations with citation checks.
- Reviews of a GitHub pull request by URL, including its checks.
- A human-readable report with a before-and-after code walkthrough and a pre-merge checklist. With a model, it also explains each step, trade-offs, concepts and production risks. `--learn` adds learning notes.
- `--same-risks-as` rewords an earlier review's risks and findings without changing which are reported.
- Gemini models as a second provider for explanations, with `--model gemini-...` and `GEMINI_API_KEY`.
- Reviews of a gitlab.com merge request by URL, including its pipeline, on the command line and the website.
- Both pages fit phones, tablets and short laptop screens. Reports on small screens have section links that stay in view.
- The landing page has a 3D glass prism that follows the pointer, code that flows through it as light, and sections that move with scrolling. It stays still for people who reduce motion.
- The landing page has a theme button, a light version of every section, and a header that stays in view.
- Four accent colors, a theme button in the header, and a sidebar with recent reviews, reviews left today and an icons-only mode.
- Themes for the website: System, Light, Dark, Dark dimmed and two high contrast ones, in the profile menu and Settings.
- The page for a running review shows which stage it is in and how long it has taken.
- A real, unedited AI review on the website's landing page, at all three reader levels.
- Hosted reports have a contents list, check results and a reader level switch, and colour only the lines that changed. The Reviews page lists your own reviews.
- Hosted reviews of public GitHub pull requests on the website, with daily limits.
- Website sign-in with GitLab, Bitbucket and Azure DevOps, Jira tickets and Slack messages.
- Contributor and security guidance, community templates and dependency update configuration.

### Removed

- `--level` and the beginner, intermediate and expert explanations. PRism explains every change once, in full. Remove the flag from scripts that use it, because the command now rejects it. See [decision 0006](docs/decisions/0006-experience-levels.md).

### Fixed

- In C++ and C#, where the opening brace is often on its own line, the script left changed functions out of its list and showed only their first line. From extension 0.10.2.
- On macOS and Windows, where `sh` is Bash, `read-change.sh` left out the changed code and the list of changed functions. Extension 0.5.0 to 0.7.0 had this fault. Tests now run in both shells.
- Each change is tested on Windows and with the old Bash and awk of macOS. Files have the same line endings everywhere, so the scripts also run in WSL from a clone made on Windows.
- In the Claude Code panel and Copilot chat, arguments are in tables every time, and the reading view colors new and changed steps however they are numbered. From VS Code extension 0.4.1.
- `understand-pr` checks what it says about the old behavior against the old code. An answer had claimed that a request was answered the same way before a new route existed.
- **PRism: Open Review Page on This Computer** offers Docker installed inside WSL when Windows itself has none. In VS Code from 0.3.5.
- `understand-pr` explains each argument on its own line, and in Claude Code no longer asks before reading a pull request's title and description with `gh` or `glab`.
- **PRism: Trace Request from Cursor** works with the cursor anywhere inside a function. Before, it failed unless the cursor was on a function's name. In VS Code from 0.3.5.

### Changed

- Explanations are faster and use fewer tokens. A script hands over just the changed functions, with line numbers and callers, instead of whole files, and citations are checked once for both versions. One run each: 108 seconds instead of 200 on a large change, 40 instead of 52 on a small one, at 40 to 45 percent less cost.
- When more than twelve functions changed, `understand-pr` explains the six that matter most in full and gives each of the others one line. Ask for a function by name, or for all, to get the rest.
- JSON schema 0.6. Saved model responses that contain `level` or `terms` still work; both are ignored.
- JSON schema 0.4: walkthrough steps replace per-file explanations, learning notes from a model are objects, checks can be `skipped` or `neutral`, and trade-offs, risks and the checklist are included. Saved model responses need the new format.
