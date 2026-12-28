const {test} = require('node:test'), assert = require('node:assert/strict')
const cards = require('./cards'), {render, knowing} = require('./reader'), {onScreen, cardHover, read} = require('./extension')

test('the most exact card for a place in a line, and none for ordinary code', () => {
  const at = (line, word, id) => cards.at(line, line.indexOf(word), id)?.card.title
  for (const [line, word, id, title] of [
    ['\ts.mu.Lock()', 'Lock', 'go', 'Mutex'], ['type Store interface {', 'interface', 'go', 'Go interface'], ['interface Store {', 'interface', 'typescript', 'TypeScript interface'],
    ['go func() {', 'go', 'go', 'Goroutine'], ['let x = foo.bar(&self)?;', '?', 'rust', 'Question mark'], ['let x = foo.bar(&self)?;', '&self', 'rust', 'Borrow'],
    ['db.execute("SELECT * FROM c WHERE id = ?", (x,))', '?', 'python', 'Bound parameter'], ['def f(a, **kw):', '**kw', 'python', 'Star arguments'], ['void f(const T& x)', '&', 'cpp', 'Reference'],
    ['a := x & y', '&', 'go'], ['if (a && b)', '&&', 'cpp'], ['x = a ** b', '**', 'python'], ['return x', 'return', 'python'], ['interface Store {', 'interface', 'plaintext']]) assert.equal(at(line, word, id), title, line)
})
test('a name in an explanation finds its card, in the right language only', () => {
  const t = (name, id) => cards.named(name, id)?.title
  assert.deepEqual(['mutexes', 'caches', 'TTL', 'Database transactions', 'presigned URL'].map(n => t(n)), ['Mutex', 'Cache', 'Cache', 'Transaction', 'Presigned URL'])
  assert.equal(t('interface', 'go'), 'Go interface'); assert.equal(t('interface', 'java'), 'Java interface')
  for (const n of ['channel', 'HTTP method', 'array index', '']) assert.equal(t(n, 'python'), undefined, n)
  assert.equal(cards.languageOf('a/b.tsx'), 'typescript'); assert.equal(cards.languageOf('constructor'), undefined)
})
test('every card is complete, and no pattern is slow on a long line', () => {
  const long = ['a'.repeat(2000), '('.repeat(2000), 'x | '.repeat(500), "'a ".repeat(660), '[for in '.repeat(250)], start = Date.now()
  for (const id of Object.keys(cards.LANGUAGES)) {
    const l = cards.language(id); assert.ok(l.shape.length < 480, id)
    for (const c of [...l.cards, ...cards.concepts]) assert.ok(c.title && c.what && c.solves && c.where instanceof RegExp && !c.where.global, c.title)
    for (const s of long) { cards.at(s, 5, id); cards.inLines([s], id) }
  }
  assert.ok(Date.now() - start < 3000)
})

const ANSWER = `## In one line
Locks it. (src/a.go:2)

## Worth knowing

- **Mutex** (src/a.go:2): Without it, two savers <img src=x> mix up.
- **Quux** ([a.go:3](src/a.go#L3)): Odd.

## Why it was done this way
A guess.`
test('the reading view adds the card to what the answer says', () => {
  assert.deepEqual(knowing(ANSWER).map(k => [k.name, k.why]), [['Mutex', 'Without it, two savers <img src=x> mix up.'], ['Quux', 'Odd.']])
  const {html, cites} = render(ANSWER)
  assert.match(html, /<summary><b>Mutex<\/b><\/summary>.*A lock that only one.*<b>Solves:<\/b>/); assert.ok(!html.includes('<img')); assert.equal(cites.filter(c => c.path === 'src/a.go').length, 3)
  assert.match(render('## Worth knowing\nJust text.').html, /<h2>Worth knowing<\/h2><p>Just text/)
})

function editor(lines, scheme = 'file', languageId = 'go') {
  const uri = p => ({path:p, fsPath:p, scheme}), root = '/r', v = {shown:[]}
  const doc = {uri:uri('/r/src/a.go'), languageId, lineCount:lines.length, lineAt:n => ({text:lines[n], range:{start:n}}), getText:() => lines.join('\n')}
  const repo = {rootUri:uri(root), state:{remotes:[]}, getCommit:async () => { throw Error() }, getObjectDetails:async () => { throw Error() }}
  return Object.assign(v, {doc, Selection:class{isEmpty=true}, Range:class{constructor(...a){this.a = a}}, Hover:class{constructor(t, r){this.t = t; this.r = r}}, MarkdownString:class{value='';appendText(t){this.value += t}appendMarkdown(t){this.value += t}}, ViewColumn:{}, Uri:{parse:u=>u, file:uri},
    workspace:{isTrusted:true, workspaceFolders:[{uri:uri(root), name:'r'}], getWorkspaceFolder:() => ({uri:uri(root)})}, extensions:{getExtension:id => id === 'vscode.git' ? {exports:{getAPI:() => ({repositories:[repo], getRepository:() => repo})}} : undefined},
    env:{clipboard:{readText:async () => ANSWER, writeText:async t => { v.copied = t }}},
    window:{activeTextEditor:{document:doc, selection:{isEmpty:true}, visibleRanges:[{start:{line:0}, end:{line:lines.length}}], revealRange(){}}, createWebviewPanel:() => ({webview:{onDidReceiveMessage(){}}}),
      showInformationMessage:async (m, o, ...b) => { v.shown.push([m, o?.detail, ...b]); return v.click }, showQuickPick:async items => { v.items = items; return items[v.pick] }}})
}
test('hovers stay quiet until a file is under review', async () => {
  const lines = ['package a', '\ts.mu.Lock()'], at = {line:1, character:7}, v = editor(lines)
  assert.equal(cardHover(v).provideHover(v.doc, at), undefined)
  assert.match(cardHover(v).provideHover(editor(lines, 'git').doc, at).t.value, /^\*\*Mutex\*\*[\s\S]*Look for/)
  await read(v)
  const h = cardHover(v).provideHover(v.doc, at)
  assert.match(h.t.value, /In this change\*\* \*\(written by AI\)\*: Without it, two savers/); assert.deepEqual(h.r.a, [1, 6, 1, 12])
  assert.equal(cardHover(v).provideHover(v.doc, {line:0, character:2}), undefined)
  const more = editor([...lines, '\tquux(1)'])
  assert.match(cardHover(more).provideHover(more.doc, {line:2, character:2}).t.value, /^\*\*Quux\*\*[\s\S]*In this change[\s\S]*Odd\./)
})
test('the list shows what is on the screen, and asks an AI only when told to', async () => {
  const v = editor(['go run()', 'defer close()', 'x := 1']); v.pick = 0
  await onScreen(v)
  assert.deepEqual(v.items.map(i => i.label), ['Goroutine', 'defer', '$(book) How Go is structured'])
  assert.match(v.shown[0][1], /side by side\.\n\nLook for: Who waits/); assert.equal(v.shown[0][2], 'Ask why it is used here'); assert.equal(v.copied, undefined)
  v.click = 'Ask why it is used here'; await onScreen(v); assert.match(v.copied, /^In src\/a\.go:1, why is this used: Goroutine\?/)
  v.pick = 2; await onScreen(v); assert.match(v.shown.at(-1)[1], /set of packages/)
  const none = editor(['hello'], 'file', 'plaintext'); await onScreen(none); assert.match(none.shown[0][0], /no card/)
})
