// Runs the script in action.yml with a stand-in for Docker, so nothing is downloaded or sent.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import test from 'node:test'

const action = readFileSync(new URL('../action.yml', import.meta.url), 'utf8').replaceAll('\r', '')
const script = action.split('      run: |\n')[1].replace(/^ {8}/gm, '')

const run = (env, docker = 'echo "# Report"') => {
  const dir = mkdtempSync(join(tmpdir(), 'prism action '))
  try {
    const at = name => join(dir, name)
    writeFileSync(at('docker'), `#!/bin/sh\nprintf '%s\\n' "$@" > "$DIR/args"\necho "$GEMINI_API_KEY,$ANTHROPIC_API_KEY" > "$DIR/keys"\n${docker}\n`, { mode: 0o755 })
    writeFileSync(at('summary'), '')
    const r = spawnSync('bash', ['-c', script], {
      encoding: 'utf8',
      env: { PATH: dir + delimiter + process.env.PATH, DIR: dir, IMAGE: 'image', PULL_REQUEST: '', GH_TOKEN: 'secret-token', MODEL: '', API_KEY: '', GITHUB_STEP_SUMMARY: at('summary'), ...env },
    })
    const read = name => existsSync(at(name)) ? readFileSync(at(name), 'utf8') : ''
    return { status: r.status, out: r.stdout + r.stderr, summary: read('summary'), args: read('args').trim().split('\n'), keys: read('keys').trim() }
  } finally { rmSync(dir, { recursive: true }) }
}
const link = 'https://github.com/o/r/pull/1'

test('writes the report to the summary, and keeps the token out of the command line', () => {
  const r = run({ PULL_REQUEST: link })
  assert.equal(r.status, 0, r.out)
  assert.equal(r.summary, '# Report\n')
  assert.deepEqual(r.args.slice(-2), ['image', link])
  assert.ok(!r.args.join().includes('secret-token'))
})

test('gives the key only to the provider of the model', () => {
  assert.equal(run({ PULL_REQUEST: link, API_KEY: 'k' }).keys, ',')
  assert.equal(run({ PULL_REQUEST: link, MODEL: 'gemini-x', API_KEY: 'k' }).keys, 'k,')
  const claude = run({ PULL_REQUEST: link, MODEL: 'claude-x', API_KEY: 'k' })
  assert.equal(claude.keys, ',k')
  assert.deepEqual(claude.args.slice(-3), ['--model', 'claude-x', link])
  assert.ok(!claude.args.includes('k'))
})

test('fails with a reason, without a partial report', () => {
  const none = run({})
  assert.equal(none.status, 1)
  assert.match(none.out, /::error.*pull-request input/)
  const broken = run({ PULL_REQUEST: link }, 'echo partial; exit 2')
  assert.equal(broken.status, 1)
  assert.equal(broken.summary, '')
})

test('cuts a report that GitHub would drop, and says so', () => {
  const r = run({ PULL_REQUEST: link }, 'head -c 1200000 /dev/zero | tr "\\0" x')
  assert.equal(r.status, 0, r.out)
  assert.match(r.summary, /^> \[!WARNING\]/)
  assert.ok(r.summary.length < 1024 * 1024)
})

test('has what the Marketplace needs, and a fixed image', () => {
  assert.ok(action.match(/^description: (.*)$/m)[1].length < 125)
  assert.match(action, /IMAGE: prism0101\/prism@sha256:[0-9a-f]{64}\n/)
})
