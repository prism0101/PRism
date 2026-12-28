const {test} = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), {spawnSync} = require('node:child_process')
const {listen, isExplanation} = require('./answers'), {explain, read, steps} = require('./extension')

const hook = JSON.parse(fs.readFileSync(path.join(__dirname, 'hooks/hooks.json'), 'utf8')).hooks.Stop[0].hooks[0]
const finish = (file, message) => spawnSync(process.env.PRISM_TEST_SHELL || 'sh', ['-c', hook.command], {input:JSON.stringify({hook_event_name:'Stop', last_assistant_message:message}), encoding:'utf8', env:{...process.env, PRISM_ANSWER:file}})
const folder = async run => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'answers-')); try { await run(path.join(dir, 'in')) } finally { fs.rmSync(dir, {recursive:true, force:true}) } }
const until = async ready => { for (let i = 0; i < 100 && !ready(); i++) await new Promise(r => setTimeout(r, 20)) }
const ANSWER = '## In one line\n"Saves" twice, 100 % · \\ $HOME.\n\n## The flow\n1 save  src/a.js:2\n\nCommit: aaaaaaa'

test('a finished explanation arrives whole, once, and leaves no file', () => folder(async dir => {
  const got = [], mail = listen(dir, t => got.push(t))
  const r = finish(mail.file, ANSWER); assert.deepEqual([r.status, r.stdout, r.stderr], [0, '', ''])
  await until(() => got.length); assert.deepEqual(got, [ANSWER])
  finish(mail.file, 'The smallest fix is one line in src/a.js:2.'); await until(() => !fs.readdirSync(dir).length)
  finish(mail.file, ANSWER.replace('twice', 'once')); await until(() => got.length > 1); assert.equal(got.length, 2)
  mail.stop(); assert.deepEqual(fs.readdirSync(dir), [])
}))
test('nothing happens in a terminal that PRism did not open', () => folder(async dir => {
  const r = finish('', ANSWER); assert.deepEqual([r.status, r.stdout, r.stderr, fs.existsSync(dir)], [0, '', '', false])
  assert.equal(isExplanation('Here is the fix.'), false); assert.equal(isExplanation(undefined), false)
}))
test('it is offered, and opens without the clipboard', () => folder(async dir => {
  const shown = [], pages = [], uri = {path:'/r', fsPath:'/r'}, repo = {rootUri:uri, state:{remotes:[], HEAD:{name:'main'}}, getCommit:async () => { throw Error() }}
  const v = {ViewColumn:{}, Uri:{parse:u => u}, extensions:{getExtension:id => id === 'vscode.git' ? {exports:{getAPI:() => ({repositories:[repo], getRepository:() => repo})}} : undefined}, workspace:{isTrusted:true, workspaceFolders:[{uri, name:'r'}]}, commands:{executeCommand:async () => {}},
    env:{clipboard:{readText:async () => v.clip}}, clip:'something else', window:{createTerminal:o => { v.env2 = o.env; return {show(){}, sendText:t => { v.sent = t }} }, showInformationMessage:async (m, ...b) => { shown.push([m, ...b]); return v.click }, createWebviewPanel:() => { const p = {webview:{onDidReceiveMessage(){}}}; pages.push(p); return p }}}
  const skill = '/x/skills/understand-pr/SKILL.md', memory = {get:() => 'Claude Code in the terminal'}
  await explain(v, {number:7}, memory, skill, dir)
  assert.match(v.sent, /^claude --plugin-dir "\/x"/); assert.equal(path.dirname(v.env2.PRISM_ANSWER), dir); assert.equal(v.env2.MSYS2_ARG_CONV_EXCL, '/prism:')
  finish(v.env2.PRISM_ANSWER, ANSWER); await until(() => shown.length); assert.deepEqual(shown, [['PRism: the explanation of PR 7 is ready.', 'Open the page', 'Show beside the code']]); assert.equal(pages.length, 0)
  await read(v); assert.match(pages[0].webview.html, /Saves/) // the command finds it too
  v.clip = ANSWER.replace('Saves', 'Copied later'); await read(v); assert.match(pages[1].webview.html, /Copied later/)
  v.click = 'Open the page'; finish(v.env2.PRISM_ANSWER, ANSWER); await until(() => pages.length > 2); assert.match(pages[2].webview.html, /Saves/)
}))
