# Reporting a security issue

PRism is pre-release. Please identify the affected commit and whether the issue also occurs on the latest main branch. There are no maintained release branches yet.

## Report privately

Use [GitHub private vulnerability reporting](https://github.com/sredeepak/PRism/security/advisories/new) if available. If GitHub does not offer that form, open a public issue titled **Private reporting channel requested** with only a request for a private contact method. Wait for a private channel before sharing any details.

In the private report, include the commit, operating system, command, expected and actual behavior, and potential impact. A minimal synthetic fixture is ideal. Never include real tokens, customer data or private source. If credentials were exposed, revoke or rotate them promptly.

Examples include a secret appearing in a report, unexpected transmission of a diff, or unsafe rendering of untrusted content. Coordinate disclosure with the maintainers while they reproduce the issue and prepare a fix.

## Reviewing changes safely

- Use local fixtures for sensitive work. The live `--model` option sends review data to a provider. Only use it with material you have permission to share.
- Redaction can miss secrets. Inspect reports before sharing them, including code excerpts and file paths.
- Treat diffs, model text and JSON fields as untrusted input. Escape output for the target renderer. Never run commands copied from an untrusted review without inspecting them.
