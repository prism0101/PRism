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
  return `<!doctype html><html lang="en"><head><title>Sign in · PRism</title>
  <meta name="viewport" content="width=device-width,initial-scale=1"><meta charset="utf-8">
  <style>:root{color-scheme:light dark}*{box-sizing:border-box}body{margin:0;display:grid;place-items:center;min-height:100svh;background:light-dark(#f6f8fa,#0d1117);font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans",Helvetica,Arial,sans-serif;color:light-dark(#1f2328,#f0f6fc)}main{width:min(92%,380px);padding:32px;background:light-dark(#fff,#151b23);border:1px solid light-dark(#d1d9e0,#3d444d);border-radius:6px}h1{font-size:20px;font-weight:600;margin:24px 0 4px}b{font-size:18px}p,small{color:light-dark(#59636e,#9198a1);margin:0}[role=alert]{margin-top:16px;padding:10px 12px;border-radius:6px;color:light-dark(#855a00,#e3b341);background:light-dark(#fff8c5,#332a12)}button{border:0;color:#fff;background:light-dark(#5b3fd1,#6e56cf);width:100%;height:40px;border-radius:6px;font:600 14px system-ui;cursor:pointer;margin:20px 0 16px}button:hover{filter:brightness(.9)}button:focus-visible,a:focus-visible{outline:2px solid light-dark(#5b3fd1,#b3a4ff);outline-offset:2px}a{color:light-dark(#5b3fd1,#b3a4ff)}small{display:block;font-size:12px;margin-bottom:16px}svg{vertical-align:middle;margin-right:6px}</style></head>
  <body><main><b><svg width="34" height="34" viewBox="0 0 36 36" aria-hidden="true"><path fill="#7652e4" d="M18 1 1 32h34Z"/><path fill="#bbbaff" d="M18 1v19L1 32Z"/><path fill="#433599" d="m18 20 17 12H1Z"/></svg> PRism</b>
  <h1>Sign in to your workspace</h1><p>Explore sample pull requests, assess customer impact and prepare a review brief.</p>
  ${message ? '<p role="alert">' + message + '</p>' : ''}
  ${enabled ? '<form method="post" action="/api/auth?action=login"><button>Continue with GitHub</button></form>' : ''}
  <small>PRism uses your public GitHub identity. No repository permissions requested. The session lasts up to eight hours.</small>
  <p><a href="https://github.com/sredeepak/PRism">View the source</a></p></main></body></html>`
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

