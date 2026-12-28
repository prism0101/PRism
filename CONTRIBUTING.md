# Contributing to PRism

A useful contribution helps someone answer a review question. For example, can a reviewer tell which line changed, what could break, and which test would settle the question?

## Find a first task

- **No installation** — walk through the [public demo](https://prism.deepak.live/#flow). [Report a confusing step](https://github.com/prism0101/PRism/issues/new?template=review_feedback.md) with the question you still have.
- **Documentation** — follow one [setup path](README.md#choose-how-to-review) from a clean checkout and fix the first unclear instruction. Include the expected result.
- **Code** — start with a failing test for a small, reproducible problem. Use the [documentation index](docs/README.md) to locate the component.

## Try a review

Install Git and Go 1.25 or newer. Fork the repository on GitHub, replace YOUR-USERNAME below, and run the following commands. Go may download dependencies on the first run. Neither review needs an API key.

```sh
git clone https://github.com/YOUR-USERNAME/PRism.git
cd PRism
git switch -c improve-review
go run ./cmd/prism-review --detail=false examples/payment-client
go run ./cmd/prism-review --detail examples/payment-client
```

The first review hides learning notes. The second shows them when available. Compare the two reports with [the synthetic diff](examples/payment-client/change.diff). Check a cited line, then look at the pre-merge checklist. If a step feels vague, propose the exact question or test that would help you decide. Documentation improvements and examples are welcome.

## Make a change

1. Check [issues](https://github.com/prism0101/PRism/issues) and [open PRs](https://github.com/prism0101/PRism/pulls) for overlap. Discuss larger design changes early. Follow the [code of conduct](CODE_OF_CONDUCT.md).
2. Read [the project instructions](AGENTS.md). Keep changes focused. Use synthetic examples and fake providers. Follow [the security policy](SECURITY.md) for sensitive reports.
3. For behavior changes, add a test that demonstrates the problem and a case that should stay unchanged. Include a failure case where applicable. Explain any change to JSON compatibility or evidence handling.
4. Format changed Go files with `gofmt -w` followed by the file paths. Run the relevant checks below. Race tests require a supported platform, cgo and a C compiler.

```sh
git diff --check
go vet ./...
go test ./...
go test -race ./...
```

For parsing or redaction changes, also run

```sh
go test ./internal/prism -run '^$' -fuzz FuzzBuild -fuzztime 30s
```

## Check the component you changed

Run these from the repository root. The JavaScript checks use Node.js 22 in [CI](.github/workflows/test.yml). Dependency installation may use the network. Use a disposable environment without live provider credentials.

| Area | Focused check |
| --- | --- |
| Documentation | Run `git diff --check`, open changed links in the rendered Markdown and verify example output. |
| VS Code | `node --test vscode/*.test.js` |
| JetBrains plugin | `(cd jetbrains && ./gradlew test verifyPlugin)`, with a JDK 21. Also after a change to `vscode/reader.js` or `vscode/cards.js`, which it shares |
| Chat skill and installer | `node --test plugins/prism/*.test.mjs cli/install.test.mjs` |
| Evaluation scoring | `node --test evals/score.test.mjs` |
| Web workspace | `(cd web && npm ci --ignore-scripts) && node web/test.mjs` |
| Review service | `(cd service && npm ci --ignore-scripts && npm test)` |

Use a POSIX shell for these examples. For a visual change, show the result with synthetic data and check that no personal information is visible.

## Send a pull request

Commit the intended files, push your branch with `git push -u origin HEAD`, and open a PR against `prism0101/PRism:main`. Explain the reviewer problem, show a small before/after example, and list checks run and skipped. For docs, verify links and commands. Credit substantive contributors, including AI assistance as described in AGENTS.md.

Maintainers review evidence, compatibility and privacy before deciding whether to merge. Address feedback on the same branch. If a check fails, share a sanitized reproduction. A passing check or a PRism recommendation alone does not approve a change.

## Publish the VS Code extension (maintainers)

1. For initial setup, on the [publisher page](https://marketplace.visualstudio.com/manage/publishers/prism0101), open **Trusted Publishing**, then **Create**. Enter repository owner `prism0101`, repository `PRism` and workflow `publish-vscode.yml`, and leave the environment empty. No token is stored.
2. Raise `version` in [package.json](vscode/package.json) and merge it. A version cannot be published twice.
3. In Actions, choose **Publish VS Code extension**, then **Run workflow** on `main`. The Marketplace checks the upload for a few minutes before it goes live.

## Publish the JetBrains plugin (maintainers)

JetBrains wants the first version uploaded by hand. After that, a workflow does it.

1. For the first version, sign in to the [JetBrains Marketplace](https://plugins.jetbrains.com/) with a JetBrains account and choose **Upload plugin** in the account menu. Accept the Developer Agreement and create a vendor profile, which asks whether you are a trader. Its ID cannot be changed later.
2. Upload the ZIP from a [JetBrains plugin](https://github.com/prism0101/PRism/actions/workflows/jetbrains.yml?query=branch%3Amain+is%3Asuccess) run on `main`. Choose the Apache 2.0 license and give `https://github.com/prism0101/PRism` as the source code. JetBrains reviews every version by hand before it goes live.
3. For later versions, create a token under [My Tokens](https://plugins.jetbrains.com/author/me/tokens) and save it in this repository as the Actions secret `JETBRAINS_MARKETPLACE_TOKEN`.
4. Raise `version` in [gradle.properties](jetbrains/gradle.properties), update `change-notes` in [plugin.xml](jetbrains/src/main/resources/META-INF/plugin.xml) and merge. A version cannot be uploaded twice.
5. In Actions, choose **Publish JetBrains plugin**, then **Run workflow** on `main`.

JetBrains also describes [signing a plugin yourself](https://plugins.jetbrains.com/docs/intellij/plugin-signing.html). To do so, save the secrets `JETBRAINS_CERTIFICATE_CHAIN`, `JETBRAINS_PRIVATE_KEY` and `JETBRAINS_PRIVATE_KEY_PASSWORD`. Without them, that step is skipped.

## Publish the Docker image (maintainers)

Merging a change does not update Docker Hub.

1. For initial setup, sign in to Docker Hub as `prism0101` and create an access token with Read & Write permission. Save it in this repository as the Actions secret `DOCKERHUB_TOKEN`. Replace it when it expires.
2. In Actions, choose **Publish container image**, then **Run workflow** on `main`, and enter a new version such as `0.2.0-alpha.4`. A version cannot be published twice.
3. The workflow pushes that version for Intel and Arm, pulls it without signing in and runs a review with it. Only then does it become `latest`, alphas included.
