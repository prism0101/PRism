# How to review a pull request with PRism

PRism helps you understand a change, learn relevant engineering concepts, identify plausible defects and production risks, and decide what to verify before merging. It is a **second opinion**, not an automatic approval or a replacement for code owners and CI.

This guide covers the local Go CLI. It reads a github.com pull request URL, a gitlab.com merge request URL, or a directory containing `pr.json` and `change.diff`; it does not install a GitHub App, post comments, run the PR's tests, or merge it. You control all of those steps. This guide works for human- and AI-authored PRs in any language that can be represented as a Git diff.

[Setup](#setup) → [Prepare](#prepare) → [Run](#run) → [Interpret](#interpret) → [Respond](#respond)

## Setup

For an installed command, see [Unix installation](../README.md#install-on-unix). Run `prism-review` instead of `./prism-review` in the URL examples. For editor navigation, [install the VS Code extension](../vscode/README.md). The steps below cover a checkout with local examples.

Already ran the [quick start](../README.md#quick-start)? Stay in the PRism directory and skip to [Prepare](#prepare) if Python 3 is installed.

| Platform | Terminal and prerequisites |
| --- | --- |
| Linux | Bash, Git, Go 1.25+ and Python 3. Install missing tools with your distribution's package manager or the official installers. |
| macOS | Open Terminal and run `bash`. Install Git via `xcode-select --install` if needed. Check the Go and Python versions below. |
| Windows | Open a Linux distribution in [WSL](https://learn.microsoft.com/windows/wsl/install). Install and run the Linux tools inside WSL. The blocks below use Bash syntax. |

[Git](https://git-scm.com/downloads) · [Go](https://go.dev/doc/install) · [Python](https://www.python.org/downloads/)

```bash
git --version
go version
python3 --version
```

Check for Go 1.25 or later. Python 3 is used only to prepare a real PR. The first build may download dependencies. Build PRism once from its own trusted repository.

```bash
git clone https://github.com/sredeepak/PRism.git
cd PRism
go build -o prism-review ./cmd/prism-review
./prism-review --help
./prism-review --learn examples/payment-client
```

The example needs no credentials. Look for the TLS change in `app/payments.py`. Compare it with [the diff](../examples/payment-client/change.diff) and inspect the integration check SHA in [the metadata](../examples/payment-client/pr.json).

## Prepare

**Is the PR on github.com?** Pass its URL and skip to [Interpret](#interpret). PRism reads the description, diff and check results for you. See the [README](../README.md#review-a-github-pull-request) for private repositories and tokens.

```bash
./prism-review --learn https://github.com/OWNER/REPO/pull/NUMBER > review.md
```

Prepare the files by hand, as below, for other hosts or when GitHub says the diff is too large.

Have a local clone of the PR's **base repository** with `origin` pointing to that repository (use your authorized Git credentials for private repositories). In GitHub, open the PR and note its number, target branch, title, description, changed files and check results. Do not run code from an untrusted PR. You can fetch its commits and inspect the diff without checking out or building its code.

Keep the same Bash session open in the PRism directory. The commands below create a private temporary directory outside the target checkout. Change the example path, PR number and target branch to match the actual PR:

```bash
PRISM="$PWD/prism-review"
TARGET_REPO="/path/to/your/local/repository"
PR_NUMBER=123
BASE_BRANCH=main
REVIEW_DIR="$(mktemp -d)"
prepare_prism_input() (
umask 077
test -n "$REVIEW_DIR" && test -d "$REVIEW_DIR" || exit 1

# Fetch the target branch and exact PR head separately.
git -C "$TARGET_REPO" fetch --no-tags origin "$BASE_BRANCH" || exit 1
TARGET_SHA="$(git -C "$TARGET_REPO" rev-parse FETCH_HEAD)" || exit 1
git -C "$TARGET_REPO" fetch --no-tags origin "refs/pull/$PR_NUMBER/head" || exit 1
HEAD_SHA="$(git -C "$TARGET_REPO" rev-parse FETCH_HEAD)" || exit 1
BASE_SHA="$(git -C "$TARGET_REPO" merge-base "$TARGET_SHA" "$HEAD_SHA")" || exit 1

# Generate the PR-style diff from the common ancestor to the fetched head.
git -C "$TARGET_REPO" diff --no-ext-diff --no-textconv --no-color \
  --src-prefix=a/ --dst-prefix=b/ --find-renames \
  "$BASE_SHA" "$HEAD_SHA" > "$REVIEW_DIR/change.diff" || exit 1

# Generate valid metadata using the exact same revisions and changed paths.
python3 - "$TARGET_REPO" "$REVIEW_DIR" "$PR_NUMBER" "$BASE_SHA" "$HEAD_SHA" <<'PY' || exit 1
import json
import pathlib
import subprocess
import sys

repo, directory, number, base, head = sys.argv[1:]
paths = subprocess.check_output([
    "git", "-C", repo, "diff", "--no-ext-diff", "--no-textconv",
    "--name-only", "-z", "--find-renames", base, head
]).split(b"\0")
metadata = {
    "title": f"PR #{number}",
    "body": "",
    "base_sha": base,
    "head_sha": head,
    "changed_files": [p.decode("utf-8", errors="replace") for p in paths if p],
    "checks": []
}
pathlib.Path(directory, "pr.json").write_text(
    json.dumps(metadata, indent=2) + "\n", encoding="utf-8"
)
PY

printf '%s\n' "$HEAD_SHA"
)
HEAD_SHA="$(prepare_prism_input)" && printf 'Review input: %s\nReviewed head: %s\n' "$REVIEW_DIR" "$HEAD_SHA" || exit 1
```

**Stop if the command fails or prints no head SHA.** Compare the full SHA against GitHub before continuing. The `base_sha` here is the common ancestor used to generate the actual diff, not the current target branch tip. The fetch above works for open GitHub PR heads, including typical fork PRs; if the ref is unavailable, obtain the authorized head commit using your host's supported mechanism. For a non-GitHub host or an ordinary branch, use its actual base/head commits and the same fixture format.

Open `$REVIEW_DIR/pr.json` in a text editor:

- Replace the placeholder title with the actual PR title and copy the author's description into `body` (use proper JSON escaping).
- Compare the generated `changed_files` list with the host's changed-file list; include the host's complete list if it differs and investigate why. A list generated from the same local diff cannot independently prove the host diff is complete. Binary files are not reviewed.
- Add only observed CI/test results. For example, a check entry has the fields `name`, `status`, and `sha`: `{"name":"unit-tests","status":"passed","sha":"ACTUAL_FULL_CHECK_COMMIT_SHA"}`. Replace the placeholder with the real commit tested. Supported statuses: `passed`, `failed`, `skipped`, `neutral`, `unavailable`, `not_run`. Set `sha` to JSON `null` if unknown. Use an empty `checks` array if there is no evidence. Do not treat a successful check on another commit (including a merge-test commit) as successful on the reviewed head.

Each input file has a 5,000,000-byte limit. For larger PRs, review separately scoped diffs, clearly disclose partial coverage, and never treat one section as approval for the complete change.

## Run

Rules-only (offline once installed):

```bash
"$PRISM" --learn --expect-head "$HEAD_SHA" "$REVIEW_DIR" > "$REVIEW_DIR/review.md"
```

Open `review.md` in a text editor. For structured integrations or your own analysis:

```bash
"$PRISM" --format json --expect-head "$HEAD_SHA" "$REVIEW_DIR" > "$REVIEW_DIR/review.json"
```

`--expect-head` rejects a fixture whose metadata head does not match the expected full SHA. For a local directory, it does not check GitHub or verify the diff's provenance. Exit code 0 means a report was produced, **not** that the PR is safe; exit code 2 means invalid input or another command error. Inspect the report, not just the process exit code.

### Optional AI explanations

For richer semantic explanations, PRism supports the Claude API and the Gemini API as live model providers. The model call is opt-in and billable. Use an approved model and authorized credentials (see the [README](../README.md#optional-model-setup)), and replace `MODEL_NAME` with a supported Claude or Gemini model ID.

```bash
"$PRISM" --learn --model MODEL_NAME --expect-head "$HEAD_SHA" "$REVIEW_DIR" > "$REVIEW_DIR/review-with-model.md"
```

This sends the PR title, description and diff to the provider after best-effort redaction. Do not use live mode for confidential code unless external processing is explicitly authorized, and never assume redaction makes disclosure safe. If a model call fails, check the report limitations; PRism falls back to the rules-based review. Codex and Claude Code can both assist development/review of PRism, but that does not mean PRism currently supports the OpenAI API as a live provider.

## Interpret

| Report section | What you should do |
| --- | --- |
| Advisory recommendation | Use it to prioritize review, not as an approval or policy gate. |
| What changed and code walkthrough | Compare stated intent with actual behavior. Trace the changed paths and symbols in the source. Model explanations are inference, not proof. |
| Findings | For each finding, check the quoted line and SHA in the PR, reproduce the failure scenario if appropriate, assess impact, and decide whether the suggested next step is justified. |
| Terms used in this review | Shown when the explanations include them, usually at the beginner level. The meanings come from the model, so check any you rely on. |
| What could go wrong in production | These are scenarios to check, not confirmed defects, and they do not change the recommendation. Investigate affected callers, contracts, dependencies, rollout/rollback, data compatibility and failure modes as applicable. PRism does not inspect those systems itself. |
| Before merging and verification | Work through the checklist. Check CI on the reviewed head, missing tests, and gaps. Do not substitute the report for security scans or appropriate testing. |
| What you can learn | Shown with `--learn`. Understand why a pattern matters, trade-offs and alternatives. Keep optional learning separate from required changes. |
| Limitations | Inspect omitted files, binary content, incomplete diff or model failure. Review any unexamined code manually. |

The CLI's fixed recommendation policy can produce:
- **Changes recommended:** a check failed on this head, or a high-confidence serious deterministic rule finding was reported. Verify and resolve it.
- **Needs investigation:** a medium-or-higher finding needs confirmation, part of the change is unreviewed, or verification gaps remain. Gather evidence.
- **No blocking concerns found in the reviewed scope:** no blocking concerns were found by the available checks. Review manually and follow repository approval policies; this is not proof of safety.

Rules are narrow text-pattern checks; findings can be false positives and real problems can be missed. A valid code citation is evidence of the quoted line, not proof of a defect. The CLI does not retrieve historic PRs, inspect callers or runtime behavior, or calculate production blast radius.

## Respond

In the PR's Files changed view, inspect the evidence at the reviewed head. Use inline comments only for confirmed actionable findings. A good comment contains the location, scenario, impact and proposed validation or fix. Mark uncertain issues as questions, suggestions as nonblocking, and educational notes as optional.

Example comment format (replace placeholders with actual observations):

```text
Finding: [PRism finding ID] — [severity] / [confidence]
Evidence: [file:line] at [reviewed SHA]
Scenario: [what can go wrong and under what conditions]
Impact: [affected behavior]
Next step: [test, fix or evidence needed]
```

Before posting, remove sensitive data and unverified claims. Do not copy secrets from input files; reports are untrusted and redaction is best effort. Publish only authorized material. The CLI never posts on your behalf. Use GitHub's normal review workflow to comment, request changes or approve after your own engineering judgment.

When the author pushes again, fetch the new head, regenerate the fixture and rerun PRism. Check the exact reviewed SHA against the latest PR head before reporting or merging. Keep necessary human/code-owner approvals and CI requirements in place.

## Optional assistant review

In a trusted clone of PRism, use `$prism-review` in Codex or `/prism-review` in Claude Code; these project skills describe the review method, not automatic GitHub integration. An agent with authorized repository access can prepare the fixture, run the CLI and independently inspect evidence.

Suggested prompt:

> Read AGENTS.md, the PR review skill and this reviewer guide. Review PR NUMBER in OWNER/REPO at its current head SHA. Prepare a local fixture without executing the PR's code. Run PRism in offline mode, verify each significant finding against the diff and relevant permitted context, explain the key change and learning points, distinguish observed evidence from risks, and report CI gaps. Do not post, approve, merge, or send code to a model provider without my authorization.

## CLI reference

Run `./prism-review --help` for the flags supported by your build. Supply exactly one input: a github.com pull request URL, a gitlab.com merge request URL or a directory.

| Flag | Behavior |
| --- | --- |
| `--learn` | Add learning notes to Markdown. Before-and-after code always shows. JSON includes both by default. |
| `--level LEVEL` | Who a live model explains to: `beginner`, `intermediate` (default) or `expert`. `beginner` also turns on `--learn`. It changes how things are explained; PRism asks for the same risks and findings at every level. A saved response keeps the level it was written for. |
| `--same-risks-as FILE` | Keep the risks and findings of an earlier `--format json` review of the same commit, and only reword them for this `--level`. Needs a model. `-` reads standard input. |
| `--format markdown` or `--format json` | Choose human-readable Markdown (default) or versioned JSON. Treat strings as untrusted when displaying them. |
| `--expect-head SHA` | Compare the supplied SHA with the metadata before reviewing. |
| `--model-response FILE` | Replay a local response. Try [the synthetic example](../README.md#example-review). |
| `--model MODEL_NAME` | Send the redacted change to a Claude or Gemini model. Use a supported ID starting with `claude-` or `gemini-`. Choose either live mode or a recorded response. |
| `--effort LEVEL` | Live model effort. The CLI accepts `low`, `medium` (default), `high`, `xhigh` or `max`. Check model support before raising effort or cost. |

## Troubleshooting

| Symptom | Next step |
| --- | --- |
| Missing command or old Go version | Check [Setup](#setup), reopen Bash after installation and repeat the version checks. |
| Cannot find the binary or example | Run `pwd` and confirm you are in the PRism root. Rebuild there. After changing terminals, repeat preparation to set the variables. |
| Git cannot fetch the PR | Check the base clone's origin, permissions, PR number and target branch. If history is shallow, fetch enough history for a common ancestor. |
| Missing or malformed input | Confirm both files exist in the printed directory. Run `python3 -m json.tool "$REVIEW_DIR/pr.json" > /dev/null` to check JSON syntax, then compare the fields with the example. |
| Stale input or mismatched SHA | Fetch again and regenerate both files. Editing only the SHA can attach the wrong evidence to a review. |
| No model explanation | Check whether you selected a model or response file. Read the limitations and stderr for errors. Keep credentials out of logs and issue reports. |

## FAQ

**Can I paste a URL or run this automatically on GitHub?** You can pass a github.com PR URL. PRism only reads from GitHub and writes a report to standard output. It does not run by itself on new PRs or post results.

**Do I need an API key?** Local rules and recorded responses work without one. Live model requests use your provider credentials and can incur charges.

**What should I keep?** Save only authorized evidence. The temporary directory contains raw code and metadata. Inspect the printed path and delete that directory when your review and retention requirements allow.

**Where can I get help?** [Open an issue](https://github.com/sredeepak/PRism/issues/new/choose) with a sanitized reproduction. Report sensitive problems through the [security policy](../SECURITY.md).
