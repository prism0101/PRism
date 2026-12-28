# PRism as a GitHub Action

The action writes PRism's report for each pull request: the code before and after, risky patterns such as a disabled certificate check, and what nobody verified. It only reads. It never comments, approves, merges or runs the changed code.

## Set it up

Add `.github/workflows/prism.yml` to your repository:

```yaml
name: PRism walkthrough
on: pull_request

permissions:
  contents: read
  pull-requests: read
  checks: read
  statuses: read
  actions: read

jobs:
  walkthrough:
    runs-on: ubuntu-latest
    steps:
      - uses: prism0101/PRism@v0.2.0
```

You need no account or key. It works for private repositories and for pull requests from forks.

## Read the report

On the pull request, open **Checks**, then **PRism walkthrough**. The report is on the summary page of that run. The job passes whenever PRism could write a report, whatever the report recommends, so read it before you merge.

Checks that have not finished when PRism runs, including PRism's own, are listed as not verified. To include your tests, put the job in the same workflow and add `needs:` with the name of the test job, and `if: ${{ !cancelled() }}` to see the report also when tests fail.

## Add AI explanations

Without a model, the report shows the changed code but does not explain it. With one, PRism [sends the redacted change](../README.md#before-you-run-prism) to Claude or Gemini, which may bill you. Redaction can miss secrets, so use this only for code you may share.

1. In your repository, open **Settings → Secrets and variables → Actions** and add your key as `PRISM_API_KEY`.
2. Replace `MODEL_NAME` with a [Claude](https://platform.claude.com/docs/en/about-claude/models/overview) or [Gemini](https://ai.google.dev/gemini-api/docs/models) model:

```yaml
      - uses: prism0101/PRism@v0.2.0
        with:
          model: MODEL_NAME
          api-key: ${{ secrets.PRISM_API_KEY }}
```

GitHub does not give secrets to pull requests from forks. Those reports have no explanations and say why.

## Inputs

| Input | Default | What it is |
| --- | --- | --- |
| `pull-request` | The pull request that started the workflow | A GitHub pull request link, for example with `workflow_dispatch` |
| `token` | The workflow's own token | Reads the pull request and its checks |
| `model` | None | A Claude or Gemini model for explanations |
| `api-key` | None | The key for that model |

## Limits

- Linux runners with Docker only, such as `ubuntu-latest`. GitHub Enterprise Server is not supported.
- GitHub shows at most 1 MiB. PRism cuts a longer report and says so.
- The action uses a fixed build of the [Docker image](https://hub.docker.com/r/prism0101/prism), named in [action.yml](../action.yml).

## Publish a version (maintainers)

GitHub lets only the repository owner list an action, in the browser. The steps are in [GitHub's guide](https://docs.github.com/en/actions/how-tos/create-and-publish-actions/publish-in-github-marketplace).

1. To ship newer PRism code, run **Publish container image** first and put the new version and digest in `action.yml`.
2. Open `action.yml` on GitHub and choose **Draft a release** in the banner.
3. Select **Publish this Action to the GitHub Marketplace**. The first time, accept the Marketplace Developer Agreement from the link there.
4. Choose the categories, enter the tag from the examples above, and publish.
