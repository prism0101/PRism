# 0011: The review workspace on your own computer

Status: proposed

## Context

The website reviews public changes only and needs an account. The command line tool reads private ones, but its report is Markdown in a terminal. People asked for one container they can run locally and open in a browser, as other developer tools offer.

## Decision

- Add `prism-review serve`. It serves the website's `workspace.html`, embedded in the program, and runs the same review code as the terminal. There is no second page or rule set to maintain.
- Ship it as a container image that holds only the program, certificates and the license. It runs without root and works with a read-only file system.
- Have no sign-in. The program listens on `127.0.0.1` by default, answers only to `localhost`, `127.0.0.1` and `::1`, and refuses requests from other sites. The page accepts links and files the reader picks, never file paths.
- Keep reports in memory. Private code then never reaches the disk, and there is no storage to secure or clean up.

## Consequences

- Reports are lost when it stops. Download a brief to keep one.
- It is for one person on one computer. The name check stops other websites, not other devices: someone who can reach the port can forge it. Publish the port to `127.0.0.1`, as the instructions do. Sharing it with a team needs sign-in first.
- Jira and Slack connections need registered apps, so they stay on the website. Drafts can still be copied.
- The hosted service leaves `serve` out of its WebAssembly build.
