# PRism on your computer

Start with [Run PRism with Docker](../README.md#run-prism-with-docker). This page covers reviewing files, the limits and publishing the image.

## Review a change from files

Use this for a change that is not on github.com or gitlab.com, or that you do not want PRism to fetch. Open **Or review a change from two files** and choose `pr.json` and `change.diff`. Try the pair in [examples/payment-client](../examples/payment-client) first.

To make your own, run this in a trusted Git checkout. Change `origin/main` to your target branch if needed. It compares committed work and leaves out uncommitted edits.

```sh
(
  set -eu
  out=$(mktemp -d)
  head=$(git rev-parse --verify HEAD)
  base=$(git merge-base origin/main "$head")
  printf '{"title":"Local branch review","base_sha":"%s","head_sha":"%s"}\n' "$base" "$head" > "$out/pr.json"
  git diff --no-ext-diff --no-textconv "$base" "$head" > "$out/change.diff"
  printf 'Choose both files in %s\n' "$out"
)
```

Each file can be up to 5 MB. Without a list of changed files or checks, PRism cannot confirm that the diff is complete or tested, and says so. Delete the copies when you finish.

PRism contacts no code host for files. If you set `PRISM_MODEL`, it still sends the redacted change to that provider.

## Limits

- One person, one computer. There is no sign-in and no encryption in transit, so keep the port on `127.0.0.1`.
- Reports are in memory: the latest 50, until PRism stops.
- It does not run the reviewed code, comment, approve or merge. Jira and Slack drafts can be copied but not sent.

## Problems

- `docker ps` shows whether the container is healthy. `docker logs` with its name shows why a review failed.
- With Compose, `PRISM_PORT=9000 docker compose up` uses another port.
- The container runs as user 65532. A folder you mount must be readable by that user.

## Publish to Docker Hub (maintainers)

1. On Docker Hub, as `prism0101`, create an access token with Read & Write permission. Save it in this repository as the Actions secret `DOCKERHUB_TOKEN`.
2. In Actions, choose **Publish container image**, then **Run workflow** on `main`, and enter a version such as `0.2.0`. A version cannot be published twice.
3. The workflow pushes that version for Intel and Arm, pulls it without signing in and runs a review with it. Only then does it become `latest`. If the pull fails, check that the repository is public on Docker Hub.
