# Does an explanation catch what matters?

Eleven merged or public pull requests, in seven languages, where we know points that a reviewer should see before approving. [cases.json](cases.json) lists each point and why it is true: `ran` means that we saw it happen by running the code, `read` means that we followed it in the source.

| Command | What it does |
| --- | --- |
| `node evals/score.mjs chi-919 answer.md` | Scores an answer you already have. Free |
| `node evals/run.mjs chi-919 hono-3372` | Asks Claude Code for new answers with the skill in this checkout, then scores them. **Every case costs model usage** |

`EVAL_MODEL` and `EVAL_EFFORT` choose the model. The default is Claude Opus 5.5 at medium effort.

```
chi-919          1/2  +stray-bytes  ~test-misses-it  (328/896 words)
```

- `+` the point is in "Before you approve". Only these count in `1/2`.
- `~` it is somewhere else in the answer.
- `-` it is missing.
- The two numbers are the words before the flow and in the whole answer. Format problems follow, if any.

## What a score does not say

- It looks for words in one paragraph. A wrong sentence with the right words counts, so read the answers too.
- Most points were first found by PRism itself. The set shows whether a version loses something it used to catch. It cannot show what every version has missed.
- Answers differ from run to run, and can hold other true points instead. One run of each case shows little; compare several.

To add a case, use a public pull request and check each point in the code before writing it down.
