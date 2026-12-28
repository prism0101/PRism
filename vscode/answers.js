// Takes a finished explanation from Claude Code, in a terminal that PRism opened. See hooks/hooks.json: Claude Code runs
// it when an answer is complete and gives it that answer. It goes through one private file, which is deleted once read.
const fs = require('node:fs'), path = require('node:path'), { randomBytes } = require('node:crypto')

const isExplanation = text => typeof text === 'string' && text.length < 200000 && /^\W*In one line\b/m.test(text)

// Waits for answers in `dir` and passes on each explanation. Returns where to write, and how to stop.
function listen(dir, done) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const name = randomBytes(12).toString('hex') + '.json', file = path.join(dir, name)
  const take = () => {
    let text
    try { text = fs.readFileSync(file, 'utf8') } catch { return }
    fs.rmSync(file, { force: true })
    try { text = JSON.parse(text).last_assistant_message } catch { return }
    if (isExplanation(text)) done(text)
  }
  const watcher = fs.watch(dir, { persistent: false }, (_, changed) => { if (!changed || String(changed) === name) take() })
  watcher.on('error', () => {})
  return { file, stop() { watcher.close(); fs.rmSync(file, { force: true }); fs.rmSync(file + '.part', { force: true }) } }
}

module.exports = { listen, isExplanation }
