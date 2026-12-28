const {test} = require('node:test'), assert = require('node:assert/strict')
const {remarks} = require('./reader'), {start, stop, hide, moved, calm, current} = require('./remarks')

const ANSWER = `## In one line
Saves once.

## Before you approve
1. 🔴 **Fix: It saves twice.** The call at src/a.js:3 runs again ([a.js:2 at base](src/a.js#L2)). See src/b.js:1.
2. 🟡 **Ask: Is this meant?** On main (\`abc\`), src/c.js:9 is gone.
Promises: "once": **kept** src/d.js:4.
Tests: none.

## Each changed function
**\`save\`** \`src/a.js:2\`: \`save\` keeps one order.

- **Returns** a number (src/a.js:3), always.
- **load** ([a.js:1](src/a.js#L1)): loads one order.

Commit: aaaaaaa`
const AFTER = 'load()\nsave()\nagain()\n', BEFORE = 'load()\nold()\n'
const content = async (ref, path) => path === 'src/a.js' ? {head:AFTER, base:BEFORE}[ref] : undefined

function editor(...docs) {
  const opened = [], v = {threads:[], docs:docs.map(([scheme, path, text]) => ({uri:{scheme, path, toString:() => scheme + path}, getText:() => text, lineCount:text.split('\n').length}))}
  return Object.assign(v, {Range:class{constructor(l){this.line = l}}, MarkdownString:class{constructor(t){this.value = t}}, CommentMode:{Preview:1}, CommentThreadCollapsibleState:{Collapsed:0, Expanded:1},
    workspace:{textDocuments:v.docs, onDidOpenTextDocument:f => { opened.push(f); return {dispose(){}} }, onDidCloseTextDocument:() => ({dispose(){}})}, open:doc => Promise.all(opened.map(f => f(doc))),
    comments:{createCommentController:() => ({dispose(){ v.gone = true }, createCommentThread:(uri, range, comments) => { const t = {uri, range, comments, dispose(){ v.threads = v.threads.filter(x => x !== t) }}; v.threads.push(t); return t }})}})
}
const seen = v => v.threads.map(t => [t.uri.scheme, t.range.line + 1, t.label, t.collapsibleState])
const about = {commit:'head', base:'base'}

test('points and functions are taken from an answer with their lines', () => {
  assert.deepEqual(remarks(ANSWER).map(r => [r.point ?? r.name, r.kind, r.title || r.body, r.places.map(p => p.path + ':' + p.line)]), [
    [1, 'fix', 'It saves twice.', ['src/a.js:3', 'src/b.js:1']], ['save', '', '`save` keeps one order.', ['src/a.js:2']], ['load', '', 'loads one order.', ['src/a.js:1']]])
})
test('they show in the checked-out file and on the right side of a diff, once', async () => {
  const v = editor(['file', '/w/src/a.js', AFTER], ['git', '/w/src/a.js', BEFORE], ['pr', '/src/a.js', AFTER.replace(/\n/g, '\r\n')], ['output', '/src/a.js', AFTER], ['file', '/w/other/src/ba.js', AFTER])
  assert.equal(start(v, ANSWER, about, content), 1); await current().ready
  assert.deepEqual(seen(v), [['file', 3, 'Point 1 of 1', 1], ['file', 2, 'save', 0], ['file', 1, 'load', 0], ['pr', 3, 'Point 1 of 1', 1], ['pr', 2, 'save', 0], ['pr', 1, 'load', 0]])
  assert.ok(v.threads.every(t => t.canReply === false)); assert.match(v.threads[0].comments[0].label, /only you see this/)
  await v.open(v.docs[0]); assert.equal(v.threads.length, 6)
  hide(v.threads[0]); assert.equal(v.threads.length, 4); stop(); assert.ok(v.gone)
})
test('in an edited file a point follows its line, or stays away', async () => {
  const v = editor(['file', '/w/src/a.js', 'x\ny\n' + AFTER.replace('save()', 'save(1)')]); start(v, ANSWER, about, content); await current().ready
  assert.deepEqual(seen(v), [['file', 5, 'Point 1 of 1', 1], ['file', 3, 'load', 0]]); stop()
  assert.equal(moved(2, ['a', '}'], ['}', 'a']), undefined); assert.equal(moved(9, ['a'], ['a']), undefined)
})
test('text from the answer cannot bring in a picture, a link or HTML', () => {
  const t = calm('![x](https://e.x/p.png) [go](command:evil) <img src=x> https://e.x www.e.x `a`')
  assert.doesNotMatch(t, /\]\(|(?<!\\)<|https:\/\/|command:|www\.e/); assert.match(t, /^x go /)
})
