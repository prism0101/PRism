import { DurableObject } from 'cloudflare:workers'
import { run } from './run.js'

const HOUR = 3600_000, DAY = 24 * HOUR
const LEVELS = ['beginner', 'intermediate', 'expert']
// The model name picks the provider, and each provider has its own key.
const PROVIDERS = { claude: ['Claude', 'ANTHROPIC_API_KEY'], gemini: ['Gemini', 'GEMINI_API_KEY'] }
const provider = model => PROVIDERS[model.split('-')[0]] || []
const pullURL = /^https:\/\/(?:www\.)?github\.com\/([a-zA-Z0-9-]{1,39})\/([a-zA-Z0-9._-]{1,100})\/pull\/([1-9][0-9]{0,9})(?:[/?#].*)?$/
const mergeURL = /^https:\/\/(?:www\.)?gitlab\.com\/((?:[a-zA-Z0-9_][a-zA-Z0-9_.-]*\/)+[a-zA-Z0-9_][a-zA-Z0-9_.-]*)\/-\/merge_requests\/([1-9][0-9]{0,9})(?:[/?#].*)?$/
// One address for each change, however its link was copied.
function address(text) {
  if (typeof text !== 'string' || text.length > 500) return ''
  const pull = text.trim().match(pullURL), merge = text.trim().match(mergeURL)
  if (pull && !/^\.+$/.test(pull[2])) return `https://github.com/${pull[1]}/${pull[2]}/pull/${pull[3]}`
  return merge ? `https://gitlab.com/${merge[1]}/-/merge_requests/${merge[2]}` : ''
}
const json = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
const bytes = text => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0))

// Only the website may call this service. It signs each request after checking the visitor's session.
async function signed(request, body, siteKey) {
  const time = request.headers.get('X-PRism-Time') || '', signature = request.headers.get('X-PRism-Signature') || ''
  if (!siteKey || !/^\d{13}$/.test(time) || Math.abs(Date.now() - time) > 60_000) return false
  try {
    const key = await crypto.subtle.importKey('raw', bytes(siteKey), 'Ed25519', false, ['verify'])
    return await crypto.subtle.verify('Ed25519', key, bytes(signature), new TextEncoder().encode(time + '.' + body))
  } catch { return false }
}

export default {
  async fetch(request, env) {
    if (request.method !== 'POST' || Number(request.headers.get('Content-Length') || 0) > 4000) return json(404, { error: 'Not found' })
    const body = await request.text()
    if (body.length > 4000 || !await signed(request, body, env.SITE_KEY)) return json(403, { error: 'Not allowed' })
    const { action, owner, ...input } = JSON.parse(body)
    // One desk keeps the daily limits exact and runs reviews in order.
    const desk = env.DESK.get(env.DESK.idFromName('desk'))
    if (typeof owner !== 'string' || !owner || !['submit', 'read', 'list'].includes(action)) return json(400, { error: 'Unknown request' })
    const { status, ...reply } = await desk[action](owner, input)
    return json(status, reply)
  }
}

export class Desk extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.sql = (query, ...values) => ctx.storage.sql.exec(query, ...values).toArray()
    this.sql(`CREATE TABLE IF NOT EXISTS reviews (id TEXT PRIMARY KEY, url TEXT, level TEXT, model TEXT, state TEXT, explained INTEGER DEFAULT 0,
      title TEXT, recommendation TEXT, error TEXT, report TEXT, created INTEGER, finished INTEGER)`)
    this.sql('CREATE TABLE IF NOT EXISTS requests (owner TEXT, review TEXT, counted INTEGER, created INTEGER, PRIMARY KEY (owner, review))')
  }

  model() {
    const model = this.env.MODEL || ''
    return this.env[provider(model)[1]] ? model : ''
  }

  async submit(owner, { url, level }) {
    const pull = address(url)
    if (!pull) return { status: 400, error: 'Enter a GitHub pull request or GitLab merge request link, such as https://github.com/sredeepak/PRism/pull/11' }
    if (!LEVELS.includes(level)) return { status: 400, error: 'Choose a reader level.' }
    const now = Date.now(), model = this.model()
    const [same] = this.sql(`SELECT id FROM reviews WHERE url = ? COLLATE NOCASE AND level = ? AND model = ?
      AND (state IN ('queued', 'running') OR state = 'done' AND explained = (model != '') AND finished > ?) ORDER BY created DESC LIMIT 1`, pull, level, model, now - HOUR)
    if (same) {
      this.sql('INSERT INTO requests VALUES (?, ?, 0, ?) ON CONFLICT DO UPDATE SET created = excluded.created', owner, same.id, now)
      return { status: 200, id: same.id }
    }
    const today = now - now % DAY
    const [busy] = this.sql("SELECT 1 FROM requests JOIN reviews ON id = review WHERE owner = ? AND counted AND state IN ('queued', 'running')", owner)
    if (busy) return { status: 429, error: 'Your last review is still running. Start another when it finishes.' }
    const [{ mine, all }] = this.sql('SELECT COALESCE(SUM(owner = ?), 0) AS mine, COUNT(*) AS "all" FROM requests WHERE counted AND created >= ?', owner, today)
    if (mine >= Number(this.env.USER_DAILY)) return { status: 429, error: `You have used today's ${this.env.USER_DAILY} reviews. The limit resets at midnight UTC.` }
    if (all >= Number(this.env.SITE_DAILY)) return { status: 429, error: 'PRism has reached its review limit for today. It resets at midnight UTC.' }
    const id = crypto.randomUUID()
    this.sql("INSERT INTO reviews (id, url, level, model, state, created) VALUES (?, ?, ?, ?, 'queued', ?)", id, pull, level, model, now)
    this.sql('INSERT INTO requests VALUES (?, ?, 1, ?)', owner, id, now)
    await this.ctx.storage.setAlarm(now)
    return { status: 202, id }
  }

  read(owner, { id }) {
    const [row] = this.sql('SELECT reviews.* FROM reviews JOIN requests ON review = id WHERE owner = ? AND id = ?', owner, String(id))
    if (!row) return { status: 404, error: 'This review was not found. Reviews are kept for seven days.' }
    const { url, level, state, error, report, created } = row
    return { status: 200, id: row.id, url, level, state, error, created, stage: state === 'running' && this.asked === id ? 'explaining' : '', explains: provider(row.model)[0] || '', report: report && JSON.parse(report) }
  }

  list(owner) {
    const [{ used }] = this.sql('SELECT COUNT(*) AS used FROM requests WHERE counted AND owner = ? AND created >= ?', owner, Date.now() - Date.now() % DAY)
    return {
      status: 200, explains: provider(this.model())[0] || '', left: Math.max(0, Number(this.env.USER_DAILY) - used), daily: Number(this.env.USER_DAILY),
      reviews: this.sql('SELECT id, url, level, state, title, recommendation, reviews.created FROM reviews JOIN requests ON review = id WHERE owner = ? ORDER BY requests.created DESC LIMIT 20', owner)
    }
  }

  async alarm() {
    // Only one alarm runs at a time, so anything still "running" was cut off. It is not repeated,
    // because the model may already have been paid for.
    this.sql("UPDATE reviews SET state = 'failed', error = 'The review was interrupted. Please start it again.', finished = ? WHERE state = 'running'", Date.now())
    this.sql('DELETE FROM reviews WHERE created < ?', Date.now() - 7 * DAY)
    this.sql('DELETE FROM requests WHERE review NOT IN (SELECT id FROM reviews)')
    const [next] = this.sql("SELECT * FROM reviews WHERE state = 'queued' ORDER BY created LIMIT 1")
    if (next) {
      this.sql("UPDATE reviews SET state = 'running' WHERE id = ?", next.id)
      await this.review(next)
    }
    const [waiting] = this.sql("SELECT 1 FROM reviews WHERE state = 'queued'"), [kept] = this.sql('SELECT 1 FROM reviews')
    // Otherwise wake once a day to delete old reviews.
    if (waiting) await this.ctx.storage.setAlarm(Date.now())
    else if (kept) await this.ctx.storage.setAlarm(Date.now() + DAY)
  }

  async review({ id, url, level, model }) {
    const args = ['--format', 'json', '--level', level], env = {}
    if (this.env.GITHUB_TOKEN) env.GH_TOKEN = this.env.GITHUB_TOKEN
    if (model) { args.push('--model', model); env[provider(model)[1]] = this.env[provider(model)[1]] }
    // Every reader gets the same warnings: a second level rewords the risks of the first instead of looking again.
    const [earlier] = model ? this.sql(`SELECT report FROM reviews WHERE url = ? COLLATE NOCASE AND model = ? AND state = 'done' AND explained
      ORDER BY finished DESC LIMIT 1`, url, model) : []
    if (earlier) args.push('--same-risks-as', '-')
    const started = Date.now()
    let result
    try { result = await run([...args, url], env, earlier?.report, () => { this.asked = id }) } catch (e) { result = { code: 1, out: '', log: String(e), refused: '' } }
    const seconds = Math.round((Date.now() - started) / 1000)
    if (result.code === 0) {
      const report = JSON.parse(result.out)
      this.sql("UPDATE reviews SET state = 'done', explained = ?, title = ?, recommendation = ?, report = ?, finished = ? WHERE id = ?",
        report.explained_by ? 1 : 0, report.title, report.recommendation.status, result.out, Date.now(), id)
      const [, input, output] = result.log.match(/used (\d+) input and (\d+) output tokens/) || []
      console.log(JSON.stringify({ event: 'review', id, seconds, model, explained: !!report.explained_by, input: Number(input) || 0, output: Number(output) || 0 }))
      return
    }
    const why = result.refused ? 'PRism can only review public pull requests.'
      : /rate limit/.test(result.log) ? `${url.startsWith('https://gitlab.com/') ? 'GitLab' : 'GitHub'} is limiting requests right now. Please try again later.`
      : /larger than/.test(result.log) ? 'This pull request is too large to review.'
      : /changed while/.test(result.log) ? 'The pull request changed while PRism was reading it. Please start again.'
      : 'PRism could not read this pull request. Check that the link works and the repository is public.'
    // Nothing was sent to the model, so this attempt does not count.
    this.sql("UPDATE reviews SET state = 'failed', error = ?, finished = ? WHERE id = ?", why, Date.now(), id)
    this.sql('UPDATE requests SET counted = 0 WHERE review = ?', id)
    console.error(JSON.stringify({ event: 'review_failed', id, seconds, code: result.code, reason: why, log: result.log.slice(-400) }))
  }
}
