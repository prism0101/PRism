const {test} = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), {execFileSync} = require('node:child_process')
const {parse, defines, graphOf, elsewhere} = require('./graph'), {render, columns} = require('./graphview'), {seeGraph} = require('./extension')

async function repos(run) {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), 'graph-')), make = name => {
    const root = path.join(top, name); fs.mkdirSync(root)
    const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@e.x', ...a], {cwd:root, encoding:'utf8'}).trim(); git('init', '-q', '-b', 'main')
    return {root, name, git, save(files) { for (const [f, text] of Object.entries(files)) { const p = path.join(root, f); if (text === null) fs.rmSync(p); else { fs.mkdirSync(path.dirname(p), {recursive:true}); fs.writeFileSync(p, text) } } git('add', '-A'); git('commit', '-qm', 'c'); return git('rev-parse', 'HEAD') }}
  }
  try { await run(make, top) } finally { fs.rmSync(top, {recursive:true, force:true}) }
}
const API = `from app import db

@app.get("/customers")
def list_all():
    return db.load()

def helper(x):
    """calls load() in prose"""
    return x
`
const DB = 'def load():\n    return fetch()\n\ndef fetch():\n    return []\n\ndef old():\n    return 1\n'
const NEW = API + '\n@app.get("/customers/{id}")\ndef one(id: int):\n    return helper(db.fetch())\n'

test('functions and calls are found in each language, and prose and strings are not calls', () => {
  for (const [file, line, name] of [['a.go', 'func (s *Shop) Save(id string) error {', 'Save'], ['a.py', '    async def run(self):', 'run'], ['a.rs', '    pub(crate) async fn poll(&mut self) {', 'poll'], ['a.ts', 'export const add = async (a: number) => {', 'add'], ['a.ts', '  private async save(id: string): Promise<void> {', 'save'], ['a.js', '  if (x) {'], ['a.js', 'const x = foo(1)'], ['a.java', '  public static int count(String s) {', 'count'], ['a.java', '    return count(s);'], ['a.cpp', 'int main(int argc) {', 'main']])
    assert.equal(defines(line, {go:'go', py:'py', rs:'rs', ts:'js', js:'js', java:'java', cpp:'c'}[file.slice(2)]), name, line)
  const p = parse(NEW, 'app/main.py')
  assert.deepEqual(p.defs, [['list_all', 4, 5], ['helper', 7, 9], ['one', 12, 13]])
  assert.deepEqual(p.calls.filter(c => c[0] >= 0), [[0, 'load', 'db', 5], [2, 'helper', '', 13], [2, 'fetch', 'db', 13]])
  assert.deepEqual(parse('function a() {\n  b("c()") // d()\n}\nconst e = () => f()\ng()\n', 'a.js'), {defs:[['a', 1, 3], ['e', 4, 4]], calls:[[0, 'b', '', 2], [1, 'f', '', 4], [-1, 'g', '', 5]], imports:[]})
})
test('a change is found with its callers, what it removed, its tests and other repositories', () => repos(async make => {
  const api = make('api'), web = make('web'), base = api.save({'app/main.py':API, 'app/db.py':DB, 'app/job.py':'from app import db\ndef nightly():\n    return db.old()\n'})
  const head = api.save({'app/main.py':NEW, 'app/db.py':DB.replace(/\ndef old[\s\S]*/, ''), 'tests/test_api.py':'def test_one(client):\n    client.get("/customers/1")\n'})
  web.save({'src/api.js':'export const one = id => fetch(`/customers/${id}`)\n', 'README.md':'/customers/', 'src/api.test.js':'"/customers/2"'})
  const g = await graphOf(api.root, {base, head}), node = name => g.nodes.find(n => n.name === name), ties = g.links.map(l => g.nodes[l.from].name + '>' + g.nodes[l.to].name + (l.sure ? '' : '?'))
  assert.equal(node('one').how, 'new'); assert.equal(node('old').how, 'removed'); assert.equal(node('list_all').how, undefined); assert.equal(node('helper').how, undefined)
  assert.deepEqual(ties.sort(), ['list_all>load', 'load>fetch', 'nightly>old?', 'one>fetch', 'one>helper'])
  const found = await elsewhere(g, [{name:'web', root:web.root}])
  assert.deepEqual(found.map(f => [f.repo, f.file, f.line]), [['web', 'src/api.js', 1]])
  const {html, opens} = render(g, {title:'<b>x', repo:'api', found, nonce:'n', notes:[{kind:'function', place:'app/main.py:one', text:'Gives <i>one</i>.'}]})
  assert.match(html, /✓ by address/); assert.match(html, /used in <b>1<\/b> other repository/); assert.ok(!/<b>x|<i>one/.test(html)); assert.match(html, /written by AI/); assert.match(html, /It has the text \/customers\/, found/)
  assert.ok(opens.some(o => o.path === 'web/src/api.js')); assert.ok(opens.some(o => o.path === 'app/db.py' && o.old))
  assert.match(render(await graphOf(api.root, {head}), {repo:'api', whole:true}).html, />6 functions</)
}))
test('what was read is kept in the map only when it is on, and a damaged file does no harm', () => repos(async make => {
  const r = make('r'), head = r.save({'a.py':'def zed():\n    return why()\ndef why():\n    return 1\n'}), file = path.join(r.root, '.prism', 'code.json')
  await graphOf(r.root, {head, keep:true}); assert.ok(!fs.existsSync(path.dirname(file)))
  fs.mkdirSync(path.dirname(file)); fs.writeFileSync(file, '{"version":1,"files":{"x":{"defs":3}}'); const other = r.save({'a.py':'def zed():\n    return why()\ndef why():\n    return 2\n'})
  const g = await graphOf(r.root, {head:other, keep:true}); assert.equal(g.links.length, 1); assert.equal(Object.keys(JSON.parse(fs.readFileSync(file, 'utf8')).files).length, 1)
}))
test('loops and an empty change still draw', () => {
  const level = columns([1, 2, 3], [{from:1, to:2}, {from:2, to:3}, {from:3, to:1}]); assert.deepEqual([...level.values()].sort(), [0, 1, 2])
  assert.match(render({nodes:[], links:[], routes:[]}, {repo:'r'}).html, /No function was changed[\s\S]*No code that PRism can read/)
})
test('the command draws the current branch, and opens lines only by number', () => repos(async make => {
  const r = make('api'), base = r.save({'app/main.py':API, 'app/db.py':DB}); r.git('checkout', '-qb', 'topic'); const head = r.save({'app/main.py':NEW}); let page, items
  const uri = p => ({path:p, fsPath:p, scheme:'file'}), repo = {rootUri:uri(r.root), state:{HEAD:{name:'topic', commit:head}, remotes:[]}, getCommit:async () => { throw Error() }, getObjectDetails:async () => ({})}, opened = []
  const v = {Uri:{file:uri, joinPath:(u, p) => uri(u.path + '/' + p)}, ViewColumn:{Active:-1, One:1, Two:2}, ProgressLocation:{Window:10}, workspace:{isTrusted:true, workspaceFolders:[{uri:uri(r.root), name:'api'}], openTextDocument:async u => { opened.push(u.path); return {lineCount:20, lineAt:() => ({range:{}})} }}, extensions:{getExtension:() => ({exports:{getAPI:() => ({git:{path:'git'}, repositories:[repo], getRepository:() => repo, toGitUri:u => u})}})},
    window:{showQuickPick:async list => { items = list; return list.find(i => i.label === 'The current branch') }, showInformationMessage:async m => { throw Error(m) }, withProgress:(_, f) => f(), showTextDocument:async () => {}, setStatusBarMessage() {}, createWebviewPanel:() => page = {viewColumn:1, webview:{onDidReceiveMessage:f => { page.send = f }}}}}
  await seeGraph(v); assert.deepEqual(items.map(i => i.label), ['A pull request or branch…', 'The current branch', 'The whole repository'])
  assert.match(page.webview.html, /<b class="new">1<\/b> new/); await page.send({open:0}); await page.send({open:'0'}); await page.send({open:999}); assert.equal(opened.length, 1); assert.ok(base)
}))
