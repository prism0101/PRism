import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

// macOS and Git for Windows have Bash as sh, Debian has dash. CI runs these tests with both.
const shell = process.env.PRISM_TEST_SHELL || 'sh'
const script = fileURLToPath(new URL('skills/understand-pr/scripts/read-change.sh', import.meta.url))

function repository(run) {
  const top = mkdtempSync(join(tmpdir(), 'read-'))
  const make = name => {
    const cwd = join(top, name); mkdirSync(cwd)
    const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
    git('init', '-q', '-b', 'main')
    const commit = (files, message = 'c') => {
      for (const [path, text] of Object.entries(files)) { mkdirSync(dirname(join(cwd, path)), { recursive: true }); writeFileSync(join(cwd, path), text) }
      git('add', '.'); git('commit', '-qm', message); return git('rev-parse', 'HEAD')
    }
    const read = (...args) => { const r = spawnSync(shell, [script, ...args], { cwd, encoding: 'utf8' }); assert.equal(r.stderr, ''); return r.stdout }
    return { cwd, git, commit, read }
  }
  try { run(make, top) } finally { rmSync(top, { recursive: true }) }
}
const part = (out, name) => out.split(/^# /m).find(p => p.startsWith(name)) || ''
const filler = n => Array.from({ length: n }, (_, i) => `\tx = ${i}`).join('\n')
const go = body => `package a\n\nfunc First() {\n${filler(60)}\n}\n\nfunc (s *S) Save(id string) error {\n${filler(40)}\n\t${body}\n\treturn nil\n}\n\nfunc Caller() { s.Save("1") }\n`

test('shows the changed function with its line numbers, and not the rest of the file', () => repository(make => {
  const r = make('r'), base = r.commit({ 'a.go': go('old()'), 'README.md': '# Shop\n\n![logo](x)\nSells things.\n', 'a_test.go': 'package a\n' })
  const head = r.commit({ 'a.go': go('new()'), 'a_test.go': 'package a\n\nfunc TestSave(t *testing.T) { Save() }\n', 'docs.md': 'It is never lost.\n', 'go.sum': 'x\n' }, 'Save it\n\nBecause.')
  const out = r.read(base, head)
  assert.match(out, new RegExp(`^Change: base ${base}, head ${head}\ncommit \\w+ by t: Save it\n  Because\\.`))
  assert.match(part(out, 'How the README'), / {2}# Shop\n {2}Sells things\./)
  const code = part(out, 'Changed code')
  assert.match(code, /== a\.go\n/); assert.match(code, /\n {5}66 {2}func \(s \*S\) Save/); assert.match(code, /\n- {3}107 {2}\told\(\)\n\+ {3}107 {2}\tnew\(\)/)
  assert.doesNotMatch(code, /First|x = 5$/m); assert.match(code, /\n {5}\.\.\.\n/)
  assert.match(part(out, 'Changed functions'), /changed a\.go:66 Save\n {4}a\.go:111:func Caller\(\) \{ s\.Save\("1"\) \}\n {4}in tests: a_test\.go:3/)
  assert.match(part(out, 'Gaps'), /PROMISE {2}docs\.md:1/); assert.match(part(out, 'Changed documents'), /\+ {5}1 {2}It is never lost/)
  assert.match(part(out, 'Changed tests'), /\+ {5}3 {2}func TestSave/); assert.match(out, /not shown: go\.sum/); assert.match(out, /-- End, page 1 of 1\./)
  assert.equal(r.git('status', '--short'), '')
  assert.match(r.read('show', head, 'a.go:107', 'a.go:Caller', 'a.go:Nope', 'gone.go:1'), /^a\.go\n {4}66 {2}func[\s\S]* {3}109 {2}\}\na\.go\n {3}111 {2}func Caller.*\nNo function Nope in a\.go/)
}))
test('reads a numbered change from origin, open or merged', () => repository(make => {
  const origin = make('origin'), base = origin.commit({ 'a.py': 'def a():\n    return 1\n' })
  origin.git('switch', '-qc', 'topic'); const head = origin.commit({ 'a.py': 'def a():\n    return 2\n' })
  origin.git('update-ref', 'refs/pull/7/head', head); origin.git('switch', '-q', 'main'); origin.commit({ 'b.py': 'x = 1\n' })
  const clone = make('clone'); clone.git('remote', 'add', 'origin', origin.cwd); clone.git('fetch', '-q', 'origin'); clone.git('remote', 'set-head', 'origin', 'main')
  assert.match(clone.read('pr', '7'), new RegExp(`^Change 7: base ${base}, head ${head}\n`))
  origin.git('merge', '-q', '--no-ff', '-m', "Merge branch 'topic'", 'topic')
  const merged = clone.read('pr', '7')
  assert.match(merged, new RegExp(`^Change 7: base ${base}, head ${head}\n`)); assert.match(merged, /MERGED .*already in origin/)
  assert.match(clone.read('pr', '8'), /Could not fetch 8/); assert.match(clone.read('pr', '--upload-pack=x'), /Give the number/)
}))
test('finds what a change touches in repositories beside it', () => repository((make, top) => {
  const api = make('api'), web = make('web 2'), base = api.commit({ 'a.py': 'x = 1\n' })
  web.commit({ 'c.js': 'fetch(`/customers/${id}`)\nload_customer()\nother()\n' })
  const head = api.commit({ 'a.py': 'x = 1\n@app.get("/customers/{id}")\ndef load_customer():\n    pass\n' })
  const out = part(spawnSync(shell, [script, '-C', api.cwd, '--also', web.cwd, '--also', join(top, 'none'), base, head], { encoding: 'utf8' }).stdout, 'Other repositories')
  assert.match(out, /web 2: 2 lines\n {4}c\.js:1:fetch.*\n {4}c\.js:2:load_customer\(\)\n/); assert.match(out, /none: not a Git repository/)
}))
test('long changes come in pages that join up', () => repository(make => {
  const r = make('r'), base = r.commit({ 'a.py': 'x = 1\n' }), body = Array.from({ length: 900 }, (_, i) => `def f${i}(): return "${'y'.repeat(30)}"`).join('\n')
  const head = r.commit({ 'a.py': body + '\n' }), first = r.read(base, head), count = +/Page 1 of (\d+)/.exec(first)[1]
  assert.ok(count > 1); assert.ok(first.length < 25000)
  const all = Array.from({ length: count }, (_, i) => r.read(base, head, String(i + 1))).join('')
  for (const i of [0, 450, 899]) assert.ok(all.includes(`def f${i}():`), 'f' + i)
  assert.match(r.read(base, head, '99'), /There are \d+ pages/)
}))
test('nothing in a change is run or taken for an option', () => repository(make => {
  const r = make('r'), base = r.commit({ 'a.py': 'x\n', '.gitattributes': '*.py diff=evil\n' })
  r.git('config', 'diff.evil.textconv', 'touch pwned;cat'); r.git('config', 'diff.evil.command', 'touch pwned')
  const head = r.commit({ '-n.py': 'def $(touch pwned)(): pass\ndef ok_name(): pass\n', 'a `touch pwned`.py': 'def ok_name(): return "$(touch pwned)"\n', 'a.py': 'y\n' })
  assert.match(r.read(base, head), /ok_name/)
  assert.equal(r.git('ls-files', '--others'), '')
  for (const args of [[], ['--help', 'x'], ['HEAD'], ['show', 'nope', 'a.py:1']]) assert.equal(spawnSync(shell, [script, ...args], { cwd: r.cwd }).status, 2)
}))

test('names the tests behind an address, and what uses the result in another repository', () => repository(make => {
  const api = make('api'), web = make('web'), py = body => `@app.get("/customers/{id}", ${body})\ndef one(id):\n    return ${body}\n`
  const base = api.commit({ 'main.py': py('a=1'), 'tests/test_api.py': 'def test_one(c):\n    c.get("/customers/1")\n' }), head = api.commit({ 'main.py': py('a=2') })
  web.commit({ 'src/api.js': 'export function getOne(id) {\n  return fetch(`/customers/${id}`)\n}\n', 'src/card.js': "import { getOne } from './api.js'\nexport async function card(id) {\n  const c = await getOne(id)\n  return c.data.name\n}\n", 'src/api.test.js': 'fetch("/customers/1")\n' })
  const out = spawnSync(shell, [script, '-C', api.cwd, '--also', web.cwd, base, head], { encoding: 'utf8' }).stdout
  assert.match(part(out, 'Tests in this repository'), /tests\/test_api\.py:2:/)
  assert.match(part(out, 'Other repositories'), /who uses getOne[\s\S]*src\/card\.js\n[\s\S]*4 {2} {2}return c\.data\.name/); assert.doesNotMatch(part(out, 'Other repositories'), /src\/api\.test\.js\n/)
  assert.equal(web.read('find', 'HEAD', 'card', 'nothing'), 'src/card.js:2:export async function card(id) {\n')
}))
test('finds functions whose opening brace is on its own line, and says when a name is defined twice', () => repository(make => {
  const cpp = x => `template<typename T>\ninline bool read(const T& t, int a)\n{\n    if (${x})\n    {\n        return false;\n    }\n    return true;\n}\n\ninline bool read(int b)\n{\n    return b > 0;\n}\n`
  const r = make('r'), base = r.commit({ 'a.hpp': cpp('!t.ok()') }), head = r.commit({ 'a.hpp': cpp('!check(t)') })
  assert.match(part(r.read(base, head), 'Changed functions'), /^changed a\.hpp:2 read$/m)
  const shown = r.read('show', head, 'a.hpp:read'); assert.match(shown, / 9 {2}\}\n {5}read is also defined at line 11\./); assert.doesNotMatch(r.read('show', head, 'a.hpp:12'), /also defined/)
}))
