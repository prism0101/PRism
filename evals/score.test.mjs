import assert from 'node:assert/strict'
import test from 'node:test'
import { cases, score } from './score.mjs'

const head = 'a'.repeat(40)
const one = { head, points: [{ id: 'bytes', words: ['gzip', 'bytes'] }, { id: 'late', words: ['later'] }], wrong: [{ id: 'same', words: ['same', 'before and after'] }] }
const answer = `**In one line:** Closes it.

## Before you approve

1. **Closing an unused gzip writer adds bytes.** See it.
2. The answer is the same before and after.

## The flow
\`\`\`
1 close  a.go:1
\`\`\`
The effect shows later.
Commit: ${head}
- **A.** One?
- **B.** Two?
- **C.** Three?`

test('a point counts where the reader finds it', () => {
  const s = score(one, answer)
  assert.deepEqual(s.points, [{ id: 'bytes', first: true, found: true }, { id: 'late', first: false, found: true }])
  assert.deepEqual([s.wrong, s.format], [['same'], []])
})
test('words spread over the answer do not make a point', () => {
  assert.equal(score(one, 'It uses gzip.\n\nIt writes bytes.').points[0].found, false)
})
test('format problems are named', () => {
  assert.deepEqual(score(one, 'Hello\n```\n' + 'x'.repeat(90) + '\n```').format, ['starts with one line', 'decision before the flow', 'names the commit', 'three questions', 'fits a terminal'])
})
test('every case names full commits and has points with a reason', () => {
  for (const [name, c] of Object.entries(cases)) {
    assert.match(c.repo, /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/, name)
    for (const id of [c.base, c.head]) assert.match(id, /^[0-9a-f]{40}$/, name)
    assert.ok(c.points.length > 1, name)
    for (const p of c.points) { assert.ok(['ran', 'read'].includes(p.known) && p.why.endsWith('.') && p.words.length, name + ' ' + p.id); p.words.forEach(w => new RegExp(w)) }
  }
})
