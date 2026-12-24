// Builds prism-pr.vsix. The skill is copied in here, so the repository keeps a single copy.
import { execFileSync } from 'node:child_process'
import { cpSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
cpSync(here + '../plugins/prism/skills/understand-pr', here + 'skills/understand-pr', { recursive: true })
cpSync(here + '../plugins/prism/.claude-plugin', here + '.claude-plugin', { recursive: true })
cpSync(here + '../LICENSE', here + 'LICENSE')
execFileSync('npx', ['--yes', '@vscode/vsce@4.1.1', 'package', '--no-dependencies', '--no-gitHubIssueLinking', '--out', 'prism-pr.vsix',
  '--baseContentUrl', 'https://github.com/prism0101/PRism/blob/main/vscode'], { cwd: here, stdio: 'inherit', shell: process.platform === 'win32' })
