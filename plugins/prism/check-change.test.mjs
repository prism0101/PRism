import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

// macOS and Git for Windows have Bash as sh, Debian has dash. CI runs these tests with both.
const shell = process.env.PRISM_TEST_SHELL || 'sh'
const script = fileURLToPath(new URL('skills/understand-pr/scripts/check-change.sh', import.meta.url))

// Commits before, then after, and returns what the script says about the difference.
function check(before, after) {
  const cwd = mkdtempSync(join(tmpdir(), 'change-'))
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }).trim()
  const commit = files => {
    for (const [path, text] of Object.entries(files)) { mkdirSync(dirname(join(cwd, path)), { recursive: true }); writeFileSync(join(cwd, path), text) }
    git('add', '.'); git('commit', '-qm', 'c', '--allow-empty'); return git('rev-parse', 'HEAD')
  }
  try {
    git('init', '-q')
    const base = commit(before), head = commit(after)
    writeFileSync(join(cwd, 'requirements.txt'), 'pytest httpx') // the working tree is not the change
    const { status, stdout, stderr } = spawnSync(shell, [script, base, head], { cwd, encoding: 'utf8' })
    assert.deepEqual([status, stderr], [0, ''])
    assert.ok(!git('ls-files', '--others').includes('pwned'))
    const lines = stdout.trim().split('\n')
    assert.match(lines.at(-1), new RegExp('^' + (lines.length - 1) + ' found between '))
    return lines.slice(0, -1)
  } finally { rmSync(cwd, { recursive: true }) }
}

const api = 'from fastapi import FastAPI\nfrom app import db\napp = FastAPI()\n@app.get("/customers")\ndef list_customers(): pass\n'
const readme = '# App\n\n- `GET /customers`, `PUT /customers/{id}`\n'

test('finds what the tests need and a route the README misses', () => {
  const before = { 'requirements.txt': 'fastapi>=0.111\n', 'README.md': readme, 'app/main.py': api, 'app/db.py': '' }
  const after = { 'app/main.py': api + '\n@app.get("/customers/{customer_id}")\ndef get_customer(customer_id: int): pass\n',
    'tests/test_api.py': 'from fastapi.testclient import TestClient\nimport json\nimport yaml\nfrom app import db\n\ndef test_get(): pass\n' }
  assert.deepEqual(check(before, after), [
    'PACKAGE  tests/test_api.py:1  TestClient needs httpx, which no package list names',
    'PACKAGE  tests/test_api.py:3  pyyaml is used here, but no package list names it',
    'PACKAGE  tests/test_api.py:6  pytest is used here, but no package list names it',
    'ROUTE    app/main.py:7  GET /customers/{customer_id} is not in the routes listed at README.md:3'])
  const listed = { ...before, 'requirements-dev.txt': 'pytest\nhttpx\nPyYAML\n', 'README.md': readme + '- `GET /customers/{id}`\n' }
  assert.deepEqual(check(listed, after), [])
})
test('finds JavaScript packages, by scope and path, and leaves out what Node and the project provide', () => {
  assert.deepEqual(check({ 'package.json': '{"name":"app","dependencies":{"react":"1","@a/b":"1"}}', 'a.test.js': '' }, {
    'a.js': 'import React from "react"\nimport x from "@a/b/deep"\nimport fs from "node:fs"\nimport path from \'path\'\nimport y from "./y"\nimport z from "@/z"\nimport { q } from "left-pad/lib"\nconst w = require("@c/d")\nconst s = "from \'nowhere\'"\n', 'a.test.js': '1' }), [
    'PACKAGE  a.js:7  left-pad is used here, but no package.json names it', 'PACKAGE  a.js:8  @c/d is used here, but no package.json names it'])
})
test('names new functions without a test, and code changed without any', () => {
  assert.deepEqual(check({ 'a.go': 'package a\n', 'a_test.go': 'package a\nfunc TestKept(t *testing.T) { Kept() }\n' }, { 'a.go': 'package a\nfunc Kept() {}\nfunc (s *S) Lost(x int) {}\nfunc gone() {}\n' }), [
    'TEST     -  code changed, but no test file did', 'TEST     a.go:3  no test names these new functions, though callers may cover them: Lost, gone'])
})
test('lists promises only from what the change adds to documents', () => {
  assert.deepEqual(check({ 'docs/a.md': 'Old text is never read.\n' }, { 'docs/a.md': 'Old text is never read.\nReports are deleted after seven days.\nIt is blue.\n', 'a.py': '# never\n' }).filter(l => l.startsWith('PROMISE')),
    ['PROMISE  docs/a.md:2  Reports are deleted after seven days.'])
})
test('text in the change cannot run, or pass for a file name', () => {
  const found = check({ 'requirements.txt': 'x\n', 'a b.py': '' }, { 'a b.py': '++ b/evil.md\n@@ -1 +1 @@\nimport $(touch pwned)\nimport os; touch pwned\nimport nowhere\n', "it's.md": 'It never `touch pwned` $(touch pwned) %s \\n.\n' })
  assert.deepEqual(found, ['PACKAGE  a b.py:5  nowhere is used here, but no package list names it', 'TEST     -  code changed, but no test file did', "PROMISE  it's.md:1  It never `touch pwned` $(touch pwned) %s \\n."])
})
test('says that a change is merged, with its title, and what changed since', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'merged-'))
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }).trim()
  const save = (path, text) => { writeFileSync(join(cwd, path), text); git('add', '.'); git('commit', '-qm', path) }
  const run = (...args) => spawnSync(shell, [script, ...args], { cwd, encoding: 'utf8' }).stdout.trim().split('\n').map(l => l.trimEnd()).filter(l => l.startsWith('MERGED'))
  try {
    git('init', '-q', '-b', 'main'); save('a.txt', '1'); const base = git('rev-parse', 'HEAD')
    git('switch', '-qc', 'topic'); save('a.txt', '2'); save('b c.txt', '1'); const head = git('rev-parse', 'HEAD')
    assert.deepEqual(run(base, head), []) // no remote
    git('update-ref', 'refs/remotes/origin/main', base)
    assert.deepEqual(run(base, head), [])
    git('switch', '-q', 'main'); git('merge', '-q', '--no-ff', '-m', "Merge branch 'topic' into 'main'\n\nOffer a video\n\nSee merge request !201", 'topic')
    const merge = git('rev-parse', 'HEAD'); git('update-ref', 'refs/remotes/origin/main', merge)
    assert.deepEqual(run(base, head), [`MERGED   ${merge}  already in origin/main. Merge branch 'topic' into 'main' Offer a video `.trimEnd()])
    save('b c.txt', '2'); const tip = git('rev-parse', 'HEAD'); git('update-ref', 'refs/remotes/origin/main', tip)
    assert.equal(run(base, head)[1], `MERGED   ${tip}  changed there since: b c.txt`)
  } finally { rmSync(cwd, { recursive: true }) }
})
test('needs two commits', () => {
  for (const args of [[], ['--help', 'x'], ['HEAD']]) assert.equal(spawnSync(shell, [script, ...args], { encoding: 'utf8' }).status, 2)
})
test('a value that is no longer handled is listed where other code still writes it', () => {
  const read = s => `class Reader {\n  URL read(String s) {\n${s}    return new URL(s);\n  }\n}\n`
  const before = { 'src/Reader.java': read('    if (s.equals("null")) return null;\n    if (s.equals("gone")) return null;\n'), 'src/Maps.java': 'class Maps {\n  String key(Object k) { return k == null ? "null" : k.toString(); }\n  // "null" in a comment\n}\n', 'src/ReaderTest.java': 'class T { String s = "null"; }\n' }
  assert.deepEqual(check(before, { 'src/Reader.java': read('') }).filter(l => l.startsWith('VALUE')), ['VALUE    src/Reader.java  no longer compares with "null", which is still used at src/Maps.java:2 '])
  assert.deepEqual(check(before, { 'src/Reader.java': read('    if ("null".equals(s) || s.equals("gone")) return null;\n') }).filter(l => l.startsWith('VALUE')), [])
})
