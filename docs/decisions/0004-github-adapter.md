# 0004: Read pull requests from GitHub

Status: proposed

## Decision

`prism-review https://github.com/OWNER/REPO/pull/N` reads the title, description, diff, changed-file list, check runs and commit statuses, then runs the same review as a local fixture.

- **Read-only.** It sends only GET requests. It never comments, approves or merges.
- **Standard library only**, in `internal/github`, behind `prism.Source`. A handful of read requests do not justify a GitHub SDK.
- **The token goes only to `api.github.com`.** Other hosts are rejected and redirects to another host are not followed. `GH_TOKEN` or `GITHUB_TOKEN` is optional for public repositories.
- **One revision or nothing.** The PR is read again after the diff. If the head or base moved, the command fails instead of mixing two versions.
- **Missing checks are a gap.** If checks cannot be read, the review says so rather than looking clean.
- **Repeated checks are kept**, except a cancelled run with a newer run of the same name and app. Two workflows can share a job name, so dropping others could hide a failure.
- **Reading GitHub does not authorize a model.** Code goes to a model provider only with `--model`.

## Limits

- GitHub Enterprise Server is not supported.
- Diffs that GitHub refuses to serve, or over 5 MB, need a local fixture.
- There are no retries; the whole read is limited to one minute.
- The base shown is the target branch commit that GitHub reports. The diff itself starts at the merge base, which can be older.
- Review comments, linked issues and commit messages are not read.
