// Asks Claude Code to explain known pull requests with the skill in this checkout, and scores the answers.
// node evals/run.mjs <case ...>. Every case is one full explanation and costs model usage, so name the ones you want.
import { execFile, execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { cases, line, score } from './score.mjs'

const names = process.argv.slice(2)
if (!names.length || names.some(n => !cases[n])) {
  console.error('Usage: node evals/run.mjs <case ...>, each costs model usage\nCases: ' + Object.keys(cases).join(', '))
  process.exit(2)
}
const plugin = fileURLToPath(new URL('../plugins/prism', import.meta.url)), out = mkdtempSync(join(tmpdir(), 'prism-evals-'))
const model = process.env.EVAL_MODEL || 'claude-opus-5-5', effort = process.env.EVAL_EFFORT || 'medium'
console.log(`${model}, ${effort} effort. Answers are kept in ${out}`)

await Promise.all(names.map(async name => {
  const { repo, base, head } = cases[name], cwd = join(out, name)
  const git = (...args) => execFileSync('git', args, { cwd: out, stdio: ['ignore', 'pipe', 'pipe'] })
  git('init', '-q', cwd)
  git('-C', cwd, 'remote', 'add', 'origin', repo)
  git('-C', cwd, 'fetch', '-q', '--depth=30', 'origin', head, base)
  git('-C', cwd, 'checkout', '-q', head)
  // Nothing from the reader's own settings, and no permission beyond the skill's own.
  const run = promisify(execFile)('claude', ['--model', model, '--effort', effort, '--plugin-dir', plugin, '--strict-mcp-config', '--setting-sources', '',
    '--permission-mode', 'default', '--output-format', 'json', '-p', `/prism:understand-pr ${head} against ${base}`], { cwd, timeout: 600_000, maxBuffer: 1 << 26 })
  run.child.stdin.end()
  try {
    const reply = [JSON.parse((await run).stdout)].flat().at(-1)
    writeFileSync(join(out, name + '.md'), reply.result)
    const asked = (reply.permission_denials || []).map(d => '\n    asked: ' + String(d.tool_input?.command ?? d.tool_name).split('\n')[0].slice(0, 120))
    console.log(line(name, score(cases[name], reply.result)) + asked.join(''))
  } catch (e) { console.log(`${name}: no answer. ${String(e.message).split('\n')[0].slice(0, 200)}`); process.exitCode = 1 }
}))
