# Getting help with PRism

If a review exposed a secret, sent code somewhere unexpected or revealed a security problem, [report it privately](SECURITY.md). Keep the details out of public issues.

## Find the right guide

| What happened? | Where to start |
| --- | --- |
| I want to try PRism without sharing a repository. | [Run the payment example](README.md#quick-start) or [try the browser demo](https://prism.deepak.live/#flow). |
| My assistant cannot read the change. | [Give it a sanitized diff and the relevant callers](plugins/prism/README.md#any-chat-that-accepts-text). Check which repository and revision the tool can access. |
| VS Code cannot find callers. | [Check the workspace and language extension](vscode/README.md#trace-callers-from-the-cursor). A missing result does not establish that a function has no callers. |
| The CLI cannot fetch a change or the checks look stale. | [Troubleshoot the CLI](docs/reviewer-guide.md#troubleshooting) and compare the report’s revision with the current head. |
| The local web page will not open. | [Check the Docker port and startup command](README.md#run-prism-with-docker). Keep the container running while you use the page. |
| I can preview a team update but cannot send it. | [Check the review source and connection](web/README.md#prepare-a-release-update). Samples only support previews. |

## Ask the community

[Search existing issues](https://github.com/prism0101/PRism/issues?q=is%3Aissue) before opening a report. If someone already reported the same problem, add any new evidence there.

- [Report an incorrect explanation](https://github.com/prism0101/PRism/issues/new?template=review_feedback.md) when the tool runs but the review misses a step, cites the wrong line or makes an unsupported claim.
- [Report a bug](https://github.com/prism0101/PRism/issues/new?template=bug_report.md) when something fails to install, run or display correctly.
- [Suggest a feature](https://github.com/prism0101/PRism/issues/new?template=feature_request.md) by describing the decision a reviewer needs to make.
- For a usage question, [open an issue](https://github.com/prism0101/PRism/issues/new/choose) and describe what you tried. For conduct concerns, follow the [code of conduct](CODE_OF_CONDUCT.md).

GitHub issues are public. Share the smallest synthetic example you can. Remove tokens, personal details, private repository names, internal URLs and customer data from text and screenshots. Never attach an environment file or a complete chat transcript.

[Documentation](docs/README.md) · [Contributing](CONTRIBUTING.md) · [Project status](README.md#project-status)
