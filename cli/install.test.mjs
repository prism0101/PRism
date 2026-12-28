import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const root = fileURLToPath(new URL('..', import.meta.url))
const shell = process.env.TEST_SHELL || 'sh'
const inHome = fn => {
  const home = mkdtempSync(join(tmpdir(), 'prism home '))
  const run = (script, args = [], { cwd = root, env = {} } = {}) => spawnSync(shell, [script, ...args], { cwd, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: home, ...env } })
  try { fn(home, run) } finally { rmSync(home, { recursive: true }) }
}
const installer = join(root, 'install.sh')

test('installs for the tools that are there, updates, and removes only its own files', () => inHome((home, run) => {
  mkdirSync(join(home, '.claude'))
  for (let i = 0; i < 2; i++) assert.equal(run(installer).status, 0)
  for (const tool of ['.agents', '.claude']) {
    const at = join(home, tool, 'skills/understand-pr')
    assert.equal(readFileSync(join(at, 'SKILL.md'), 'utf8'), readFileSync(join(root, 'plugins/prism/skills/understand-pr/SKILL.md'), 'utf8'))
    for (const script of readdirSync(join(root, 'plugins/prism/skills/understand-pr/scripts'))) assert.ok(existsSync(join(at, 'scripts', script)))
  }
  assert.ok(!existsSync(join(home, '.cursor')))
  assert.match(run(installer).stdout, /export PATH=/)
  writeFileSync(join(home, '.claude/skills/understand-pr/mine.txt'), 'keep')
  assert.equal(run(installer, ['--uninstall']).status, 0)
  assert.deepEqual(readdirSync(join(home, '.claude/skills/understand-pr')), ['mine.txt'])
  assert.ok(!existsSync(join(home, '.agents/skills/understand-pr')) && !existsSync(join(home, '.local/bin/prism-pr')))
}))

test("leaves someone else's files alone", () => inHome((home, run) => {
  mkdirSync(join(home, '.agents/skills/understand-pr'), { recursive: true }); mkdirSync(join(home, '.local/bin'), { recursive: true })
  writeFileSync(join(home, '.agents/skills/understand-pr/SKILL.md'), 'other'); writeFileSync(join(home, '.local/bin/prism-pr'), 'other')
  assert.equal(run(installer).status, 1)
  run(installer, ['--uninstall'])
  assert.equal(readFileSync(join(home, '.agents/skills/understand-pr/SKILL.md'), 'utf8'), 'other')
  assert.equal(readFileSync(join(home, '.local/bin/prism-pr'), 'utf8'), 'other')
}))

test('prism-pr starts the chosen tool with one plain argument', () => inHome((home, run) => {
  const tools = join(home, 'tools'), command = join(root, 'cli/prism-pr')
  mkdirSync(tools)
  const base = '/usr/bin:/bin'
  const ask = (args, env = {}) => run(command, args, { env: { PATH: `${tools}:${base}`, ...env } })
  const add = name => { writeFileSync(join(tools, name), '#!/bin/sh\nfor a; do printf "[%s]" "$a"; done\n'); chmodSync(join(tools, name), 0o755) }
  add('codex'); add('gemini'); add('opencode')
  assert.equal(ask(['128']).stdout, '[$understand-pr PR 128]')
  assert.equal(ask(['--with', 'gemini', '128', '--brief']).stdout, '[-i][Use the understand-pr skill to explain PR 128 --brief]')
  assert.equal(ask(['POST', '/pay'], { PRISM_TOOL: 'opencode' }).stdout, '[--prompt][Use the understand-pr skill to explain POST /pay]')
  assert.equal(ask(['$(touch pwned)`x`']).stdout, '[$understand-pr $(touch pwned)`x`]')
  assert.equal(ask([]).stdout, '[$understand-pr the current branch]')
  add('claude')
  assert.equal(ask(['7']).stdout, '[Use the understand-pr skill to explain PR 7]')
  mkdirSync(join(home, '.claude/skills/understand-pr'), { recursive: true }); writeFileSync(join(home, '.claude/skills/understand-pr/SKILL.md'), '')
  assert.equal(ask(['7', '--brief']).stdout, '[/understand-pr PR 7 --brief]')
  for (const args of [['--with', 'vim', '1'], ['--with'], ['--nope']]) assert.equal(ask(args).status, 1)
  assert.match(run(command, ['1'], { cwd: home }).stderr, /inside a clone/)
}))
