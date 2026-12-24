# 0010 — Follow the request, in chat

Feedback from a developer who reviews about ten pull requests a day:

- Show the path of a request from the main route to the implementation, and explain every function and argument on it.
- Put it where reviews happen (VS Code, the chat terminal), not in another page. Developers will not trust a binary just to understand a PR.
- Drop beginner, intermediate and expert. Give full detail by default.
- Try it on complex open source PRs in unfamiliar code.

## Decision

Ship a skill, [`understand-pr`](../../plugins/prism/skills/understand-pr/SKILL.md), as a Claude Code plugin. It is a text file, works in the terminal and in the VS Code extension, and reuses the model and access the reader already has. Full detail is the default; `--brief` shortens it. It has no reader levels.

The command line tool and website keep `--level` for now. Whether to remove it there is a separate decision, which would replace [0006](0006-experience-levels.md).

## What the trials showed

Five runs on four merged pull requests, in sessions that could only read files and Git history and had not seen our notes:

| Change | Language | What makes it hard |
|---|---|---|
| [crates.io #15373](https://github.com/rust-lang/crates.io/pull/15373), twice | Rust | Call through an interface; untrusted token fields |
| [crates.io #15349](https://github.com/rust-lang/crates.io/pull/15349) | Rust | Starts from a signal, not a request; concurrent tasks |
| [warehouse #21139](https://github.com/pypi/warehouse/pull/21139) | Python | Upload that ends in a queued email |
| [warehouse #21051](https://github.com/pypi/warehouse/pull/21051), `--brief` | Python | Two sign-in methods, one of them untested |

We checked a sample of cited lines and the main claims against the source. We did not check every line, and nobody outside the project has used it yet.

**A language server alone is not enough.** We queried rust-analyzer directly, with build scripts and macros turned off so that it would not run project code. On a third change (crates.io #15498) it traced the route to the database correctly. On the two Rust changes above it silently missed production callers and listed only tests: `get_oidc_key` called through an interface, and `start` and `shutdown` called inside an async block. So the skill always searches the text as well, labels links it cannot prove, and never concludes "only tests call this" from the language server.

**Opening a PR can run it.** Language servers can execute build scripts and macros. The skill therefore reads the PR with `git show` and does not check it out.

## Limits

- Runs took about one to two minutes and each one costs model usage.
- The trials passed commits directly. Fetching a PR by number or URL, and the VS Code extension, have not been tried.
- Quality depends on the model. There is no automated check of the explanations.

## Next

Ask reviewers to use it on their own PRs before building more. A dedicated VS Code extension, with the flow shown beside GitHub's pull request view and steps that open the code, is only worth building if the flow itself proves useful in chat.
