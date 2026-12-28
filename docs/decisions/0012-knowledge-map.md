# 0012 — A local map of the repository

**Status: proposed.** Nothing on this page is built.

A reviewer asked for one living map per repository instead of starting from nothing at every pull request, for lines that lead up to their function, module and product purpose, and for short explanations of concepts and language features on demand.

## Proposal

**Three roles.** The map is the memory. VS Code shows it. The AI only explains, and never gives a verdict.

**One map per repository,** in `.prism/map.json` inside the clone. PRism adds the folder to `.git/info/exclude`, which belongs to the clone and is never committed, so `.gitignore` stays untouched.

| Level | Comes from | Marked |
| --- | --- | --- |
| Product and capabilities | README and documents, worded by the AI | inferred |
| Module | Folders, and one sentence by the AI | inferred |
| Function, with its callers | Git and text search, or an existing graph tool | from code |
| Line | Not stored. Explained when asked | - |

**Every entry has its source,** the commit it was read at and a hash of the code it is about. When the hash no longer matches, the entry is stale: it is shown as such and written again the next time it is needed, not all at once.

**A pull request gets an overlay.** It holds only what the change adds or alters, in `.prism/changes/<head>.json`. A review reads the map with the overlay on top. When Git shows that the head is in the main branch, the overlay is folded in. Otherwise it is deleted after 30 days. The map itself never learns from a change that is not merged.

**Teaching on demand.** Hovering over a name in VS Code shows what is stored about it. For a concept such as a mutex, or a language feature such as a Go interface, it shows a gist of a few lines: what it is, what it solves, and why it matters in this change. PRism brings general cards for common ones. The part about this change comes from the explanation.

## Existing graph tools

| Tool | Finding |
| --- | --- |
| [CodeGraph](https://github.com/colbymchenry/codegraph) | MIT. Indexed PRism, 54 files, in 1.1 seconds and listed the right callers of a function. Takes 303 MB, sends usage statistics unless turned off, writes `.codegraph` into the clone without ignoring it, and reads the files that are checked out, not the commit under review |
| [Bevel code-to-knowledge-graph](https://github.com/Bevel-Software/code-to-knowledge-graph) | MPL 2.0, Kotlin on the JVM. Last commit in June 2025. Not tried |

So PRism would use a CodeGraph index that is already there for callers, and never install one. Without it, Git and text search do, as now. The work goes into the teaching layer.

## Open questions

- PRism only reads today. A map means writing one ignored folder. Is that acceptable, and should it be asked once?
- Who writes the inferred entries: the AI at the end of a review, which adds tokens to each one, or a separate command that a person starts once?
- A map of private code is private code. It stays in the clone, but backup tools copy it.

## Order

1. The map with product, modules and functions, stale marks, and the product summary taken from it instead of written each time.
2. The overlay, folded in after a merge.
3. Hovers and going up from a line to its function, module and purpose.
4. Concept and language cards.
