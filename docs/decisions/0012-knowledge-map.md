# 0012 — A local map of the repository

**Status: the map, the overlay and going up from a line are built. Concept and language cards are not.**

A reviewer asked for one living map per repository instead of starting from nothing at every pull request, for lines that lead up to their function, module and product purpose, and for short explanations of concepts and language features on demand.

## Decision

**Three roles.** The map is the memory. VS Code shows it. The AI only explains, and never gives a verdict.

**Only what costs money is stored.** Where a function is and who calls it comes from Git each time. It takes about a second and cannot be out of date. The map holds what an AI had to word: one sentence for a function or module, and a few facts for the product.

| Level | Where it comes from | Shown as |
| --- | --- | --- |
| Product, module, function: what it is for | Written by the AI during a review | written by AI, with the day |
| Which function a line is in, and who calls it | Read from the code each time | not stored |
| Line | Explained when asked | not stored |

**Off until a person turns it on,** for one repository at a time, because it writes to disk and describes private code. It is a folder in the clone, `.prism`. PRism first adds it to `.git/info/exclude`, which belongs to the clone and is never committed, and leaves an existing `.prism` in the repository alone. Backup and sync tools can still copy it, and the question that turns it on says so.

**Every note has a fingerprint of what it is about:** the text of the function, the names of the files in the module, or the start of the README. When it no longer matches, the note is stale. A review then says so, does not rely on it, and writes it again.

**A pull request has its own notes.** A note about code that the change adds or alters waits in `.prism/changes/<head>.tsv`. It joins the map once the head, or the same code after a squash, is in the main branch. Otherwise it is deleted after 30 days. A note about code that the change leaves alone goes to the map at once.

**Writing costs no extra step.** The notes go into the one command that checks the citations. A review writes at most ten, only for places the change touches, so the map grows where people work.

**In the editor,** hovering over a function that has a note shows it. **Show Where This Line Belongs** goes from the line up to its function, module and the product, and can ask the AI about just that line.

## What the first trial showed

Two runs on one small change, with Claude Opus 5.5 at medium effort. The first wrote three notes and took 40 seconds and $0.24. The second used them: 33 seconds and $0.12. Part of that saving comes from the provider's cache, because the runs were a minute apart. Both reported the missing test packages and the README.

## Existing graph tools

| Tool | Finding |
| --- | --- |
| [CodeGraph](https://github.com/colbymchenry/codegraph) | MIT. Indexed PRism, 54 files, in 1.1 seconds and listed the right callers of a function. Takes 303 MB, sends usage statistics unless turned off, writes `.codegraph` into the clone without ignoring it, and reads the files that are checked out, not the commit under review |
| [Bevel code-to-knowledge-graph](https://github.com/Bevel-Software/code-to-knowledge-graph) | MPL 2.0, Kotlin on the JVM. Last commit in June 2025. Not tried |

So PRism installs neither. Git and text search find the callers for now. Using a CodeGraph index that is already there is possible later.

## Limits

- Notes are written by a model and can be wrong. A person can delete the folder, but there is no way yet to correct a single note other than editing the file.
- A stale mark means that the text changed, not that the note is wrong. In the editor it is judged by the whole file, in a review by the function.
- Finding functions uses patterns for common languages, not a parser.
- Text from a change could end up in a note and be read in a later review. Notes are short, never hold long tokens, and are marked as data for the model.

## Cards for concepts and language features

A card says what something is, what it solves and what to look for. The cards are a file in the extension, written by hand, so showing one is instant, free and private, and it reads the same every time. A pattern finds the card for a place in a line. It can be wrong, because it does not parse the code.

Only the explanation can say why something matters in one change. It has a part **Worth knowing** for that, with at most four entries, and the card shows the entry next to its general text, marked as written by AI.

Hovers appear only in files under review, because a card on every `&` of a Rust project would be in the way. Everywhere else a person asks for the list.

An entry often has a name that no card has, such as `dict.pop`. It then shows on the line that it cites. In two runs, one on PRism #21 and one on a small change, none of the four entries matched a card by name, so the line matters more than the name.

## The graph

The notes say what things are for. The graph says how they are tied, and no AI writes it. The extension reads every source file at the commit under review from Git, finds functions and calls by patterns, and ties a call to a function when the name, the import and the place leave one choice. Such a link is drawn as a full line. Where only the name fits, the line is dashed, and where several functions fit there is none.

What a file holds is kept under its Git fingerprint, so it cannot go stale: a changed file has another fingerprint. With the map on it is stored in `.prism/code.json`, otherwise only in memory. Reading took 35 to 204 milliseconds on four repositories of up to 2,665 functions.

A language server knows more, but needs the commit checked out and indexed, and reviewers mostly have neither. **Trace Request from Cursor** still uses one.

Between repositories only addresses are matched, such as `/customers/`. A shared package, a message queue or a database table is not.

## What a change across repositories showed

A change that removed a wrapper from an API's answer was explained with two other repositories open, one of which read the wrapper. The first run warned about that repository, but could not find the line that breaks, and said wrongly that the route had no test. The script now shows who uses the result of a matching call, and the tests that call a changed address. With that, a second run named the line in the other repository, the test that would fail, and the order of release.
