# How to review a pull request with PRism

PRism helps you understand a change, learn relevant engineering concepts, identify plausible defects and production risks, and decide what to verify before merging. It is a **second opinion**, not an automatic approval or a replacement for code owners and CI.

Today, PRism is a local Go CLI. It reads a directory containing `pr.json` and `change.diff`; it does not install a GitHub App, accept a PR URL directly, post comments, run the PR's tests, or merge it. You control all of those steps. This guide works for human- and AI-authored PRs in any language that can be represented as a Git diff.

## 1. Install and try the example (once)

Prerequisites: Git, Go 1.25+, and a terminal. The real-PR example below also uses Python 3's standard library to write JSON. Commands use a Bash-compatible shell (Linux, macOS, Git Bash or WSL); on Windows use the appropriate executable path.

Clone the trusted PRism repository, not the unreviewed PR's branch:

```bash
git clone https://github.com/sredeepak/PRism.git
cd PRism
mkdir -p "$HOME/.local/bin"
go build -o "$HOME/.local/bin/prism-review" ./cmd/prism-review
PRISM="$HOME/.local/bin/prism-review"
"$PRISM" --help
"$PRISM" --learn examples/payment-client
```

This uses local rules and requires no model API key. To see the example with an explanation and learning notes from a **hand-written** model-response fixture (not a live AI call):

```bash
"$PRISM" --learn --model-response examples/payment-client/model-response.json examples/payment-client
```

## 2. Prepare a real GitHub PR for review

Have a local clone of the PR's **base repository** with `origin` pointing to that repository (use your authorized Git credentials for private repositories). In GitHub, open the PR and note its number, target branch, title, description, changed files and check results. Do not run code from an untrusted PR. You can fetch its commits and inspect the diff without checking out or building its code.

Run the following in Bash. Change the example path, PR number and target branch to match the actual PR:

```bash
set -e
umask 077
PRISM="$HOME/.local/bin/prism-review"
TARGET_REPO="/path/to/your/local/repository"
PR_NUMBER=123
BASE_BRANCH=main
REVIEW_DIR="$(mktemp -d)"

# Fetch the target branch and exact PR head separately.
git -C "$TARGET_REPO" fetch --no-tags origin "$BASE_BRANCH"
TARGET_SHA="$(git -C "$TARGET_REPO" rev-parse FETCH_HEAD)"
git -C "$TARGET_REPO" fetch --no-tags origin "refs/pull/$PR_NUMBER/head"
HEAD_SHA="$(git -C "$TARGET_REPO" rev-parse FETCH_HEAD)"
BASE_SHA="$(git -C "$TARGET_REPO" merge-base "$TARGET_SHA" "$HEAD_SHA")"

# Generate the PR-style diff from the common ancestor to the fetched head.
git -C "$TARGET_REPO" diff --no-ext-diff --no-textconv --no-color \
  --src-prefix=a/ --dst-prefix=b/ --find-renames \
  "$BASE_SHA" "$HEAD_SHA" > "$REVIEW_DIR/change.diff"

# Generate valid metadata using the exact same revisions and changed paths.
python3 - "$TARGET_REPO" "$REVIEW_DIR" "$PR_NUMBER" "$BASE_SHA" "$HEAD_SHA" <<'PY'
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

printf 'Review input: %s\nReviewed head: %s\n' "$REVIEW_DIR" "$HEAD_SHA"
```

The `base_sha` here is the common ancestor used to generate the actual diff, not the current target branch tip. The fetch above works for open GitHub PR heads, including typical fork PRs; if the ref is unavailable, obtain the authorized head commit using your host's supported mechanism. For a non-GitHub host or an ordinary branch, use its actual base/head commits and the same fixture format.

Open `$REVIEW_DIR/pr.json` in a text editor:

- Replace the placeholder title with the actual PR title and copy the author's description into `body` (use proper JSON escaping).
- Compare the generated `changed_files` list with the host's changed-file list; include the host's complete list if it differs and investigate why. A list generated from the same local diff cannot independently prove the host diff is complete. Binary files are not reviewed.
- Add only observed CI/test results. For example, a check entry has the fields `name`, `status`, and `sha`: `{"name":"unit-tests","status":"passed","sha":"ACTUAL_FULL_CHECK_COMMIT_SHA"}`. Replace the placeholder with the real commit tested. Supported statuses: `passed`, `failed`, `unavailable`, `not_run`. Set `sha` to JSON `null` if unknown. Use an empty `checks` array if there is no evidence. Do not treat a successful check on another commit (including a merge-test commit) as successful on the reviewed head.

Each input file has a 5,000,000-byte limit. For larger PRs, review separately scoped diffs, clearly disclose partial coverage, and never treat one section as approval for the complete change.

## 3. Run a review

Rules-only (offline once installed):

```bash
"$PRISM" --learn --expect-head "$HEAD_SHA" "$REVIEW_DIR" > "$REVIEW_DIR/review.md"
```

Open `review.md` in a text editor. For structured integrations or your own analysis:

```bash
"$PRISM" --format json --expect-head "$HEAD_SHA" "$REVIEW_DIR" > "$REVIEW_DIR/review.json"
```

`--expect-head` rejects a fixture whose metadata head does not match the expected full SHA. It does not independently fetch GitHub or verify the diff's provenance. Exit code 0 means a report was produced, **not** that the PR is safe; exit code 2 means invalid input or another command error. Inspect the report, not just the process exit code.

### Optional AI explanations

For richer semantic explanations, PRism currently supports only the Claude API as a live model provider. The model call is opt-in and billable. Use an approved model and authorized credentials (see the [README](../README.md#use-a-live-model)), and replace `MODEL_NAME` with a supported Claude model ID.

```bash
"$PRISM" --learn --model MODEL_NAME --expect-head "$HEAD_SHA" "$REVIEW_DIR" > "$REVIEW_DIR/review-with-model.md"
```

This sends the PR title, description and diff to the provider after best-effort redaction. Do not use live mode for confidential code unless external processing is explicitly authorized, and never assume redaction makes disclosure safe. If a model call fails, check the report limitations; PRism falls back to the rules-based review. Codex and Claude Code can both assist development/review of PRism, but that does not mean PRism currently supports the OpenAI API as a live provider.

## 4. Read the report like an engineer

| Report section | What you should do |
| --- | --- |
| Advisory recommendation | Use it to prioritize review, not as an approval or policy gate. |
| Summary and walkthrough | Compare stated intent with actual behavior. Trace the changed paths and symbols in the source. Model explanations are inference, not proof. |
| Findings | For each finding, check the quoted line and SHA in the PR, reproduce the failure scenario if appropriate, assess impact, and decide whether the suggested next step is justified. |
| Reliability | Investigate affected callers, contracts, dependencies, rollout/rollback, data compatibility and failure modes as applicable. PRism does not inspect those systems itself. |
| Verification | Check CI on the reviewed head, missing tests, and gaps. Do not substitute the report for security scans or appropriate testing. |
| Learning | Understand why a pattern matters, trade-offs and alternatives. Keep optional learning separate from required changes. |
| Limitations | Inspect omitted files, binary content, incomplete diff or model failure. Review any unexamined code manually. |

The CLI's fixed recommendation policy can produce:
- **Changes recommended:** a check failed on this head, or a high-confidence serious deterministic rule finding was reported. Verify and resolve it.
- **Needs investigation:** a medium-or-higher finding needs confirmation, part of the change is unreviewed, or verification gaps remain. Gather evidence.
- **No blocking concerns found in the reviewed scope:** no blocking concerns were found by the available checks. Review manually and follow repository approval policies; this is not proof of safety.

Rules are narrow text-pattern checks; findings can be false positives and real problems can be missed. A valid code citation is evidence of the quoted line, not proof of a defect. The CLI does not retrieve historic PRs, inspect callers or runtime behavior, or calculate production blast radius.

## 5. Turn the report into a useful GitHub review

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

## Optional: use a coding assistant as your reviewer

In a trusted clone of PRism, use `$prism-review` in Codex or `/prism-review` in Claude Code; these project skills describe the review method, not automatic GitHub integration. An agent with authorized repository access can prepare the fixture, run the CLI and independently inspect evidence.

Suggested prompt:

> Read AGENTS.md, the PR review skill and this reviewer guide. Review PR NUMBER in OWNER/REPO at its current head SHA. Prepare a local fixture without executing the PR's code. Run PRism in offline mode, verify each significant finding against the diff and relevant permitted context, explain the key change and learning points, distinguish observed evidence from risks, and report CI gaps. Do not post, approve, merge, or send code to a model provider without my authorization.

## What is not yet available

Automatic review on PR open/update, one-command PR URL ingestion, bot comments, historical context retrieval, and production feedback integrations are planned. Until those exist, the local workflow above is the supported way to use PRism.
