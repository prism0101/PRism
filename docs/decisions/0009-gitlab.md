# 0009: GitLab merge requests

- Status: accepted
- Scope: `internal/gitlab`, the review service and the website form

## Decision

PRism reads gitlab.com merge requests with GET requests to GitLab's API. The host is fixed, so a pasted link cannot send `GITLAB_TOKEN` elsewhere. As with GitHub, it reads the merge request before and after the diff and stops if it changed, and it stops if GitLab lists fewer files than it counted.

The hosted service uses no GitLab token. Whatever it can read is public.

## Which pipeline counts

GitLab may test the commit itself, a temporary merge of it into the target branch, or a merge train. PRism uses the newest of the last five pipelines that ran on the reviewed commit, or on a merge commit that has it as a parent. A failed newer pipeline that does not match is listed for its own commit. If none matches, the review reports a gap.

The pipeline's overall result is always listed next to its jobs, because child pipelines and external results can fail it without appearing as jobs. A job that is allowed to fail and does is listed as neutral, as GitLab does not count it either.

## Limits

- Self-managed GitLab and private projects on the website are not supported.
- With squash or a merge train, GitLab's test commit may not name the reviewed commit. That is reported as a gap even when the pipeline passed.
- External commit statuses need a token, so PRism only sees their effect on the pipeline.
