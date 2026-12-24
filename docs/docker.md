# Run PRism on your computer

## Pull from Docker Hub

Once published, get the exact image name from the latest successful **publish** job summary in [Local Docker workspace](https://github.com/sredeepak/PRism/actions/workflows/docker.yml). If there is no successful publication, use the source build below. Avoid similarly named third-party images.

Replace `NAMESPACE/REPOSITORY` with that name. With Docker Desktop or Docker Engine running Linux containers on AMD64 or ARM64, no checkout or sign-in is required.

```sh
docker pull NAMESPACE/REPOSITORY:latest
docker run -d --rm --name prism --read-only --cap-drop ALL --security-opt no-new-privileges -p 127.0.0.1:8080:8080 NAMESPACE/REPOSITORY:latest
```

Open [localhost:8080](http://localhost:8080). Stop with `docker stop prism`. Repeat both commands to upgrade. For repeatable installs use the exact `@sha256:…` reference from the summary in place of the tag. The CLI example below also accepts the pulled image in place of `prism-local:dev`.

## Build from source

Use Docker Desktop or Docker Engine with Compose v2. The first build downloads the Go image and dependencies. There is no host Go or Node installation, hosted login, or model key to configure.

```sh
git clone https://github.com/sredeepak/PRism.git
cd PRism
docker compose up --build -d
docker compose ps
```

Open [http://127.0.0.1:8080](http://127.0.0.1:8080) or [http://localhost:8080](http://localhost:8080). If port 8080 is occupied, run `PRISM_PORT=8090 docker compose up --build -d` in a POSIX shell and open [port 8090](http://127.0.0.1:8090).

## Review a change

- **Public link** — Paste a GitHub.com pull request or GitLab.com merge request and choose **Start review**. Try `https://github.com/sredeepak/PRism/pull/42`. The server reads the public host API without credentials. Connectivity and anonymous rate limits apply.
- **Local files** — Expand **Review local files**, select `pr.json` and `change.diff` from [examples/payment-client](../examples/payment-client), then choose **Review files**. Look for the certificate check and dropped SQL column. The local server receives only the files you select. This mode works without calling GitHub, GitLab or an AI provider.
- **Explore** — Open **Reviews** to search results or **Decision briefs** to select checks and copy an update. The browser keeps the latest 20 reviews in memory in that tab. Reloading clears the list. A copied or downloaded brief remains with you.

### Prepare your own two files

In a trusted Git checkout with both revisions available, run the following in a POSIX shell. Change `origin/main` to your target branch if needed. This compares committed work since the merge base. It omits uncommitted edits.

```sh
(
  set -eu
  out=$(mktemp -d)
  head=$(git rev-parse --verify HEAD)
  base=$(git merge-base origin/main "$head")
  printf '{"title":"Local branch review","base_sha":"%s","head_sha":"%s"}\n' "$base" "$head" > "$out/pr.json"
  git diff --no-ext-diff --no-textconv "$base" "$head" > "$out/change.diff"
  printf 'Select both files in %s\n' "$out"
)
```

Select the two files in the workspace. Use UTF-8 text up to 5 MB per file, with a combined JSON request below 12 MB. Remove the temporary copies when finished. Without a changed-file list or CI metadata, PRism cannot confirm completeness or test status. Treat diffs and exports as sensitive.

## Boundaries

The local UI uses the CLI's built-in rules and code excerpts. It does not run submitted code, write to a repository, call an AI provider or connect to Slack or Jira. The sample walkthroughs are hand-written. There is no shared database or server-side review history. The UI can remember appearance preferences on your device.

This is a single-user server without authentication or TLS. Keep the loopback port mapping. Do not publish it on your LAN, a public server or a shared Docker host. Local processes with access to the port can submit reviews. Use a local Docker daemon for private files.

## Docker without Compose

Build from the root of the checkout. Run the UI in the foreground and stop it with Ctrl+C.

```sh
docker build -t prism-local:dev .
docker run --rm --read-only --cap-drop ALL -p 127.0.0.1:8080:8080 prism-local:dev
```

The same image also includes the CLI. To run the sample without network access, mount only the fixture directory.

```sh
docker run --rm --network none --read-only --cap-drop ALL \
  -v "$PWD/examples/payment-client:/input:ro" \
  --entrypoint /usr/local/bin/prism-review prism-local:dev /input
```

The container uses UID 65532. Mount only files that user is allowed to read.

## Stop, update and troubleshoot

- Stop and remove the Compose container with `docker compose down`.
- Update a clean main checkout with `git pull --ff-only`, then run `docker compose up --build -d` again.
- Check `docker compose logs prism` and `curl http://127.0.0.1:8080/healthz`. A healthy server returns `ok`. Use your chosen port.
- For blocked host APIs or private repositories, use the two-file workflow.

## Publish to Docker Hub (maintainers)

1. Create a public Docker Hub repository. In GitHub Actions repository variables set `DOCKERHUB_IMAGE` to its lowercase `namespace/repository` and `DOCKERHUB_USERNAME` to the Docker ID with push access.
2. Save an expiring Docker Hub read/write access token as the Actions secret `DOCKERHUB_TOKEN`. Keep it out of code, logs and chat.
3. In Actions select **Local Docker workspace → Run workflow → main**. Pull requests and ordinary pushes only test. The manual job waits for both native smoke tests, then pushes `sha-<full commit>`, pulls anonymously on AMD64 and checks the UI before promoting the digest to `latest`.
4. Confirm the final anonymous pull succeeded and share the verified image name and digest from the run summary. If the pull fails, check repository visibility and pull limits before retrying.
