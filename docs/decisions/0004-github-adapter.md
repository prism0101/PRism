# 0004: Read pull requests from GitHub

Status: proposed

## Decision

`prism-review https://github.com/OWNER/REPO/pull/N` reads the title, description, diff, changed-file list, check runs and commit statuses, then runs the same review as a local fixture.

- **Read-only.** It sends only GET requests. It never comments, approves or merges.
- **Standard library only**, in `internal/github`, behind `prism.Source`. A handful of read requests do not justify a GitHub SDK.
- **The token goes only to `api.github.com`.** Other hosts are rejected and redirects to another host are not followed. `GH_TOKEN` or `GITHUB_TOKEN` is optional for public repositories.
- **One revision or nothing.** The PR is read again after the diff. If the head or base moved, the command fails instead of mixing two versions.
- **Missing checks are a gap.** If checks cannot be read, the review says so rather than looking clean.
- **Skipped and neutral checks are shown but are not gaps**, because they are deliberate outcomes. If every check is skipped or neutral, that is a gap.
- **Repeated checks are kept**, except a cancelled run with a newer run of the same name and app, and a failed GitHub Actions job that the same workflow, event and branch ran again to a pass or failure. Two workflows can share a job name, so dropping others could hide a failure. Finding the workflow takes one extra request, sent only when such a repeat exists. If it fails, the older failure is kept.
- **Reading GitHub does not authorize a model.** Code goes to a model provider only with `--model`.

## Limits

- GitHub Enterprise Server is not supported.
- Diffs that GitHub refuses to serve, or over 5 MB, need a local fixture.
- There are no retries; reading the change is limited to one minute, and reading its checks to a further 20 seconds. Checks that take longer are reported as a gap.
- The base shown is the target branch commit that GitHub reports. The diff itself starts at the merge base, which can be older.
- An older failure stays when its re-run cannot be confirmed: other CI apps, commits shared by several pull requests, or a token that cannot read Actions.
- GitHub does not always list a run's pull requests, for example for forks. If two pull requests share both a commit and a branch, a pass for one can then replace a failure for the other.
- Review comments, linked issues and commit messages are not read.
