import { randomBytes, createHash, createPrivateKey, createPublicKey, hkdfSync, sign } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { sealData, unsealData } from 'iron-session'
import { accounts, tools, credentials, ready, redeem, identify, projects, ticket, notify, Problem } from '../providers.mjs'

const origin = 'https://prism.deepak.live'
const reviews = process.env.REVIEWS_URL || 'https://prism-reviews.tasksbot01.workers.dev/'
const session = '__Host-prism'
const pending = '__Host-prism-login'
const token = () => randomBytes(32).toString('base64url')
const cookie = (key, value, ttl) =>
  key + '=' + value + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + ttl
const clear = key => cookie(key, '', 0)
// Jira tokens can outgrow one cookie, so a connection is stored in up to three parts.
const parts = key => [0, 1, 2].map(i => '__Host-prism-' + key + i)
const forget = key => parts(key).map(clear)
const safe = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';')
// Not the working directory: on Vercel that is the repository root, not this folder.
const page = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8')

// The review service trusts requests signed with this key and knows only its public half.
// It is derived from the session secret, so there is no second secret to manage.
function signingKey(password) {
  const seed = Buffer.from(hkdfSync('sha256', password, '', 'prism-reviews', 32))
  return createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]), format: 'der', type: 'pkcs8' })
}
async function review(password, owner, { do: action, id, url, level }) {
  if (!['submit', 'read', 'list'].includes(action)) throw new Problem(400, 'Unknown request')
  const body = JSON.stringify({ action, owner, id, url, level }), time = String(Date.now())
  if (body.length > 3000) throw new Problem(400, 'That link is too long.')
  let reply, answer
  try {
    reply = await fetch(reviews, {
      method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { 'Content-Type': 'application/json', 'X-PRism-Time': time, 'X-PRism-Signature': sign(null, Buffer.from(time + '.' + body), signingKey(password)).toString('base64url') }
    })
    answer = await reply.json()
  } catch { throw new Problem(502, 'The review service did not answer. Please try again.') }
  if (reply.status === 403) throw new Problem(502, 'The review service is not set up yet.')
  if (!reply.ok) throw new Problem(reply.status, typeof answer.error === 'string' ? answer.error : 'The review could not be started.')
  return answer
}

function signIn(message) {
  const forms = ready(accounts).map(key => `<form method="post" action="/api/auth?action=login&amp;with=${key}"><button><svg aria-hidden="true"><use href="#${key}"/></svg>Continue with ${accounts[key].name}</button></form>`).join('')
  return page('signin.html')
    .replace('<!--message-->', message ? '<p role="alert">' + message + '</p>' : '')
    .replaceAll('<!--form-->', forms)
}

export default async function handle(req, res) {
  const password = process.env.SESSION_SECRET
  res.setHeader('Cache-Control', 'private, no-store')
  // Not no-referrer: browsers would then send "Origin: null" with our own forms, and the check below rejects that.
  res.setHeader('Referrer-Policy', 'same-origin')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  // Browsers apply form-action to every redirect after a form, so it lists each service's own sign-in hosts too.
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self' https://github.com https://gitlab.com https://bitbucket.org https://login.microsoftonline.com https://login.live.com https://auth.atlassian.com https://id.atlassian.com https://slack.com https://*.slack.com")
  function send(status, body, type = 'text/html') {
    res.statusCode = status
    res.setHeader('Content-Type', type + '; charset=utf-8')
    res.end(body)
  }
  const json = (status, body) => send(status, JSON.stringify(body), 'application/json')
  function redirect(location) {
    res.setHeader('Location', location)
    send(303, '')
  }
  const query = new URL(req.url, origin).searchParams
  const incoming = (req.headers.cookie || '').split(/;\s*/)
  const raw = key => incoming.find(x => x.startsWith(key + '='))?.slice(key.length + 1) || ''
  async function open(value, ttl) {
    if (!value) return {}
    try { return await unsealData(value, { password, ttl }) }
    catch { return {} }
  }
  const closed = message => signIn(message).replace(/<form.*?<\/form>/g, '')
  // A pull request's preview shows the landing page, so a build can be checked before it goes live.
  if (process.env.VERCEL_ENV === 'preview') return send(200, closed('This is a preview. Sign in at prism.deepak.live.'))
  if (req.headers.host !== 'prism.deepak.live') return redirect(origin + '/')
  if (!ready(accounts).length || !password || password.length < 32)
    return send(503, closed('Sign-in is awaiting configuration.'))

  if (req.method === 'GET' && query.get('action') === 'key')
    return send(200, createPublicKey(signingKey(password)).export({ format: 'jwk' }).x, 'text/plain')

  const user = await open(raw(session), 28800)
  const owner = user.id && user.login ? (user.via || 'github') + ':' + user.id : ''
  // A connection only opens for the person who made it, even if another account signs in on this browser.
  async function connection(key) {
    const saved = owner ? await open(parts(key).map(raw).join(''), 28800) : {}
    return saved.owner === owner && saved.until > Date.now() ? saved : null
  }
  async function begin(kind, list) {
    const key = query.get('with') || (kind === 'login' ? 'github' : '')
    if (!Object.hasOwn(list, key) || !credentials(key)) return send(400, 'Unknown service')
    const service = list[key], state = token(), verifier = token()
    const params = new URLSearchParams({ client_id: credentials(key).client, response_type: 'code', state, ...service.params })
    if (service.pkce) {
      params.set('code_challenge', createHash('sha256').update(verifier).digest('base64url'))
      params.set('code_challenge_method', 'S256')
    }
    const data = await sealData({ state, verifier, kind, key, owner: kind === 'connect' ? owner : '' }, { password, ttl: 600 })
    res.setHeader('Set-Cookie', cookie(pending, data, 600))
    return redirect(service.authorize + '?' + params)
  }

  try {
    if (req.method === 'POST') {
      if (req.headers.origin !== origin) return send(403, 'Invalid origin')
      const action = query.get('action')
      if (action === 'logout') {
        res.setHeader('Set-Cookie', [clear(session), clear(pending), ...Object.keys(tools).flatMap(forget)])
        return redirect('/')
      }
      if (action === 'login') return await begin('login', accounts)
      if (action === 'connect' || action === 'disconnect') {
        if (!owner) return redirect('/')
        if (action === 'connect') return await begin('connect', tools)
        if (!Object.hasOwn(tools, query.get('with'))) return send(400, 'Unknown service')
        res.setHeader('Set-Cookie', forget(query.get('with')))
        return redirect('/#integrations')
      }
      const act = { projects: ['jira', projects], ticket: ['jira', ticket], notify: ['slack', notify] }
      if (action !== 'review' && !Object.hasOwn(act, action)) return send(400, 'Unknown action')
      try {
        if (!owner) throw new Problem(401, 'Your session ended. Reload the page to sign in.')
        if (!req.body || typeof req.body !== 'object') throw new Problem(400, 'The request was empty.')
        if (action === 'review') return json(200, await review(password, owner, req.body))
        const [key, run] = act[action], saved = await connection(key)
        if (!saved) throw new Problem(401, tools[key].name + ' needs to be connected again.')
        return json(200, await run(saved, req.body))
      } catch (e) {
        return json(e instanceof Problem ? e.status : 502, { error: e instanceof Problem ? e.message : 'Something went wrong. Please retry.' })
      }
    }
    if (req.method !== 'GET') return send(405, 'Method not allowed')
    if (query.has('code') || query.has('state') || query.has('error')) {
      const flow = await open(raw(pending), 600)
      res.setHeader('Set-Cookie', clear(pending))
      if (!flow.state || flow.state !== query.get('state') || !flow.verifier)
        return send(400, signIn('This login request expired. Please try again.'))
      const denied = query.has('error') || !query.get('code')
      if (flow.kind === 'connect') {
        if (!owner || flow.owner !== owner) return redirect('/#integrations/failed')
        if (denied) return redirect('/#integrations/cancelled')
        try {
          const service = tools[flow.key]
          const { ttl, ...kept } = await service.keep(await redeem(flow.key, service, query.get('code'), flow.verifier))
          const sealed = await sealData({ ...kept, owner, until: Date.now() + ttl * 1000 }, { password, ttl: 28800 })
          const pieces = sealed.match(/.{1,3500}/g), names = parts(flow.key)
          if (pieces.length > names.length) throw Error()
          res.setHeader('Set-Cookie', [clear(pending), ...names.map((n, i) => pieces[i] ? cookie(n, pieces[i], ttl) : clear(n))])
          return redirect('/#integrations/' + flow.key)
        } catch { return redirect('/#integrations/failed') }
      }
      const service = accounts[flow.key]
      if (denied) return send(403, signIn(service.name + ' sign-in was cancelled.'))
      const person = await identify(service, await redeem(flow.key, service, query.get('code'), flow.verifier))
      const data = await sealData({ ...person, via: flow.key }, { password, ttl: 28800 })
      res.setHeader('Set-Cookie', [clear(pending), cookie(session, data, 28800)])
      return redirect('/')
    }
    if (!owner) return send(200, signIn(''))
    const state = {}
    for (const key of Object.keys(tools)) state[key] = { ready: !!credentials(key), label: (await connection(key))?.label || '' }
    const account = '<div class="bottom"><div class="row"><span class="avatar" aria-hidden="true">' + safe([...user.login][0]) +
      '</span><div><strong>' + (user.via === 'azure' ? '' : '@') + safe(user.login) + '</strong><br>' + accounts[user.via || 'github'].name + '</div></div><form action="/api/auth?action=logout" method="post"><button class="btn">Sign out</button></form>'
    return send(200, page('workspace.html').replace('<div class="bottom">', () => account)
      .replace('/*tools*/null', () => JSON.stringify(state).replaceAll('<', '\\u003c')))
  } catch {
    return send(502, signIn('Sign-in could not be completed. Please retry.'))
  }
}
