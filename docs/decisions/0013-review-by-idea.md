# 0013: Review by idea, not by file

**Status: proposed.** There is a prototype in [experiments/review-by-idea](../../experiments/review-by-idea). Nothing in the extension uses it yet.

## The problem

A reviewer told us that PRism explains but does not take the pain out of reviewing. So we reviewed [Prefect #24498](https://github.com/PrefectHQ/prefect/pull/24498) with it: 20 files and 1,076 changed lines of unfamiliar code.

- PRism's points were good. They matched most of what a careful reading found.
- But the change has 111 separate edits, and the explanation pointed at 8 of them. After 1,336 words, all 20 files were still open, in alphabetical order, with no way to tell what was done.
- About 70 of the edits were a few edits repeated across test files. A reader goes through them all, because nothing says that they are the same.

Explaining was not what was missing. Nobody helped the reviewer finish.

## The idea

One window shows one idea at a time, in the order that makes the next one easy. Each stop has a sentence on why, the one question that a person has to decide, and the code that decides it. Repeated edits are folded. At the end, every edit has been in a stop, and the open questions are ready to paste.

- **A script lists and counts the edits and finds the repeats.** No AI takes part in that.
- **The AI puts the edits into stops and words the questions.**
- **The script then checks that every edit is in exactly one stop.** What the AI forgot gets a stop of its own.

## What two trials showed

| Change | Edits | Different edits | Stops | To decide | AI | Left out by the AI |
| --- | --- | --- | --- | --- | --- | --- |
| Prefect #24498 | 111 | 49 | 6 | 4 | 37 s, after a 94 s explanation | none |
| pydantic-ai #19724 | 111 | 108 | 7 | 6 | 43 s, alone | 1, caught by the script |

Folding repeats helps some changes a lot and others not at all. The order and the check are what help every time.

## Not known yet

- Whether a reviewer finishes faster or decides better. No reviewer has tried it.
- Whether the questions are the right ones. On Prefect, the stops left out a risk with savepoints that the explanation had.
- How it does on changes of several thousand lines.
