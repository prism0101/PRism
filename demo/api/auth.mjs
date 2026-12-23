import { randomBytes, createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { sealData, unsealData } from 'iron-session'

const origin = 'https://prism.deepak.live'
const callback = origin + '/api/auth'
const session = '__Host-prism'
const pending = '__Host-prism-login'
const token = () => randomBytes(32).toString('base64url')
const cookie = (key, value, ttl) =>
  key + '=' + value + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + ttl

function signIn(message, enabled = true) {
  return readFileSync(process.cwd() + '/signin.html', 'utf8')
    .replace('<!--message-->', message ? '<p role="alert">' + message + '</p>' : '')
    .replaceAll('<!--form-->', enabled ? '<form method="post" action="/api/auth?action=login"><button>Continue with GitHub</button></form>' : '')
}

export default async function handle(req, res) {
  const { GITHUB_CLIENT_ID: client, GITHUB_CLIENT_SECRET: secret, SESSION_SECRET: password } = process.env
  res.setHeader('Cache-Control', 'private, no-store')
  // Not no-referrer: browsers would then send "Origin: null" with our own forms, and the check below rejects that.
  res.setHeader('Referrer-Policy', 'same-origin')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self' https://github.com")
  function send(status, body) {
    res.statusCode = status
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.end(body)
  }
  function redirect(location) {
    res.setHeader('Location', location)
    send(303, '')
  }
  const query = new URL(req.url, origin).searchParams
  const incoming = (req.headers.cookie || '').split(/;\s*/)
  async function read(key, ttl) {
    const raw = incoming.find(x => x.startsWith(key + '='))?.slice(key.length + 1)
    if (!raw) return {}
    try { return await unsealData(raw, { password, ttl }) }
    catch { return {} }
  }
  const clear = key => cookie(key, '', 0)
  if (req.headers.host !== 'prism.deepak.live') return redirect(origin + '/')
  if (!client || !secret || !password || password.length < 32)
    return send(503, signIn('GitHub sign-in is awaiting configuration.', false))
  try {
    if (req.method === 'POST') {
      if (req.headers.origin !== origin) return send(403, 'Invalid origin')
      if (query.get('action') === 'logout') {
        res.setHeader('Set-Cookie', [clear(session), clear(pending)])
        return redirect('/')
      }
      if (query.get('action') !== 'login') return send(400, 'Unknown action')
      const state = token(), verifier = token()
      const params = new URLSearchParams({
        client_id: client, redirect_uri: callback, state, scope: '',
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        code_challenge_method: 'S256'
      })
      const data = await sealData({ state, verifier }, { password, ttl: 600 })
      res.setHeader('Set-Cookie', cookie(pending, data, 600))
      return redirect('https://github.com/login/oauth/authorize?' + params)
    }
    if (req.method !== 'GET') return send(405, 'Method not allowed')
    if (query.has('code') || query.has('state') || query.has('error')) {
      const flow = await read(pending, 600)
      res.setHeader('Set-Cookie', clear(pending))
      if (!flow.state || flow.state !== query.get('state') || !flow.verifier)
        return send(400, signIn('This login request expired. Please try again.'))
      if (query.has('error') || !query.get('code'))
        return send(403, signIn('GitHub sign-in was cancelled.'))
      const exchange = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
        headers: { Accept: 'application/json' },
        body: new URLSearchParams({ client_id: client, client_secret: secret,
          code: query.get('code'), redirect_uri: callback, code_verifier: flow.verifier })
      })
      if (!exchange.ok) throw Error()
      const grant = await exchange.json()
      if (!grant.access_token || grant.scope) throw Error()
      const profile = await fetch('https://api.github.com/user', {
        redirect: 'error', signal: AbortSignal.timeout(8000),
        headers: { Authorization: 'Bearer ' + grant.access_token, 'User-Agent': 'PRism-review' }
      })
      if (!profile.ok) throw Error()
      const { login, id } = await profile.json()
      if (!Number.isSafeInteger(id) || typeof login !== 'string' || !/^[a-zA-Z0-9-]{1,39}$/.test(login)) throw Error()
      const data = await sealData({ login, id }, { password, ttl: 28800 })
      res.setHeader('Set-Cookie', [clear(pending), cookie(session, data, 28800)])
      return redirect('/')
    }
    const user = await read(session, 28800)
    if (!user.id || !user.login) return send(200, signIn(''))
    const workspace = readFileSync(process.cwd() + '/workspace.html', 'utf8')
    return send(200, workspace.replace('<div class="bottom">', '<div class="bottom"><div class="row"><span class="avatar" aria-hidden="true">' + user.login[0] +
      '</span><strong>@' + user.login + '</strong></div><form action="/api/auth?action=logout" method="post"><button class="btn">Sign out</button></form>'))
  } catch {
    return send(502, signIn('Sign-in could not be completed. Please retry.'))
  }
}

