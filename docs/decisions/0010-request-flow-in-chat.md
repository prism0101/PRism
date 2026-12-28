# 0010 — Follow the request, in chat

Feedback from a developer who reviews about ten pull requests a day:

- Show the path of a request from the main route to the implementation, and explain every function and argument on it.
- Put it where reviews happen (VS Code, the chat terminal), not in another page. Developers will not trust a binary just to understand a PR.
- Drop beginner, intermediate and expert. Give full detail by default.
- Try it on complex open source PRs in unfamiliar code.

## Decision

Ship a skill, [`understand-pr`](../../plugins/prism/skills/understand-pr/SKILL.md), as a Claude Code plugin. It is a text file, works in the terminal and in the VS Code extension, and reuses the model and access the reader already has. Full detail is the default; `--brief` shortens it. It has no reader levels.

The website dropped reader levels at the same time, and the command line tool followed later. Its details are on by default too.

There is one skill. A second one, `prism-trace`, was written in parallel from the same feedback. Its best parts moved here: starting from a route or symbol, separating startup from the request, following the response back out, and comparing with an unaffected input.

## What the trials showed

The first seven runs, on six merged pull requests, in sessions that could only read files and Git history and had not seen our notes:

| Change | Language | What makes it hard |
|---|---|---|
| [crates.io #15373](https://github.com/rust-lang/crates.io/pull/15373), twice | Rust | Call through an interface; untrusted token fields |
| [crates.io #15349](https://github.com/rust-lang/crates.io/pull/15349) | Rust | Starts from a signal, not a request; concurrent tasks |
| [warehouse #21139](https://github.com/pypi/warehouse/pull/21139) | Python | Upload that ends in a queued email |
| [warehouse #21051](https://github.com/pypi/warehouse/pull/21051), `--brief` | Python | Two sign-in methods, one of them untested |
| [PRism #21](https://github.com/prism0101/PRism/pull/21), `--brief`, given only the number | Go, JavaScript | Found that reused risks could outlive the seven days we documented |
| [axum #3465](https://github.com/tokio-rs/axum/pull/3465), after combining the skills | Rust | The change only shows on the response path |

We checked a sample of cited lines and the main claims against the source. We did not check every line, and nobody outside the project has used it yet.

**A language server alone is not enough.** We queried rust-analyzer directly, with build scripts and macros turned off so that it would not run project code. On a third change (crates.io #15498) it traced the route to the database correctly. On the two Rust changes above it silently missed production callers and listed only tests: `get_oidc_key` called through an interface, and `start` and `shutdown` called inside an async block. So the skill always searches the text as well, labels links it cannot prove, and never concludes "only tests call this" from the language server.

**Opening a PR can run it.** Language servers can execute build scripts and macros. The skill therefore reads the PR with `git show` and does not check it out.

**Models misplace lines.** The skill now ends by running [a small script](../../plugins/prism/skills/understand-pr/scripts/check-citations.sh) that looks up each cited line in Git at the PR's commit. We ran the skill again on axum #3465 and warehouse #21051 with it. All axum citations were right the first time. In warehouse, 2 of 29 pointed one or two lines away from the code they named, and the skill corrected them before answering. The model supplies the list, so a citation it leaves out is not checked.

The script is plain shell rather than part of the Go tool, so that the skill still needs no binary and can be read in a minute.

**A document can be wrong.** On PRism #21, a reviewer's run repeated the seven-day limit from our own decision record, although the code did not keep it. The skill now tells the model to follow each stated limit or guarantee through the code. We compared four runs with the old text and four with the new one, in a clone without these notes. All eight found the problem, so this does not show that the new text finds more. The new text listed it as the first question four times, the old one twice. On [requests #6667](https://github.com/psf/requests/pull/6667), two runs of each put a client certificate shared between sessions first.

**Advice is not enough; a required part is.** Those runs used this session's default model. A reviewer then repeated the mistake with the new text on Claude Opus 5.5 at medium effort. Four runs of ours with those settings caught it twice. The answer now has to list each promise with the code that decides it. With that, all nine runs on PRism #21 reported the broken promise. Three runs on [axum #3465](https://github.com/tokio-rs/axum/pull/3465) called no promise broken. The first version of this part made one of its requests #6667 runs miss the shared certificate, so the skill also asks what one caller can leave behind in anything shared. Three later runs put it first, as the old text did. Answers on #21 are still about 1,000 words, over the limit of 900 that the skill sets.

Later runs still missed the promise twice in eight, once after skipping the changed documents. The skill now says to read them in full. It also asks for plain Git commands and simple names in citations, because Claude Code asks a person before running commands it cannot recognize as read-only. Six runs with the final text all reported the promise and none needed permission in Claude Code's default mode. The text before these changes needed it two to five times a run. In those runs the commits were already local. A first `git fetch` can still ask.

**The decision comes first.** A reviewer had to read nearly a whole answer to learn that a promise was broken, and then read it twice. "Promises" and "Check before you approve" are now one part, right after the summary. We ran it six times with Claude Opus 5.5 at medium effort. Both runs on PRism #21 put the broken promise first, and requests #6667 still put the shared certificate first. Two pull requests were new to us: [Flask #5637](https://github.com/pallets/flask/pull/5637) and [Click #2784](https://github.com/pallets/click/pull/2784). On Flask it said that a `before_request` response skips the new host check, and that an error handler reading the URL turns the 400 into a 500. Flask 3.1.0 did both when we ran it. We read the Click answer against its diff but did not run Click. Answers took 790 to 1,100 words, of which the reader needs the first 330 to 470 to decide. That part is over its own limit of 230.

**Full detail means every function.** To shorten answers we had limited them to four functions and 900 words, which took away what the first feedback asked for. With the decision at the top, length matters less, so the limits are gone and `--brief` remains. We ran the new text once on each of six pull requests with Claude Opus 5.5 at medium effort: PRism #21, [axum #3465](https://github.com/tokio-rs/axum/pull/3465), [Cobra #2044](https://github.com/spf13/cobra/pull/2044), [Chi #919](https://github.com/go-chi/chi/pull/919), [Axios #6539](https://github.com/axios/axios/pull/6539) and [Hono #3372](https://github.com/honojs/hono/pull/3372). The last four were new to us.

- Every changed function had an entry in all six. Answers took 820 to 975 words, and 1,416 for PRism #21, which changes about 20 functions. On that one, several arguments were still grouped or left out.
- On Chi it said that closing an unused gzip encoder adds bytes to responses that are not compressed. We ran both commits: a 7-byte image response became 27 bytes after the change.
- On Hono it caught a misspelled public option name, `invalidAuthenticationHeaderMeasage`.
- Five of the six asked for permission once or twice, mostly for `gh pr view`.

The text now asks for each argument on its own line, checked against the signature, and the skill lets Claude Code run `gh pr view` and `glab mr view` without asking. We ran the two that showed these problems again. On PRism #21 nearly every argument had its own line (1,686 words, one permission question instead of two). Hono #3372 asked for none.

**Tracing needs the enclosing function.** The editor trace had only been tested with a simulated editor. In VS Code with the real Go extension it failed whenever the cursor was inside a function's body, because gopls only answers on a name. It now starts from the function around the cursor.

**From a step to its code.** An answer names lines, but the pull request is often not checked out, so opening the file shows the wrong ones. The extension opens a cited line at the commit the answer names or, in its own terminal, the one Git just fetched for that number. It cannot read other chats, so for those the reader copies the answer first. The skill now asks for full paths and a `Commit:` line to make this reliable. That wording has not been tried with a model yet; the extension also resolves shortened paths, as earlier answers had them.

**The old behavior needs checking too.** On a small API change that adds `GET /customers/{id}`, an answer said that a malformed id got 422 before and after. Running both commits showed 405 before, because no GET existed on that path. The rest of that answer held when we ran it, but one closing question also contradicted it. The skill now asks for the old lines behind any "same before and after". One run each on that change and on Hono #3372 with the new text described the old behavior correctly. The first of them no longer mentioned that the packages its tests need are not listed, which the earlier answer had caught, so the skill now asks for that as well. That last line has not been tried with a model.

**What code can check, code checks.** Two runs on the same small change differed: one saw that the packages its tests need are not listed, the other did not. A script now lists such gaps before the model explains: undeclared packages, routes missing from a document, new functions that no test names, and promises added to documents. On that change it found all three gaps we knew of. On nine other pull requests it named no package or route. It is a shell script of the kind the citation check already was, so there is still nothing to install, and it reads Git only. The model must open each line before repeating it.

**Scores instead of impressions.** [evals](../../evals/README.md) holds nine pull requests with 19 points we have checked. On four kept answers about PRism #21 from version 0.3.1 it finds the broken promise in two, as we had by hand. The first scorer found none, because it only knew the word "broken". The fifteen kept answers from versions 0.3.4 to 0.3.7 have every point where the reader sees it first. Most points came from those same answers, so this guards against losing them and does not prove that nothing else is missed. 

Then we ran version 0.3.8 once on each of the nine and on the small change, with Claude Opus 5.5 at medium effort. On the small change it now names the missing packages, the README and the old 405. By reading, 16 of the 19 points were in the part to read first; the scorer said 15, and was wrong in four places. It counted a Flask point that the answer never made, so it now looks for the effect and not only the subject. That answer missed that a `before_request` response serves an untrusted host. It found something else instead: `url_for` in such a callback fails with a 500. Flask 3.1.0 does both. So one answer is a sample of what can be found, not all of it. The skill now asks for the ways around a new check. With that line, three more runs on Flask all said it in the part to read first, together with the `url_for` failure. One added that a custom 400 page that calls `url_for` fails too, which it does.

**A change can be merged already.** A reviewer's run on a large merged change wrote its points as if there were still something to approve, began with what it could not read, and explained more than twelve functions in full. The script now reports from Git that the head is in the main branch, with the title from the merge and the files changed there since. Points are then written as follow-ups and checked against the main branch as it is now. With more than twelve functions, six get full entries and the others one line each. One run with Claude Opus 5.5 at medium effort on PRism #21, merged long ago, said so and marked the broken promise as fixed since, which it is. It was hardly shorter: 1,661 words instead of 1,741, with 315 to read first instead of 428. axum #3465 kept both known points and its full detail. A squashed or rebased change cannot be recognized as merged.

**A page after all, but only on request.** The first feedback asked for no extra page per pull request, and the chat stays the place where the answer appears. Its look is up to the chat tool, though, and a reviewer of a large change asked for something better to read. So the extension can show a copied answer beside the code, inside VS Code. It never opens by itself and has no network access. The text is untrusted: all of it is escaped, and the page can only name lines and texts from its own list. Three runs with Claude Opus 5.5 at medium effort used the new labels. The two that were told they are in a chat panel used tables for arguments, and the one that was not used lists.

**Reading was the slow part.** A reviewer counted over 30 tool calls for one change. In our own runs the model read whole files, spent about ten commands on finding the commits, and counted line numbers by hand, so that it checked its citations again and again. `read-change.sh` now prints the changed functions with their numbers and callers in one go, using Git's own idea of where a function begins. The instructions set a limit of eight commands and one citation check, and are a third shorter. One run each with Claude Opus 5.5 at medium effort, before and after: PRism #21 took 200 and then 108 seconds, 21 and then 11 turns, $1.13 and then $0.66. A small API change took 52 and then 40 seconds, 15 and then 7 turns, $0.44 and then $0.24. Both known points on #21 were still there.

## Any AI tool

The skill follows the open [Agent Skills](https://agentskills.io/specification) format and fetches changes with plain Git, so it is not tied to one assistant or code host. There is one copy, in `plugins/prism/skills/understand-pr`. Short pointer files with the same name used to sit in `.agents/skills` and `.claude/skills`. An installer for other tools took those instead of the real skill, so they are gone, and a test keeps it that way.

## Limits

- Codex, Gemini CLI and OpenCode find the skill, but no full run has used a GPT or Gemini model.
- Runs took about one to two minutes and each one costs model usage.
- One trial used a PR number; the others passed commits. PR URLs and Claude Code's VS Code extension have not been tried.
- Quality depends on the model. A script checks that cited lines are real; nothing checks the explanations.

## Next

Ask reviewers to use it on their own PRs before building more. The [VS Code prototype](../../vscode/README.md) steps through callers with the language server, so it has the gap described above. It now says so and offers a text search. Extend it only if the flow proves useful in chat.

**Java and C++.** Two runs on public changes, [Gson #3144](https://github.com/google/gson/pull/3144) and [nlohmann/json #6144](https://github.com/nlohmann/json/pull/6144), took 40 and 59 seconds. Running both versions of each library confirmed what was checked. But the Gson answer missed that Gson writes a null map key as `"null"`, so a map keyed by URL can no longer be read back. The script now lists where a value is still used once a change stops handling it. With that line, a second run put this point first. One example shows that the check can help, not how often it does.
