# Contributing to PRism

A useful contribution helps someone answer a review question. For example, can a reviewer tell which line changed, what could break, and which test would settle the question?

## Try a review

Install Git and Go 1.25 or newer. Fork the repository on GitHub, replace YOUR-USERNAME below, and run the following commands. Go may download dependencies on the first run. Neither review needs an API key.

```sh
git clone https://github.com/YOUR-USERNAME/PRism.git
cd PRism
git switch -c improve-review
go run ./cmd/prism-review examples/payment-client
go run ./cmd/prism-review --learn examples/payment-client
```

Compare the two reports with [the synthetic diff](examples/payment-client/change.diff). Check a cited line, then look at the pre-merge checklist. If a step feels vague, propose the exact question or test that would help you decide. Documentation improvements and examples are welcome.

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

## Send a pull request

Commit the intended files, push your branch with `git push -u origin HEAD`, and open a PR against `prism0101/PRism:main`. Explain the reviewer problem, show a small before/after example, and list checks run and skipped. For docs, verify links and commands. Credit substantive contributors, including AI assistance as described in AGENTS.md.

Maintainers review evidence, compatibility and privacy before deciding whether to merge. Address feedback on the same branch. If a check fails, share a sanitized reproduction. A passing check or a PRism recommendation alone does not approve a change.

## Publish the VS Code extension (maintainers)

1. Once only: on the [publisher page](https://marketplace.visualstudio.com/manage/publishers/prism0101), open **Trusted Publishing**, then **Create**. Enter repository owner `prism0101`, repository `PRism` and workflow `publish-vscode.yml`, and leave the environment empty. No token is stored.
2. Raise `version` in [package.json](vscode/package.json) and merge it. A version cannot be published twice.
3. In Actions, choose **Publish VS Code extension**, then **Run workflow** on `main`. The Marketplace checks the upload for a few minutes before it goes live.
