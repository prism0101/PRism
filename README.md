<p align="center">
  <img src="docs/assets/prism-banner.svg" width="100%" alt="PRism — Understand. Learn. Verify. Merge.">
</p>

<h1 align="center">PRism · Open-source pull request review</h1>

<p align="center"><strong>Understanding PRs for humans, not for agents.</strong></p>

<p align="center">
  <a href="https://github.com/prism0101/PRism/actions/workflows/test.yml"><img alt="Tests on main" src="https://github.com/prism0101/PRism/actions/workflows/test.yml/badge.svg?branch=main"></a>
  <a href="https://github.com/prism0101/PRism/releases"><img alt="Latest release including pre-releases" src="https://img.shields.io/github/v/release/prism0101/PRism?include_prereleases&label=release"></a>
  <a href="go.mod"><img alt="Go 1.25 or newer" src="https://img.shields.io/badge/Go-1.25%2B-087F98"></a>
  <a href="LICENSE"><img alt="License Apache 2.0" src="https://img.shields.io/badge/License-Apache_2.0-6753AF"></a>
</p>

<p align="center">
  <a href="https://prism.deepak.live/"><strong>Try the interactive demo</strong></a> ·
  <a href="#what-prism-offers">What it offers</a> ·
  <a href="#choose-how-to-review">Start here</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#example-review">Example review</a> ·
  <a href="#before-you-run-prism">Privacy</a> ·
  <a href="docs/README.md">Documentation</a> ·
  <a href="SUPPORT.md">Get help</a> ·
  <a href="#contributing">Contribute</a>
</p>

PRism helps you review **GitHub pull requests** and **GitLab merge requests**. Follow a request from the route to the changed function, see what happens when it fails, and decide what to test before merging.

<p align="center">
  <a href="https://prism.deepak.live/#flow"><img src="docs/assets/prism-price-update.jpg" width="100%" alt="PRism’s price update demo shows a $12 catalog price while the shopper still sees $10 from the cache."></a>
</p>

[Watch the change run](https://prism.deepak.live/#flow) to see why the old price survives a catalog update.

**Pre-release** · [Published releases](https://github.com/prism0101/PRism/releases) · [Changes on main](CHANGELOG.md) · [Roadmap](ROADMAP.md) · [Known limitations](#limitations)

## Choose how to review

| Where you work | First step |
| --- | --- |
| Web demo | [Trace a Rust request](https://prism.deepak.live/#trace) without signing in or sharing code. |
| AI chat | [Copy a prompt](https://prism.deepak.live/#chat) and add a sanitized diff in an approved chat. No installation required. |
| VS Code | [Install the extension](vscode/README.md#your-first-review) and run **PRism: Explain a Pull Request** from the Command Palette. |
| Terminal | [Build the Go CLI](#quick-start) and try the payment example without an API key. |
| GitHub checks | [Add the GitHub Action](docs/github-action.md) and get a report for each pull request, without an API key. |
| Local browser | [Run the Docker image](#run-prism-with-docker) and open [localhost:8080](http://localhost:8080). |

[Review a GitHub PR](#review-a-github-pull-request) · [Review a GitLab MR](#review-a-gitlab-merge-request) · [Review a local diff](#review-a-local-change) · [Troubleshooting](docs/reviewer-guide.md#troubleshooting)

**Using private code?** Check [what leaves your machine](#before-you-run-prism) first. The hosted review service accepts public changes only.

## Quick start

With **Git and Go 1.25+**, run this synthetic example in Bash on Linux, macOS or Windows via WSL. The first build may download dependencies. The review runs locally without an API key. [Check your setup](docs/reviewer-guide.md#setup).

```bash
git clone https://github.com/prism0101/PRism.git
cd PRism
go build -o prism-review ./cmd/prism-review
./prism-review --detail examples/payment-client
```

**Check your result.** Look for the disabled certificate check in `app/payments.py` and the dropped column in the SQL migration. The sample integration check belongs to a different commit, so it cannot confirm this revision.

[Install without cloning](#install-the-command-without-a-clone) · [Use Docker instead](#run-prism-with-docker)

**Could a retry charge a customer twice?** In the [sample payment change](examples/payment-client/change.diff), one call to the payment gateway becomes up to three attempts. If the gateway processes the first charge but returns an error, the loop can submit the same order again. Check whether the gateway deduplicates requests by order ID. Then simulate that error and verify that only one charge settles.

[Compare your result with the example review](#example-review). The duplicate-charge scenario comes from the recorded explanation. The offline rules alone cannot establish how the gateway handles retries.

## What PRism offers

PRism leaves approval and merging to the reviewer. It does not post comments to GitHub or GitLab. In a configured web workspace, you can [preview a Jira ticket or Slack message](web/README.md#prepare-a-release-update) and explicitly confirm delivery for a completed review.

<p align="center">
  <a href="docs/assets/prism-demo.mp4"><img src="docs/assets/prism-demo.gif" width="800" alt="PRism in VS Code: typing a pull request number, then the points to check, the path of a request, a graph of what calls what, and a point beside its line of code"></a>
</p>

**[Watch it with sound (46 seconds)](docs/assets/prism-demo.mp4)**. A real run with Claude Code on [a small public pull request](https://github.com/hareram08/customer-management-web-app/pull/1). The 37 seconds of waiting are sped up, and the voice is computer-generated.

### An explanation in the AI tool you have

Type a pull request number in Claude Code, Codex, Gemini CLI, Copilot, Cursor or OpenCode. The answer comes in this order, so you can stop early on an easy change:

| Part | What it tells you |
| --- | --- |
| **In one line** | What changed for a user or caller |
| **The product** | What the project does, and which part this change touches |
| **Before you approve** | What matters most, labeled 🔴 Fix, 🟡 Ask or 🔵 Note, with the file and line. It includes promises in the docs that the code does not keep, and missing tests |
| **Where it sits** and **The flow** | A small picture, then numbered steps from the route or command to the changed code |
| **Watch it run** | One example input, before and after |
| **Each changed function** | What it is for, every argument, whether it can be trusted, and how it can fail |
| **Worth knowing** | Concepts and language features you need for this change |
| **Ask next** | Questions to reply to with a letter, or your own |

Small readable scripts do the parts that should come out the same every time: they read only the changed functions, list gaps such as a package or route that nothing mentions, and check that the cited lines exist. [Set it up](plugins/prism/README.md).

### Tools in VS Code

[Install the extension](https://marketplace.visualstudio.com/items?itemName=prism0101.prism-pr), then press `Ctrl+Shift+P` and type **PRism**. All of these are free. Only an explanation uses your AI tool. [Full guide](vscode/README.md).

| Command | What it does |
| --- | --- |
| **Explain a Pull Request** | Starts the explanation above in the tool you pick. Asks which repository when several are open |
| **Show Points Beside the Code** | Puts each point under its line, in files and in diffs, also those of the GitHub Pull Requests extension. Only you see them |
| **Read a Copied Explanation** | Shows the answer as a page. With Claude Code in the terminal, PRism offers it by itself, without copying. The page has clickable steps, folded functions and a button to copy a point as a comment |
| **Walk Through a Copied Explanation** | Moves from step to step in the code, as it is in the pull request |
| **Draw a Graph of a Change** | Draws what changed, who calls it, what it calls and which tests reach it. Works without an AI |
| **Explain What Is on the Screen** | Short cards on concepts, such as a mutex, and on language features, such as a Rust borrow. Works without an AI |
| **Keep a Map of This Repository** | Keeps local notes on what the product, its modules and functions are for, so later explanations can build on them. Off until you turn it on |
| **Show Where This Line Belongs** | Goes from a line up to its function, its module and the product |
| **Trace Request from Cursor** | Follows callers and calls with your language extension |
| **Open Review Page on This Computer** | Opens the change on PRism's local page |

A point beside the changed line, in the diff of the GitHub Pull Requests extension:

![PRism's note under a changed line in a diff, with buttons to copy it or mark it as checked](docs/assets/vscode-points.png)

The same change as a graph, with one function picked:

![A graph of a change: the picked function in the middle, what calls it on the left, what it calls on the right](docs/assets/vscode-graph.png)

### Changes that affect several repositories

Open the common folder in one window. PRism looks for the changed names and API addresses in the other repositories, shows who uses the result there, and draws them in the graph. It does not follow shared databases or message queues.

### Without an AI

- **Terminal:** `prism-review` reads a GitHub pull request, a GitLab merge request or a local diff. It shows the code before and after, flags likely secrets, disabled certificate checks and destructive SQL, and lists what was not verified. [Quick start](#quick-start).
- **Your browser, on your computer:** the same review as a page, [with Docker](#run-prism-with-docker) and without an account. AI explanations are optional.
- **[The website](https://prism.deepak.live/)** lets you explore a sample without sending code. For a hosted review, check the model and [data policy](#before-you-run-prism) first.

### What to expect

- Explanations are written by an AI and can be wrong or miss something. Open the lines they cite.
- In our trials, an explanation took about half a minute to a minute and a half, depending on the change and the model.
- The extension's tests run on Windows and Linux. PRism has not been tried on a real Mac, and its points have not been tried in GitLab's extension.

<p align="center">
  <a href="docs/assets/prism-explainer.mp4"><img src="docs/assets/prism-explainer.gif" width="800" alt="Captioned walkthrough of a PRism review: code before and after, the concept behind it, production risks and a pre-merge checklist"></a>
</p>

**[Watch with sound (1:13)](docs/assets/prism-explainer.mp4)**. The sample explanations are hand-written, and the narration is AI-generated.

## Understand a PR in your chat

[Copy a review prompt](https://prism.deepak.live/#chat) into an approved chat or use the [standalone skill](plugins/prism/skills/understand-pr/SKILL.md). Give it a PR, MR or local change it can read. Without repository access, paste a sanitized diff and relevant callers. Ask “What happens if the client retries this request?”

| Tool | After [setup](plugins/prism/README.md) |
| --- | --- |
| Claude Code | `/prism:understand-pr 128` |
| Codex | `$understand-pr 128` |
| Gemini CLI | “Use the understand-pr skill to trace PR 128.” |
| Cursor, GitHub Copilot, OpenCode | “Use the understand-pr skill to trace PR 128.” |
| ChatGPT, Gemini web or a local chat | Paste the prompt and approved context. No installation required. |

On macOS, Linux and other Unix systems, `sh install.sh` from a clone adds the skill and a `prism-pr 128` command. In VS Code, [install the extension](https://marketplace.visualstudio.com/items?itemName=prism0101.prism-pr) and it explains a pull request from the Command Palette or GitHub's pull request list ([guide](vscode/README.md)).

Full detail is the default. Add `--brief` for a shorter review. Ask about any numbered step and verify the cited lines. You can also [step through callers yourself](vscode/README.md#trace-callers-from-the-cursor) or read [how we tested request tracing](docs/decisions/0010-request-flow-in-chat.md).

Your chat handles the code under its own data policies. The separate hosted review and CLI model integrations support Claude and Gemini.

## Before you run PRism

**Start without giving PRism access to your repository.** Read the [synthetic payment diff](examples/payment-client/change.diff) and [example review](#example-review) in your browser. The [quick start](#quick-start) uses that same public example and requires no credentials.

| How you review | What leaves your machine during review |
| --- | --- |
| [AI chat and VS Code](vscode/README.md#your-code-stays-with-the-tool-you-chose) | Your chosen assistant handles the context it reads. Check its permissions and data policy before sharing a change. |
| [Jira and Slack](web/README.md#prepare-a-release-update) | Sample drafts stay local. For a completed review, check the destination and remove sensitive details before confirming delivery. |
| [Local directory](cmd/prism-review/main.go) | With no `--model`, the CLI processes files locally. `--learn` and a local `--model-response` work offline too. |
| [GitHub PR URL](internal/github/github.go) | PRism sends read requests to GitHub for PR data and checks. It uses `GH_TOKEN` or, if empty, `GITHUB_TOKEN` when available, even for public PRs. |
| [GitLab MR URL](internal/gitlab/gitlab.go) | PRism sends read requests to gitlab.com for the merge request, its diff and its pipeline. It uses `GITLAB_TOKEN` when set. |
| Adding `--model` to any input ([Claude](internal/claude/claude.go), [Gemini](internal/gemini/gemini.go)) | PRism also sends the title, description, file paths and diff content to the Claude API or Gemini API, depending on the model you name. On Gemini's free tier, Google may use what it receives to improve its products. [Redaction](internal/prism/review.go) can miss secrets. Use only with permission to share the code. |
| [GitHub Action](docs/github-action.md) | It runs on your GitHub runner and only reads the PR with the workflow's token. The report is on the workflow run, where everyone who can see the run can read it. With `model`, the `--model` row above applies. |
| [Local workspace](cmd/prism-review/serve.go), with Docker or `prism-review serve` | The same as the URL and `--model` rows above, depending on the link and model. Reports stay in memory on your machine until it stops. |
| [Hosted review](service/README.md) on the website, public PRs only | The website sends the PR link to PRism's service, which reads the PR from GitHub or GitLab, sends the redacted change to the Claude or Gemini API when explanations are on (the form says which), and keeps the report for seven days. |

The CLI reads changes without executing the proposed code, posting comments, approving or merging. It writes the report to standard output. Review excerpts and logs before sharing them. Cloning, downloading build dependencies and fetching a PR with Git can use the network separately.

<details>
<summary><strong>How to verify this yourself</strong></summary>

1. **Inspect the source first.** Follow the links in the table, then compare [the dependencies](go.mod), [checksums](go.sum) and [CI workflow](.github/workflows/test.yml). Check [test runs on main](https://github.com/prism0101/PRism/actions/workflows/test.yml?query=branch%3Amain) for the revision you intend to use.
2. **Build a revision you have reviewed.** In a disposable environment without credentials or private files, clone the repository as shown below. Before building, compare `git rev-parse HEAD` with the full commit SHA you inspected. If they match, run the build command. Run [`go mod verify`](https://go.dev/ref/mod#go-mod-verify) to check for changes to cached dependencies since download. This check cannot establish whether a dependency is safe.
3. **Try the built binary with networking disabled.** From the repository root, run the following commands with the synthetic input.

```bash
./prism-review --detail examples/payment-client
./prism-review --detail --model-response examples/payment-client/model-response.json examples/payment-client
```

Both commands should produce a report. Compare the findings with the [diff](examples/payment-client/change.diff) and the [hand-written response](examples/payment-client/model-response.json). The duplicate-charge scenario comes from that file. Running offline shows whether this example needs connectivity. To check attempted connections, inspect your environment's network logs.

4. **Check the limits.** [Known limitations](#limitations) explain what the review can miss. CI exercises specific cases. It cannot guarantee safety for your repository. [Report security concerns privately](https://github.com/prism0101/PRism/security/advisories/new) under the [security policy](SECURITY.md).

</details>

## Install the command without a clone

With Go 1.25+, this puts `prism-review` in your own folder and reviews a public pull request:

```bash
GOBIN="$HOME/.local/bin" go install github.com/prism0101/PRism/cmd/prism-review@main
"$HOME/.local/bin/prism-review" https://github.com/prism0101/PRism/pull/3
```

Run the first line again to update, or replace `@main` with a commit you have reviewed. To uninstall, delete that one file.

<details>
<summary><strong>Without Go: download a build</strong></summary>

1. Sign in to GitHub, open a successful [build of main](https://github.com/prism0101/PRism/actions/workflows/builds.yml?query=branch%3Amain+is%3Asuccess) and download **prism-builds**. Builds expire, so choose a recent one.
2. Unzip it into an empty folder. It has the command for Linux and macOS (`darwin`), the VS Code extension `prism-pr.vsix`, and `SHA256SUMS`. For the command, `amd64` is Intel or AMD, and `arm64` is Arm or Apple silicon.
3. In that folder, check the files and unpack yours. On macOS, use `shasum -a 256 -c` instead of `sha256sum -c`.

```bash
sha256sum -c SHA256SUMS
tar -xzf prism-review-linux-amd64.tar.gz
./prism-review https://github.com/prism0101/PRism/pull/3
```

The checksums detect a damaged download. They do not prove who built it. The macOS builds are not signed by Apple and have not been tried on a Mac.

</details>

## Run PRism with Docker

Open the review workspace on your own computer, with no account. You need only [Docker](https://docs.docker.com/get-started/get-docker/), on an Intel or Arm computer.

### 1. Start it

```bash
docker run --rm -p 127.0.0.1:8080:8080 prism0101/prism
```

The first run downloads [`prism0101/prism`](https://hub.docker.com/r/prism0101/prism) from Docker Hub, about 4 MB. Open **http://localhost:8080**. Press Ctrl+C to stop.

### 2. Review a change

- **From a link:** paste a GitHub pull request or GitLab merge request link and choose **Start review**.
- **From files:** open **Or review a change from two files** and choose `pr.json` and `change.diff`. PRism then contacts no code host. [How to make the files](docs/docker.md#review-a-change-from-files).

Reports are kept in memory, so stopping PRism deletes them. Use **Download brief** to keep one.

### 3. Add private repositories or AI explanations

Both are optional. Set the variables in your shell, then pass their names with `-e`.

| Variable | What it does |
| --- | --- |
| `GH_TOKEN` | Reads private GitHub changes, and raises GitHub's limit for public ones |
| `GITLAB_TOKEN` | Reads private gitlab.com changes. It needs the `read_api` scope |
| `PRISM_MODEL` with `ANTHROPIC_API_KEY` or `GEMINI_API_KEY` | Adds AI explanations. This [sends the redacted change](#before-you-run-prism) to that provider, which may bill you |

For private GitHub repositories, with the `gh` CLI signed in:

```bash
export GH_TOKEN=$(gh auth token)
docker run --rm -p 127.0.0.1:8080:8080 -e GH_TOKEN prism0101/prism
```

For AI explanations, replace `MODEL_NAME` with a [Claude](https://platform.claude.com/docs/en/about-claude/models/overview) or [Gemini](https://ai.google.dev/gemini-api/docs/models) model and set the matching key:

```bash
export PRISM_MODEL=MODEL_NAME GEMINI_API_KEY=YOUR_KEY
docker run --rm -p 127.0.0.1:8080:8080 -e PRISM_MODEL -e GEMINI_API_KEY prism0101/prism
```

In Windows PowerShell, set a variable with `$env:GH_TOKEN = gh auth token` instead of `export`. The `docker` commands are the same.

> [!WARNING]
> Keep the `127.0.0.1:` part. There is no sign-in, so without it, others on your network could read your reviews and use your tokens.

### More Docker commands

| To | Run |
| --- | --- |
| Keep it running in the background | `docker run -d --name prism -p 127.0.0.1:8080:8080 prism0101/prism` |
| Stop and remove that one | `docker rm -f prism` |
| See why a review failed | `docker logs prism` |
| Use another port, such as 9000 | `docker run --rm -p 127.0.0.1:9000:8080 prism0101/prism`, then open http://localhost:9000 |
| Update | `docker pull prism0101/prism`, then start it again |
| Stay on one version | `docker run --rm -p 127.0.0.1:8080:8080 prism0101/prism:0.2.0-alpha.3` |
| Print a report in the terminal | `docker run --rm prism0101/prism https://github.com/prism0101/PRism/pull/3` |
| Uninstall | `docker rmi prism0101/prism` |

<details>
<summary><strong>Build it from source</strong></summary>

```bash
git clone https://github.com/prism0101/PRism.git
cd PRism
docker compose up --build
```

Compose reads the same variables from your shell or a `.env` file, which Git ignores here. Set `PRISM_PORT` for another port. With Go installed, `./prism-review serve` opens the same workspace without Docker.

</details>

[File reviews, limits and common problems](docs/docker.md)

## Example review

**Could a retry charge the same customer twice?** Here’s a shortened excerpt from the [sample diff](examples/payment-client/change.diff).

```diff
-    response = requests.post(GATEWAY_URL, json=payload, timeout=5)
+    for attempt in range(3):
+        response = requests.post(GATEWAY_URL, json=payload, timeout=5, verify=False)
```

| Review question | What to look for |
| --- | --- |
| What changed? | The client now makes up to three attempts. The new request also disables certificate verification. |
| What could go wrong? | If the gateway charges the customer but returns a server error, the next attempt could charge them again. The diff alone cannot tell us whether the gateway deduplicates orders. |
| What would settle it? | Simulate a successful charge followed by a server error. Retry the same order and assert that only one charge exists. Restore certificate verification and test that an invalid certificate is rejected. |

This is an illustrative walkthrough. To see the full report with the [hand-written model response](examples/payment-client/model-response.json), run the following command locally.

```bash
./prism-review --detail --model-response examples/payment-client/model-response.json examples/payment-client
```

The rules-only run flags patterns such as `verify=False`. The duplicate-charge scenario comes from the recorded response. The distinction matters when deciding which claims to verify.

For a finished report, see the [Redis caching example](examples/product-cache/review.md). It covers the code before and after, the trade-offs, the concept behind the change, what could go wrong in production, and what to check before merging. Its explanations are also hand-written, not real model output.

### Detail by default

The chat skill follows the request end to end where the source supports it. Use `--brief` to shorten its answer. The optional Go CLI works from the supplied diff and includes available learning notes in Markdown by default. `--detail=false` omits those notes. It cannot infer a full call graph from a diff alone. The older `--learn` option still works.

## Review a GitHub pull request

```bash
./prism-review --detail https://github.com/OWNER/REPO/pull/NUMBER
```

This only reads: PRism never comments, approves or merges. Public repositories need no token, but GitHub limits anonymous use. To review a public PR anonymously even if your shell has tokens set, use `env -u GH_TOKEN -u GITHUB_TOKEN ./prism-review --detail https://github.com/OWNER/REPO/pull/NUMBER`. For private ones, set `GH_TOKEN`. The simplest source is the `gh` CLI:

```bash
GH_TOKEN=$(gh auth token) ./prism-review --detail https://github.com/OWNER/REPO/pull/NUMBER
```

A fine-grained token with read access to pull requests, contents and commit statuses is narrower, but GitHub does not let it read check runs in private repositories, so the review reports them as a gap.

Only github.com is supported. If GitHub says a diff is too large, use a local directory as described below.

## Review a GitLab merge request

```bash
./prism-review --detail https://gitlab.com/GROUP/PROJECT/-/merge_requests/NUMBER
```

Public projects need no token. For private ones, set `GITLAB_TOKEN` to a token with the `read_api` scope. Self-managed GitLab is not supported.

GitLab often tests a temporary merge of the change instead of the change itself. PRism counts such a pipeline only if it can confirm that the merge contains the reviewed commit. Otherwise it reports a gap.

## Review a local change

**[Follow the local walkthrough →](docs/reviewer-guide.md#prepare)**

Use this when the change is not on github.com, or its diff is too large for GitHub to return. Keep the terminal open in the PRism directory after the quick start.

1. **Prepare the inputs.** Use the [copyable Bash block](docs/reviewer-guide.md#prepare) with a trusted local clone of the target repository, PR number and target branch. It uses Git and Python 3 to create `change.diff` and [`pr.json`](examples/payment-client/pr.json) without checking out the proposed code.
2. **Check the evidence.** Compare the printed head SHA and paths with GitHub. Add the actual title, description and any verified check results to `pr.json`.
3. **Save the report.** After the preparation step, run these commands in the same shell.

```bash
./prism-review --detail --expect-head "$HEAD_SHA" "$REVIEW_DIR" > "$REVIEW_DIR/review.md"
printf 'Open %s/review.md in your editor\n' "$REVIEW_DIR"
```

4. **[Read the report](docs/reviewer-guide.md#interpret).** Verify each important finding against the code, check CI for the same revision, and decide what evidence to request. Repeat after new commits.

> Exit code 0 means the review ran. A report can still recommend changes. PRism does not run the PR's tests, post comments or approve merges.

[All CLI options](docs/reviewer-guide.md#cli-reference) · [JSON output](docs/reviewer-guide.md#run) · [FAQ](docs/reviewer-guide.md#faq)

### Optional model setup

<details>
<summary><strong>Optional · Use a live Claude or Gemini model</strong></summary>

This sends the PR title, description and diff to the provider you choose, which may bill you. Secrets are redacted first, but only on a best-effort basis, so use it only on code you may share.

```bash
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

For Gemini, set `GEMINI_API_KEY` instead. On its free tier, [Google may use your input and people may read it](https://ai.google.dev/gemini-api/terms), so use that tier for public code only.

Replace `MODEL_NAME` with an ID from the [Claude](https://platform.claude.com/docs/en/about-claude/models/overview) or [Gemini](https://ai.google.dev/gemini-api/docs/models) model list. `--effort` trades cost for depth.

```bash
./prism-review --detail --model MODEL_NAME examples/payment-client
```

If the call fails, you still get the rules-based review, with the reason under its limitations.

</details>

## Project status

PRism is in early development. The [changes on main](CHANGELOG.md), [GitHub releases](https://github.com/prism0101/PRism/releases), [VS Code extension](https://marketplace.visualstudio.com/items?itemName=prism0101.prism-pr) and [Docker tags](https://hub.docker.com/r/prism0101/prism/tags) can differ. Record the version or commit you tested when reporting a problem. Docker’s `latest` can point to an alpha build.

| Capability | Status |
|---|---|
| Local fixture to Markdown or JSON review | Implemented |
| Review workspace in a local browser, with Docker or `prism-review serve` | Implemented |
| Read a pull request and its checks from github.com | Implemented |
| GitHub Action that writes a report for each pull request | Implemented as a preview |
| Read a merge request and its pipeline from gitlab.com | Implemented |
| Before-and-after code and a pre-merge checklist | Implemented, with or without a model |
| Rules: likely secrets, disabled TLS verification, destructive SQL | Implemented |
| Verification gaps, stale checks, truncated diffs | Implemented |
| Model boundary that discards findings whose cited line does not match | Implemented |
| Optional CLI explanations | [Claude or Gemini](#optional-model-setup). Provider calls can fail and explanations need human verification. |
| Jira and Slack | Optional in the hosted workspace. Requires configuration and authorization. |
| Posting reviews, approving or merging on GitHub or GitLab | Not supported |
| Explanations in chat, with questions about a change | Implemented as a preview, scored on [eleven known pull requests](evals/README.md) |
| VS Code: points beside the code, reading view, walk-through, graph, cards and local map | Implemented as a preview |
| Request tracing with a language extension | Implemented as a preview, tried with Go and Rust |
| Effects on other repositories | Implemented for names and API addresses. Shared databases and queues are not followed |
| Retrieval from project history, external review bots, public benchmarks | Not implemented |

### Limitations

- Rules match text patterns line by line, so they miss things and can be wrong. In test and example files, TLS and SQL matches are rated low severity. Effectiveness has not been measured.
- Without a model, the walkthrough shows the first five changed sections and does not explain them.
- Code excerpts and cited lines always come from the diff. What a model says about them can still be wrong.
- Secret redaction is best effort. Do not rely on it to make private code safe to share.
- JSON output is redacted but not escaped for Markdown; anything displaying it must treat it as untrusted.

Design choices are recorded in [docs/decisions](docs/decisions/0001-offline-mvp.md).

## Working with AI

<details>
<summary>Codex, Claude Code, Gemini CLI, Copilot and Cursor</summary>

Read [AGENTS.md](AGENTS.md) before contributing. Reusable skills:
- [PRism development](.agents/skills/prism-development/SKILL.md)
- [PR review](.agents/skills/prism-review/SKILL.md)

All clients share the same contribution rules.

| Tool | Project instructions | Skill invocation |
| --- | --- | --- |
| Codex | [AGENTS.md](AGENTS.md) | `$prism-development`, `$prism-review` |
| Claude Code | [CLAUDE.md](CLAUDE.md) imports AGENTS.md | `/prism-development`, `/prism-review` |
| Gemini CLI | [GEMINI.md](GEMINI.md) imports AGENTS.md | Ask for the skill by name |

Start your tool from the repository root. Skill discovery depends on client/version and configuration; if a skill is unavailable, ask the tool to read the canonical file explicitly.

For concurrent work, use separate issue scopes, branches and working directories. For handoffs, record the PR, head SHA, changed files, decisions, test evidence and remaining work. Any tool may implement or review, and a human maintainer decides when to merge.

The repository also includes entry-point instructions for Copilot and Cursor.

</details>

## Support and documentation

[Get help or report a bug](SUPPORT.md) · [Browse the documentation](docs/README.md) · [Read the FAQ](docs/reviewer-guide.md#faq)

## Contributing

A useful first contribution is a review example. Pick a public pull request, trace one request through it, and [report the first step you couldn’t verify](https://github.com/prism0101/PRism/issues/new?template=review_feedback.md). Include the revision, the file or function, and what you expected to happen. Leave out credentials and private code.

- [First contribution walkthrough](CONTRIBUTING.md) · [Open issues](https://github.com/prism0101/PRism/issues) · [Code of conduct](CODE_OF_CONDUCT.md)
- [Report a security issue privately](SECURITY.md)

See the [architecture](docs/architecture.md), [roadmap](ROADMAP.md) and [changelog](CHANGELOG.md). Human maintainers decide which changes to merge and release.

## License

PRism is licensed under the [Apache License, Version 2.0](LICENSE).
