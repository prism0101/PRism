const {test} = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), path = require('node:path'), {execFileSync} = require('node:child_process')
const map = require('./map'), {where, hover, keepMap} = require('./extension')

const CODE = 'package shop\n\nfunc Save(id string) error {\n\tstore(id)\n\treturn nil\n}\n'
function clone(run) {
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'mapjs-')), git = (...a) => execFileSync('git', a, {cwd:root, encoding:'utf8'}).trim()
  return (async () => { try { git('init', '-q'); fs.mkdirSync(root + '/src'); fs.writeFileSync(root + '/src/a.go', CODE); await run(root, git) } finally { fs.rmSync(root, {recursive:true}) } })()
}
const blob = map.blobOf(CODE)
const note = (root, kind, place, text, file = 'map.tsv', by = '.') => fs.appendFileSync(path.join(root, '.prism', file), [kind, place, 'f'.repeat(40), 'abcdefabcdef', '2026-12-28', by, text].join('\t') + '\n')
function editor(root, line = 3, text = CODE) {
  const uri = p => ({path:p, fsPath:p, scheme:'file'}), lines = text.split('\n'), v = {shown:[]}
  const doc = {uri:uri(root + '/src/a.go'), getText:r => r ? r.word : text, lineAt:n => ({text:lines[n], range:{start:n}}), getWordRangeAtPosition:p => ({word:p.word})}
  Object.assign(v, {doc, Selection:class{constructor(a){this.at=a}}, Uri:{parse:u=>u, file:uri}, Hover:class{constructor(t){this.t=t}}, MarkdownString:class{value='';appendText(t){this.value+=t}appendMarkdown(t){this.value+=t}},
    workspace:{isTrusted:true, workspaceFolders:[{uri:uri(root), name:'shop'}]}, commands:{executeCommand:async () => v.symbols},
    extensions:{getExtension:id => id === 'vscode.git' ? {exports:{getAPI:() => ({repositories:[{rootUri:uri(root), state:{}}], getRepository:() => ({rootUri:uri(root), getObjectDetails:async () => { if (!v.tracked) throw Error() }})})}} : v.claude && id === 'anthropic.claude-code' ? {} : undefined},
    env:{uriScheme:'vscode', openExternal:async u => { v.url = u; return true }, clipboard:{writeText:async t => { v.copied = t }}},
    window:{activeTextEditor:{document:doc, selection:{active:{line}, end:{line}}, revealRange(){}}, showInformationMessage:async (m, o, b) => { v.shown.push(m); return b && v.agree ? b : undefined }, showQuickPick:async (items, o) => { v.items = items; v.title = o.title; return items[v.pick] }}})
  return v
}

test('the fingerprint of a file is the one Git uses', () => clone((root, git) => {
  assert.equal(blob, git('hash-object', 'src/a.go')); assert.equal(map.blobOf(CODE.replace(/\n/g, '\r\n')), blob)
}))
test('turning the map on asks first, and Git ignores it', () => clone(async (root, git) => {
  let v = editor(root); await keepMap(v); assert.equal(map.isOn(root), false)
  v.agree = true; v.tracked = true; await keepMap(v); assert.match(v.shown.at(-1), /already part/); assert.equal(map.isOn(root), false)
  v.tracked = false; fs.appendFileSync(root + '/.git/info/exclude', 'mine'); await keepMap(v); assert.match(v.shown.at(-1), /is on/)
  map.turnOn(root); assert.deepEqual(fs.readFileSync(root + '/.git/info/exclude', 'utf8').split('\n').slice(-3), ['mine', '/.prism/', ''])
  assert.equal(git('status', '--short', '-uall'), '?? src/a.go')
}))
test('works in a worktree, where .git is a file', () => clone((root, git) => {
  git('add', '.'); git('-c', 'user.name=t', '-c', 'user.email=t@e.x', 'commit', '-qm', 'c'); const tree = root + '-tree'; git('worktree', 'add', '-q', tree)
  try { map.turnOn(tree); assert.equal(execFileSync('git', ['status', '--short'], {cwd:tree, encoding:'utf8'}), '') } finally { fs.rmSync(tree, {recursive:true}) }
}))
test('goes from a line up to its function, module and product, and says what is stale', () => clone(async root => {
  let v = editor(root); await where(v); assert.deepEqual(v.items.map(i => i.label), ['$(comment) Explain line 4', '$(symbol-function) Save', '$(package) src', '$(home) What the product does']); assert.match(v.items[1].detail, /Turn the map on/)
  map.turnOn(root); note(root, 'product', '.', 'Sells things. | For shops.'); note(root, 'module', 'src', 'The shop.'); note(root, 'function', 'src/a.go:Save', 'Stores an order.', 'map.tsv', blob)
  await where(v); assert.deepEqual(v.items.slice(1).map(i => i.detail), ['Stores an order.', 'The shop.', 'Sells things. · For shops.']); assert.match(v.items[1].description, /written by AI · 2026-12-28 · matches this file/)
  v = editor(root, 3, CODE + '\n'); await where(v); assert.match(v.items[1].description, /this file has changed since/)
  v = editor(root); v.symbols = [{name:'(*Shop).Save', kind:11, range:{start:{line:2}, end:{line:5}}, selectionRange:{start:{line:2}}}]; v.pick = 0; v.claude = true; await where(v)
  assert.match(decodeURIComponent(v.url), /Explain src\/a\.go:4 in the function Save\./); assert.equal(v.copied, undefined)
  v.pick = 3; await where(v); assert.equal(v.shown.at(-1), 'What the product does'); v.pick = 0
  v.claude = false; await where(v); assert.match(v.copied, /do not judge the change/)
}))
test('a hover appears only on names that have a note', () => clone(root => {
  const v = editor(root), at = word => hover(v).provideHover(v.doc, {word})
  assert.equal(at('Save'), undefined); map.turnOn(root); assert.equal(at('Save'), undefined)
  note(root, 'module', 'src', 'The shop.'); note(root, 'function', 'src/a.go:Save', 'Stores <b>an</b> order.', 'map.tsv', blob); note(root, 'function', 'src/b.go:load', 'x'); note(root, 'function', 'src/c.go:load', 'y')
  note(root, 'function', 'src/a.go:Save', 'New way.', 'changes/' + 'a'.repeat(40) + '.tsv', blob); note(root, 'function', 'src/z.go:Z', 'no', 'changes/evil.tsv')
  assert.match(at('Save').t.value, /^New way\.[\s\S]*Part of[\s\S]*src: The shop\.[\s\S]*from a change that is not merged/)
  assert.equal(at('store'), undefined); assert.equal(at('load'), undefined); assert.equal(at('Z'), undefined)
}))
