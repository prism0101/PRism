# PRism for JetBrains IDEs

Type a pull request number in IntelliJ IDEA, PyCharm, GoLand, WebStorm or another JetBrains IDE. Your own AI tool explains the change, and you read the answer beside the code.

**Not on the JetBrains Marketplace yet.** Until then, [install it from a file](#install-it-from-a-file).

![An explanation in IntelliJ IDEA: labelled points with buttons on the right, and the cited line of the pull request open on the left](https://raw.githubusercontent.com/prism0101/PRism/main/docs/assets/jetbrains-reading-view.png)

*A made-up change with a hand-written explanation.*

## Your first review

1. **Open a clone** of any repository in your IDE.
2. Choose **Tools | PRism | Explain a Pull Request**.
3. **Type a PR number,** link or branch, **pick your AI tool** and press Enter. PRism remembers the tool.
4. **Open the page.** With Claude Code, PRism offers it when the explanation is done. With any other tool, copy the answer and choose **Tools | PRism | Read an Explanation**.
5. **Open the lines it cites,** copy a point as a comment if you want to raise it, and decide. PRism never approves or posts anything.

You need Git, a JetBrains IDE from 2026.1 on, and one of these:

| Tool | What happens |
| --- | --- |
| Claude Code | Starts in the IDE's terminal with PRism's instructions loaded, and hands the answer back |
| Codex, Gemini CLI, Copilot CLI, OpenCode | Starts in the IDE's terminal. You copy the answer |
| Another chat | Copies the full instructions for you to paste |

A line opens as it is in the pull request, even if you have not checked it out. If PRism cannot tell which commit that is, it opens your own copy and says so.

## What the VS Code extension has and this does not

This first version covers explaining a change and reading the answer. These are only in [the VS Code extension](../vscode/README.md) for now:

- Points under their lines in the editor and in diffs. Here they are on the page beside the code
- The graph of a change
- The walk through the cited lines, and clickable lines in the terminal
- Cards on concepts and language features. The page does show them under **Worth knowing**
- The map of a repository, tracing callers, and the review page on your computer
- Choosing between several repositories in one window. PRism uses the one of the project, or else the one of the open file
- Starting from the IDE's own list of pull requests

## Your code stays with the tool you chose

The plugin sends nothing to the internet and collects nothing. Claude Code hands a finished explanation over through one private file on your computer, which is deleted once read. The AI tool you pick reads the code under its own data policy, so use one your team allows. The page may load nothing from the network.

Explanations are written by an AI and can be wrong. Open the lines they cite.

## Install it from a file

1. Sign in to GitHub, open a successful run of the [JetBrains plugin workflow](https://github.com/prism0101/PRism/actions/workflows/jetbrains.yml?query=is%3Asuccess) and download **prism-jetbrains**. Unzip it once: inside is `prism-jetbrains-` with a version, also a ZIP. Leave that one zipped.
2. In the IDE, open **Settings | Plugins**, then the gear, then **Install Plugin from Disk...** and pick that file.

## Build and test it

You need a JDK 21. The first build downloads about 1.5 GB: the IDE it is built against.

```bash
cd jetbrains
./gradlew test buildPlugin   # the plugin is in build/distributions
./gradlew runIde             # an IDE with the plugin, apart from your own
./gradlew verifyPlugin       # JetBrains' check, against the oldest and the newest IDE
```

The reading view and the instructions are not copies: the build takes `reader.js` and `cards.js` from [vscode](../vscode) and the skill from [plugins/prism](../plugins/prism). Change them there.

It starts a terminal tab through an interface that JetBrains calls experimental, so check a new IDE release with `verifyPlugin` before raising `newest` in [build.gradle.kts](build.gradle.kts).

Tried by hand on Linux only, with a stand-in for Claude Code. Windows, macOS and remote development have not been tried.
