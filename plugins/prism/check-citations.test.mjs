import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

// macOS and Git for Windows have Bash as sh, Debian has dash. CI runs these tests with both.
const shell = process.env.PRISM_TEST_SHELL || 'sh'
const script = fileURLToPath(new URL('skills/understand-pr/scripts/check-citations.sh', import.meta.url))

// Installers for other AI tools take the first skill they find with this name, so a second copy or a pointer would replace it.
test('the repository has one understand-pr skill, named as the Agent Skills format requires', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url))
  const skills = execFileSync('git', ['ls-files', '*SKILL.md'], { cwd: root, encoding: 'utf8' }).trim().split('\n')
  const named = skills.filter(f => /^name: understand-pr$/m.test(readFileSync(join(root, f), 'utf8')))
  assert.deepEqual(named, ['plugins/prism/skills/understand-pr/SKILL.md'])
})

test('citations are checked against the commit, not the working tree', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'cite-'))
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }).trim()
  const check = (commit, input) => {
    const { status, stdout } = spawnSync(shell, [script, commit], { cwd, input, encoding: 'utf8' })
    return [status, stdout.trim().split('\n')]
  }
  try {
    git('init', '-q')
    writeFileSync(join(cwd, 'a.py'), 'def get(id):\n  return db[id]  # $(touch pwned) `x` *\n\ndef get(id): pass')
    git('add', '.'); git('commit', '-qm', 'one')
    const head = git('rev-parse', 'HEAD')
    writeFileSync(join(cwd, 'a.py'), 'changed\n')

    assert.deepEqual(check(head, 'a.py:1 def get\na.py:2 $(touch pwned) `x` *\n\na.py:4 pass'), [0, [`3 of 3 citations match ${head.slice(0, 8)}`]])
    const [status, lines] = check(head, 'a.py:2 def get\na.py:99 def get\na.py:1 missing\nb.py:1 x\n../a.py:1 x\na.py 1\na.py:1-2 def\na.py:1\na.py:1 -e\n')
    assert.equal(status, 1)
    assert.deepEqual(lines, [
      'WRONG  a.py:2  that text is on line 1 4', 'WRONG  a.py:99  that text is on line 4 1', 'WRONG  a.py:1  that text is not in the file',
      'WRONG  b.py:1  no such file at this commit', 'WRONG  ../a.py:1  no such file at this commit', 'WRONG  a.py  write it as path:line, with one line number',
      'WRONG  a.py:1-2  write it as path:line, with one line number', 'WRONG  a.py:1  add text copied from that line', 'WRONG  a.py:1  that text is not in the file',
      `0 of 9 citations match ${head.slice(0, 8)}`, 'Use the line numbers given above. Leave out what is not in the file. No second run is needed.'])
    writeFileSync(join(cwd, 'a.py'), '\n\ndef get(id): pass\ndef other(): pass\ndef get(id): pass\n'); git('add', '.'); git('commit', '-qm', 'two')
    const next = git('rev-parse', 'HEAD'), both = spawnSync(shell, [script, next, head], { cwd, input: 'a.py:3 def get\nbase a.py:1 def get\na.py:4 def get\nbase a.py:2 def get\nbase a.py:1\n', encoding: 'utf8' }).stdout.trim().split('\n')
    assert.deepEqual(both, ['WRONG  a.py:4  that text is on line 3 5', 'WRONG  a.py:2  that text is on line 1 4', 'WRONG  a.py:1  add text copied from that line',
      `2 of 5 citations match ${next.slice(0, 8)} and ${head.slice(0, 8)}`, 'Use the line numbers given above. Leave out what is not in the file. No second run is needed.'])
    assert.match(check(next, 'base a.py:1 def get')[1][0], /give the base commit/)
    for (const commit of ['nope', '--help', '']) assert.equal(check(commit, 'a.py:1 def')[0], 2)
    assert.equal(check(head, '')[0], 2)
    assert.equal(git('ls-files', '--others'), '')
  } finally { rmSync(cwd, { recursive: true }) }
})
