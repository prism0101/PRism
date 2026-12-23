// Runs the built service in Cloudflare's runtime. GitHub, Claude and Gemini are stand-ins, so nothing is sent or billed.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { generateKeyPairSync, sign } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { Miniflare, Response, convertV4MiniflareOptions } from 'miniflare'

execFileSync('node_modules/.bin/wrangler', ['deploy', '--dry-run', '--outdir', 'build/bundle'], { stdio: 'pipe' })
const example = import.meta.dirname + '/../examples/product-cache/'
const diff = readFileSync(example + 'change.diff', 'utf8'), meta = JSON.parse(readFileSync(example + 'pr.json', 'utf8'))
const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const siteKey = publicKey.export({ format: 'jwk' }).x

let isPrivate = false, hold = null, claude = 200
const seen = []
// Like a model that ignores the instructions, the second answer tries to drop every risk but the first.
function geminiAnswer(body) {
  const answer = JSON.parse(readFileSync(example + 'model-response.json', 'utf8'))
  if (!JSON.parse(body).contents[0].parts[0].text.includes('<earlier>')) return JSON.stringify(answer)
  return JSON.stringify({ ...answer, risks: [{ n: 1, title: 'Simpler words', trigger: 't', impact: 'i', check: 'c' }], findings: [] })
}
async function internet(request) {
  const url = new URL(request.url)
  seen.push({ host: url.host, path: url.pathname, auth: request.headers.get('authorization'), key: request.headers.get('x-api-key'), body: request.method === 'POST' ? await request.text() : '' })
  if (url.host === 'api.anthropic.com') {
    if (hold) await hold
    if (claude !== 200) return Response.json({ type: 'error', error: { type: 'authentication_error', message: 'SECRET DETAIL' } }, { status: claude })
    const answer = JSON.parse(readFileSync(example + 'model-response.json', 'utf8'))
    delete answer.head_sha; delete answer.level
    const events = [
      { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-test', content: [], stop_reason: null, usage: { input_tokens: 900, output_tokens: 1 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: JSON.stringify(answer) } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 700 } }, { type: 'message_stop' }]
    return new Response(events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'Content-Type': 'text/event-stream' } })
  }
  if (url.host === 'generativelanguage.googleapis.com') {
    seen.at(-1).key = request.headers.get('x-goog-api-key')
    return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: geminiAnswer(seen.at(-1).body) }] } }], usageMetadata: {}, modelVersion: 'gemini-test' })
  }
  if (url.host === 'gitlab.com') {
    assert.equal(request.headers.get('authorization'), null)
    const path = url.pathname.replace('/api/v4/projects/acme%2Fweb%2Fshop/merge_requests/9', '')
    if (path === '/raw_diffs') return new Response(diff)
    if (path === '/diffs') return Response.json(meta.changed_files.map(new_path => ({ new_path })))
    if (path === '/pipelines') return Response.json([{ id: 5, project_id: 9, sha: meta.head_sha, status: 'success' }])
    if (path === '/api/v4/projects/9/pipelines/5/jobs') return Response.json([{ name: 'unit', status: 'success' }])
    if (path) return Response.json({}, { status: 404 })
    return Response.json({ title: meta.title, description: meta.body, changes_count: String(meta.changed_files.length), diff_refs: { base_sha: meta.base_sha, head_sha: meta.head_sha } })
  }
  assert.equal(url.host, 'api.github.com')
  const path = url.pathname
  if (path.includes('/moved/')) return new Response('', { status: 302, headers: { Location: 'https://evil.example' + path } })
  if (path.includes('/gone/')) return Response.json({}, { status: 404 })
  if (path.endsWith('/files')) return Response.json(meta.changed_files.map(filename => ({ filename })))
  if (path.endsWith('/check-runs')) return Response.json({ check_runs: [{ id: 1, name: 'unit', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' }, check_suite: { id: 1 } }] })
  if (path.endsWith('/status')) return Response.json({ statuses: [] })
  if (request.headers.get('accept').includes('diff')) return new Response(diff, { headers: { 'Content-Type': 'application/vnd.github.diff' } })
  return Response.json({ title: meta.title, body: meta.body, changed_files: meta.changed_files.length, base: { sha: meta.base_sha, repo: { private: isPrivate } }, head: { sha: meta.head_sha } })
}

const service = bindings => new Miniflare(convertV4MiniflareOptions({
  modules: [{ type: 'ESModule', path: 'build/bundle/index.js' }, ...readdirSync('build/bundle').filter(f => f.endsWith('.wasm')).map(f => ({ type: 'CompiledWasm', path: 'build/bundle/' + f }))],
  modulesRoot: 'build/bundle', compatibilityDate: '2026-12-01', durableObjects: { DESK: { className: 'Desk', useSQLite: true } },
  bindings: { SITE_KEY: siteKey, MODEL: 'claude-test', USER_DAILY: '3', SITE_DAILY: '4', GITHUB_TOKEN: 'gh-fixture', ...bindings }, outboundService: internet
}))
const caller = mf => async (action, owner, input = {}, change = {}) => {
  const body = JSON.stringify({ action, owner, ...input }), time = String(change.time ?? Date.now())
  const signature = sign(null, Buffer.from(time + '.' + body), change.key ?? privateKey).toString('base64url')
  const reply = await mf.dispatchFetch('http://service/', { method: 'POST', body: change.body ?? body, headers: { 'X-PRism-Time': time, 'X-PRism-Signature': signature } })
  return { status: reply.status, ...await reply.json() }
}
const finish = async (call, owner, id) => {
  for (let i = 0; i < 100; i++) { const r = await call('read', owner, { id }); if (['done', 'failed'].includes(r.state)) return r; await new Promise(r => setTimeout(r, 100)) }
  assert.fail('review did not finish')
}
const pr = (n, repo = 'shop') => ({ url: `https://github.com/acme/${repo}/pull/${n}`, level: 'beginner' })

const mf = service({ ANTHROPIC_API_KEY: 'claude-fixture' }), call = caller(mf)
const plain = service({}), callPlain = caller(plain)
const google = service({ ANTHROPIC_API_KEY: 'claude-fixture', GEMINI_API_KEY: 'gemini-fixture', MODEL: 'gemini-test' }), callGoogle = caller(google)
try {
  // Only the website's signature is accepted.
  assert.equal((await mf.dispatchFetch('http://service/')).status, 404)
  assert.equal((await call('list', 'github:1', {}, { key: generateKeyPairSync('ed25519').privateKey })).status, 403)
  assert.equal((await call('list', 'github:1', {}, { time: Date.now() - 120_000 })).status, 403)
  assert.equal((await call('list', 'github:1', {}, { body: '{"action":"list","owner":"github:2"}' })).status, 403)
  assert.equal((await call('constructor', 'github:1')).status, 400)
  for (const url of ['https://example.com/a/b/pull/1', 'https://github.com/a/../pull/1', 'https://github.com/a/b/pull/0', 'https://gitlab.com/a/../-/merge_requests/1', 'https://gitlab.com/a/b/-/issues/1', 'https://git.example/a/b/-/merge_requests/1', '--model', 7])
    assert.equal((await call('submit', 'github:1', { url, level: 'beginner' })).status, 400)
  assert.equal(seen.length, 0)

  // A full review, with one held open to prove a second person can wait for the same result.
  let release; hold = new Promise(r => { release = r })
  const first = await call('submit', 'github:1', pr(1))
  assert.equal(first.status, 202)
  assert.equal((await call('submit', 'github:2', { ...pr(1), url: 'https://github.com/ACME/shop/pull/1/files' })).id, first.id)
  assert.equal((await call('submit', 'github:1', pr(2))).status, 429)
  assert.equal((await call('read', 'github:3', { id: first.id })).status, 404)
  let running
  for (let i = 0; i < 100 && running?.stage !== 'explaining'; i++) { running = await call('read', 'github:1', { id: first.id }); await new Promise(r => setTimeout(r, 100)) }
  assert.deepEqual([running.state, running.stage], ['running', 'explaining'])
  release(); hold = null
  const done = await finish(call, 'github:1', first.id)
  assert.equal(done.state, 'done', done.error)
  assert.equal(done.stage, '')
  assert.equal(done.report.explained_by, 'claude-test')
  assert.equal(done.report.level, 'beginner')
  assert.ok(done.report.walkthrough[0].explanation && done.report.walkthrough[0].code)
  assert.equal(seen.filter(r => r.host === 'api.anthropic.com').length, 1)
  for (const r of seen) {
    if (r.host === 'api.github.com') { assert.equal(r.auth, 'Bearer gh-fixture'); assert.equal(r.key, null) }
    else { assert.equal(r.key ?? r.auth?.replace('Bearer ', ''), 'claude-fixture'); assert.ok(!r.body.includes('gh-fixture')) }
  }
  assert.equal((await call('submit', 'github:1', pr(1))).id, first.id)

  // Private, moved and missing pull requests never reach the model and are not counted.
  const calls = () => seen.filter(r => r.host === 'api.anthropic.com').length
  isPrivate = true
  assert.match((await finish(call, 'github:1', (await call('submit', 'github:1', pr(3))).id)).error, /only review public/)
  isPrivate = false
  for (const repo of ['moved', 'gone']) assert.match((await finish(call, 'github:1', (await call('submit', 'github:1', pr(1, repo))).id)).error, /could not read/)
  assert.equal(calls(), 1)
  assert.ok(!seen.some(r => r.host === 'evil.example'))
  const listed = await call('list', 'github:1')
  assert.deepEqual([listed.left, listed.daily], [2, 3])

  // A provider error still gives the code walkthrough, says why, and is not reused.
  claude = 401
  const unexplained = await finish(call, 'github:1', (await call('submit', 'github:1', pr(4))).id)
  assert.equal(unexplained.report.explained_by, null)
  assert.ok(!JSON.stringify(unexplained).includes('SECRET DETAIL'))
  claude = 200
  const again = await call('submit', 'github:1', pr(4))
  assert.notEqual(again.id, unexplained.id)
  await finish(call, 'github:1', again.id)

  // Daily limits, first for one person and then for everyone.
  assert.match((await call('submit', 'github:1', pr(5))).error, /today's 3 reviews/)
  await finish(call, 'github:2', (await call('submit', 'github:2', pr(6))).id)
  assert.match((await call('submit', 'github:2', pr(7))).error, /limit for today/)
  assert.equal((await call('list', 'github:2')).reviews.length, 2)

  // Without a provider key the service still shows the code, and says it is not explained.
  const bare = await finish(callPlain, 'github:1', (await callPlain('submit', 'github:1', pr(1))).id)
  assert.equal(bare.explains, '')
  assert.equal(bare.report.explained_by, null)
  assert.ok(bare.report.limitations.some(l => /No model was used/.test(l)))

  // The model name decides who gets the change, and only that provider's key is used.
  seen.length = 0
  const other = await finish(callGoogle, 'github:1', (await callGoogle('submit', 'github:1', pr(1))).id)
  assert.equal(other.explains, 'Gemini')
  assert.equal(other.report.explained_by, 'gemini-test')
  assert.deepEqual(seen.filter(r => !['api.github.com', 'gitlab.com'].includes(r.host)).map(r => [r.host, r.key]), [['generativelanguage.googleapis.com', 'gemini-fixture']])
  assert.ok(!JSON.stringify(seen).includes('claude-fixture'))

  // The daily limit is four, and this service has used one. GitLab is read without the GitHub token.
  const lab = n => ({ url: `https://gitlab.com/acme/web/shop/-/merge_requests/${n}/diffs?tab=x`, level: 'beginner' })
  const merge = await finish(callGoogle, 'gitlab:7', (await callGoogle('submit', 'gitlab:7', lab(9))).id)
  assert.equal(merge.url, 'https://gitlab.com/acme/web/shop/-/merge_requests/9')
  assert.deepEqual([merge.report.title, merge.report.checks.map(c => c.name + ' ' + c.status)], [meta.title, ['GitLab pipeline passed', 'unit passed']])
  assert.match((await finish(callGoogle, 'gitlab:7', (await callGoogle('submit', 'gitlab:7', lab(8))).id)).error, /could not read/)

  // Another level of the same pull request keeps the risks of the first and only rewords them.
  const expert = await finish(callGoogle, 'github:2', (await callGoogle('submit', 'github:2', { ...pr(1), level: 'expert' })).id)
  const places = r => r.report.risks.map(x => x.evidence.path + ':' + x.evidence.line)
  assert.ok(places(other).length > 1)
  assert.deepEqual(places(expert), places(other))
  assert.equal(expert.report.risks[0].title, 'Simpler words')
  assert.equal(expert.report.risks[1].title, other.report.risks[1].title)
  assert.equal(expert.report.level, 'expert')
  console.log('Hosted review checks passed')
} finally { await Promise.all([mf.dispose(), plain.dispose(), google.dispose()]) }
