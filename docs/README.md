# PRism documentation

## Review a change

| Goal | Guide |
| --- | --- |
| Try a first review without credentials | [Quick start](../README.md#quick-start) · [Example output](../README.md#example-review) |
| Follow one request from the entry point to the result | [Chat setup](../plugins/prism/README.md) · [Request tracing examples and limitations](decisions/0010-request-flow-in-chat.md) |
| Review beside the code | [VS Code commands](../vscode/README.md#all-commands) · [Change graph](../vscode/README.md#see-the-change-as-a-graph) |
| Check a GitHub PR, GitLab MR or local diff | [CLI reference](reviewer-guide.md#cli-reference) · [Interpret a report](reviewer-guide.md#interpret) |
| Get a report for each pull request on GitHub | [GitHub Action](github-action.md) |
| Run the web workspace locally | [Docker quick start](../README.md#run-prism-with-docker) · [Container troubleshooting](docker.md#problems) · [Local workspace](../web/README.md#on-your-own-computer) |
| Turn a risk into a follow-up | [Decision briefs, Jira and Slack](../web/README.md#prepare-a-release-update) |

## Check the evidence

- [Privacy and data flows](../README.md#before-you-run-prism) covers local processing, repository access and optional providers.
- [Limitations](../README.md#limitations) explains what a report can miss. [Evaluation cases](../evals/README.md) show how to compare explanations against known changes.
- [Security policy](../SECURITY.md) explains how to report a vulnerability privately.

## Build or contribute

- [Architecture](architecture.md) follows a diff through the Go CLI. [Design decisions](decisions/0001-offline-mvp.md) explain the original scope.
- [Extension development](../vscode/DEVELOPING.md), [web workspace setup](../web/README.md#setup) and [hosted review service](../service/README.md) cover the individual components.
- [Contributor guide](../CONTRIBUTING.md) · [Roadmap](../ROADMAP.md) · [Changelog](../CHANGELOG.md) · [Get help](../SUPPORT.md)
