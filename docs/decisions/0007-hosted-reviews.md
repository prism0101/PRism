# 0007: Hosted reviews

Status: proposed

## Context

The website could only show samples. Trying PRism on a real pull request meant installing Go and a command-line tool, which is a lot to ask before someone knows whether the report helps.

## Decision

- Run the existing command as WebAssembly in a Cloudflare Worker with one Durable Object. A second implementation of the prompt, redaction and validation would drift from the first.
- Accept public GitHub pull requests only, and say on the form what is sent to the Claude API and how long a report is kept.
- Keep the website as the only caller. It signs requests; the service holds a public key, so a leak there cannot forge one.
- Cap reviews per person and per day. Do not retry a review that may already have been billed.

## Consequences

- Hosted and local reviews always match for the same version.
- One object runs one review at a time. That is enough to learn from early users, but not for heavy use.
- Private repositories, Bitbucket and Azure DevOps need their own access model and are not supported. Public gitlab.com merge requests were added later, see [0009](0009-gitlab.md). Signing in with those services only identifies the person.
- Containers would remove the WebAssembly step, but need the paid plan and more moving parts.
