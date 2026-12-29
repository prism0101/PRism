# 0013: Review by idea, not by file

**Status: built, on hold.** A short prompt gives nearly the same (see the end). It works in the extension as **PRism: Review a Pull Request**. No reviewer other than its makers has used it, so it should not be released widely until a few have.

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

Those were prototype runs. The built version counts smaller edits, so its numbers are higher. On Prefect it made 6 stops with 3 decisions from 122 edits, and the page was there about 40 seconds after starting. Earlier wording of the instructions gave 6 decisions for the same change, some of them weak.

Folding repeats helps some changes a lot and others not at all. The order and the check are what help every time.

## Not known yet

- Whether a reviewer finishes faster or decides better. No reviewer has tried it.
- Whether the questions are the right ones. The prototype left out a risk with savepoints on Prefect; the built version has it, but as a side note, and answers differ between runs.
- How it does on changes of several thousand lines.

## What would show that it is a gimmick

Watch a few reviewers, each with one unfamiliar change in the usual diff and one in PRism. If they go back to the file list to feel sure, cannot say afterwards what the change does, or do not open it again by themselves the next week, then this is the wrong solution and should be removed.

## A four-line prompt does nearly the same

A reviewer who tried PRism once said that a prompt of three or four lines to Claude gives almost the same. We checked it on two of the changes above, with the same model, no PRism, and read access to Git.

- **Prefect #24498:** the prompt also grouped the change into steps with one question each, found the repeats, the savepoint risk and the shutdown that can hang. It also read the old function and settled a question that PRism had left to the reader. It took 73 seconds instead of about 40.
- **Tokio #8979, for a reader new to Rust:** its language notes were as good as those of our trial, or better. So we did not build language notes into the review.

What is left is the page: the code beside each question, the count that shows nothing was skipped, and the kept answers. That is convenience, and nobody has yet said that it is worth a tool.
