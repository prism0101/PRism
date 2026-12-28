import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

// macOS and Git for Windows have Bash as sh, Debian has dash. CI runs these tests with both.
const shell = process.env.PRISM_TEST_SHELL || 'sh'
const scripts = fileURLToPath(new URL('skills/understand-pr/scripts/', import.meta.url))
const py = (a, b) => `def load(id):\n    return ${a}\n\n\ndef save(x):\n    return ${b}\n`

function clone(run) {
  const cwd = mkdtempSync(join(tmpdir(), 'map-'))
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  const commit = files => { for (const [p, t] of Object.entries(files)) { git('ls-files'); execFileSync('mkdir', ['-p', join(cwd, p, '..')]); writeFileSync(join(cwd, p), t) } git('add', '.'); git('commit', '-qm', 'c'); return git('rev-parse', 'HEAD') }
  const sh = (name, args, input = '') => { const r = spawnSync(shell, [scripts + name, ...args], { cwd, input, encoding: 'utf8' }); assert.equal(r.stderr, ''); return r.stdout }
  const main = id => git('update-ref', 'refs/remotes/origin/main', id)
  try { git('init', '-q', '-b', 'main'); run({ cwd, git, commit, main, map: (...a) => sh('map.sh', a), save: (h, b, notes) => sh('check-citations.sh', [h, b], notes), read: (...a) => sh('read-change.sh', a) }) } finally { rmSync(cwd, { recursive: true }) }
}
const NOTES = 'note product . Sells things. | For shops.\nnote module src The shop itself.\nnote function src/a.py:load Finds one order.\nnote function src/a.py:save Stores one order.\n'

test('nothing is written until a person turns the map on, and Git never sees it', () => clone(r => {
  const base = r.commit({ 'README.md': '# Shop\n', 'src/a.py': py(1, 1) }), head = r.commit({ 'src/a.py': py(1, 2) })
  r.save(head, base, NOTES); assert.equal(existsSync(join(r.cwd, '.prism')), false)
  assert.doesNotMatch(r.read(base, head), /What the map/)
  assert.match(r.map('start'), /The map is on/); r.map('start')
  assert.equal(readFileSync(join(r.cwd, '.git/info/exclude'), 'utf8').match(/^\/\.prism\/$/gm).length, 1)
  assert.match(r.save(head, base, NOTES), /Map: 3 notes saved, 1 wait until this change is merged\./)
  assert.equal(r.git('status', '--short'), ''); r.git('add', '-A'); assert.equal(r.git('status', '--short'), '')
  assert.match(r.map('forget'), /deleted/); assert.equal(existsSync(join(r.cwd, '.prism')), false)
}))
test('a review reads what is known, marks what is stale, and asks for the rest', () => clone(r => {
  const base = r.commit({ 'README.md': '# Shop\n', 'src/a.py': py(1, 1) }); r.main(base)
  const head = r.commit({ 'src/a.py': py(1, 2) }); r.map('start')
  const first = r.read(base, head)
  assert.match(first, /How the README begins\n {2}# Shop/); assert.match(first, /Notes to write.*\n {2}note product \. \.\.\.\n {2}note module src \.\.\.\n {2}note function src\/a\.py:save \.\.\.\n/)
  r.save(base, base, NOTES)
  const second = r.read(base, head)
  assert.doesNotMatch(second, /How the README/); assert.match(second, /product \. \[up to date\] Sells things\. \| For shops\./)
  assert.match(second, /function src\/a\.py:save \[before this change\] Stores one order\./); assert.match(second, /Notes to write.*\n {2}note function src\/a\.py:save \.\.\.\n\n/)
  const later = r.commit({ 'src/a.py': py(1, 3) }), last = r.commit({ 'src/a.py': py(1, 4) })
  assert.match(r.read(later, last), /src\/a\.py:save \[STALE, the code has changed since\]/)
}))
test('notes about a change join the map only once the same code is in the main branch', () => clone(r => {
  const base = r.commit({ 'README.md': '# Shop\n', 'src/a.py': py(1, 1) }); r.main(base); r.map('start')
  r.git('switch', '-qc', 'topic'); const head = r.commit({ 'src/a.py': py(1, 2) })
  r.save(head, base, 'note function src/a.py:save New way to store.\n')
  r.map('fold'); assert.match(r.map('list'), /still empty[\s\S]*1 more notes wait/)
  r.git('switch', '-q', 'main'); const squashed = r.commit({ 'src/a.py': py(5, 2) }); r.main(squashed)
  r.map('fold'); assert.match(r.map('list'), /function src\/a\.py:save\n {4}New way to store\./); assert.deepEqual(readdirSync(join(r.cwd, '.prism/changes')), [])
  r.save(head, base, 'note function src/a.py:load Old one.\n'); r.save(squashed, squashed, 'note function src/a.py:load Current one.\n'); r.save(head, base, 'note function src/a.py:load Old one.\n')
  assert.match(r.map('list'), /src\/a\.py:load\n {4}Current one\./)
  r.git('switch', '-qc', 'never'); const lost = r.commit({ 'src/a.py': py(5, 9) }); r.save(lost, squashed, 'note function src/a.py:save Thrown away.\n')
  const file = join(r.cwd, '.prism/changes', lost + '.tsv'), old = Date.now() / 1000 - 40 * 86400
  r.map('fold'); assert.ok(existsSync(file)); utimesSync(file, old, old); r.map('fold'); assert.ok(!existsSync(file)); assert.doesNotMatch(r.map('list'), /Thrown/)
}))
test('keeps no secrets, nothing about places that do not exist, and no broken lines', () => clone(r => {
  const base = r.commit({ 'src/a.py': py(1, 1) }); r.map('start')
  const said = r.save(base, base, 'note function src/a.py:gone x\nnote function ../../etc/passwd:root x\nnote person me x\nnote function src/a.py:load key abcdefghijklmnopqrstuvwxyz0123456789ABCD\nnote function src/a.py:save a\tb $(touch pwned) `touch pwned` \u0007 ' + 'z '.repeat(300) + '\n')
  assert.match(said, /no such place: function src\/a\.py:gone/); assert.match(said, /no such place: function \.\.\//); assert.match(said, /unknown kind: person/); assert.match(said, /something like a key/)
  const lines = readFileSync(join(r.cwd, '.prism/map.tsv'), 'utf8').trim().split('\n')
  assert.equal(lines.length, 1); assert.equal(lines[0].split('\t').length, 7); assert.match(lines[0], /a b \$\(touch pwned\) `touch pwned` {2}z/); assert.ok(lines[0].length < 420)
  assert.equal(existsSync(join(r.cwd, 'pwned')), false)
}))
test('leaves a committed or linked .prism alone', () => {
  clone(r => { r.commit({ '.prism/x': '1' }); assert.match(r.map('start'), /already part of this repository/) })
  clone(r => { r.commit({ a: '1' }); symlinkSync(tmpdir(), join(r.cwd, '.prism')); assert.match(r.map('start'), /is a link/); assert.equal(r.map('list'), 'There is no map here. Turn it on with: map.sh start\n') })
})
