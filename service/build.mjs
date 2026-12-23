// Compiles the prism-review command to WebAssembly and prepares Go's loader for a shared Worker.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
const here = import.meta.dirname, out = here + '/build'
mkdirSync(out, { recursive: true })
execFileSync('go', ['build', '-trimpath', '-ldflags=-s -w', '-o', out + '/prism.wasm', './cmd/prism-review'],
  { cwd: here + '/..', env: { ...process.env, GOOS: 'js', GOARCH: 'wasm' }, stdio: 'inherit' })
const root = execFileSync('go', ['env', 'GOROOT'], { encoding: 'utf8' }).trim()
let loader = readFileSync(root + '/lib/wasm/wasm_exec.js', 'utf8')
// Go's loader keeps files and output on globalThis. Reviews can run side by side, so each gets its own.
for (const [from, to] of [
  ['\t\t\t\tglobalThis,\n', '\t\t\t\tthis.world,\n'],
  ['[globalThis, 5]', '[this.world, 5]'],
  ['\tfs.writeSync(fd,', '\tthis.world.fs.writeSync(fd,']
]) {
  if (loader.split(from).length !== 2) throw Error('Go changed wasm_exec.js; check: ' + from.trim())
  loader = loader.replace(from, to)
}
writeFileSync(out + '/wasm_exec.js', loader)
