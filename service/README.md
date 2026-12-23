# PRism review service

Runs the `prism-review` command for the website, on Cloudflare Workers. The command is compiled to WebAssembly unchanged, so a hosted review and a local one use the same rules, prompt and redaction.

It accepts public GitHub pull requests and gitlab.com merge requests only. It reads them, stores the report for seven days and never posts, approves or merges.

## How it works

1. The website checks the visitor's session, then signs a request with a key derived from its `SESSION_SECRET`. The service knows only the public half and rejects anything else.
2. One Durable Object queues reviews, runs them one at a time, applies the daily limits and stores reports. A report can be read only by accounts that asked for that review.
3. The command may reach `api.github.com`, `gitlab.com` (only to read projects through its API, without a token), `api.anthropic.com` and `generativelanguage.googleapis.com`, nothing else. A private repository is refused even if the GitHub token could read it.

A finished review is reused for an hour for the same pull request, level and model. A review that is cut off is marked as failed, not repeated, because the model may already have been paid for.

## Setup

Node 22.19+ and Go 1.25+.

1. `npm ci --ignore-scripts`, then `npm test`. The tests contact no provider.
2. Deploy the website, then `npm run deploy`. In the Worker's settings, set the variable `SITE_KEY` to the text at `https://prism.deepak.live/api/auth?action=key`. It is a public key, not a secret.
3. Add these in the same place. Deploying again keeps them.

| Name | Kind | Without it |
|---|---|---|
| `ANTHROPIC_API_KEY` or `GEMINI_API_KEY`, matching `MODEL` | Secret | Reviews show the changed code and automatic checks, with no explanations |
| `MODEL` | Variable, the exact Claude or Gemini model name | Same as above |
| `GITHUB_TOKEN` | Secret, fine-grained, public repositories, read-only | GitHub allows only 60 requests an hour, shared with other users of the same address |

Changing the website's `SESSION_SECRET` changes `SITE_KEY` too.

## Cost and limits

`USER_DAILY` and `SITE_DAILY` in `wrangler.jsonc` cap reviews per UTC day. They are the main protection against an unexpected bill, so set a spending limit on the provider account as well. Failed reads of a pull request do not count.

Without a model, a review measured between 1 and 1.6 seconds of CPU time. Cloudflare's free plan documents 10 milliseconds per request. It accepted these reviews in testing, but do not rely on that: use the paid plan before inviting people.
