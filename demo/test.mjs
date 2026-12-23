import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import handler from './api/auth.mjs'
import { sealData } from 'iron-session'
const host = 'prism.deepak.live', origin = 'https://' + host
const password = randomBytes(32).toString('hex')
Object.assign(process.env, { SESSION_SECRET: password, GITHUB_CLIENT_ID: 'test', GITHUB_CLIENT_SECRET: 'fixture' })
async function call(url = '/', cookie = '', method = 'GET', from = origin) {
  const res = { setHeader(k,v){ this[k]=v }, end(v){ this.body=v } }
  await handler({ url, method, headers:{host,cookie,origin:from} }, res)
  assert.equal(res['Cache-Control'],'private, no-store')
  // With no-referrer, browsers send "Origin: null" and sign-in and sign-out are rejected.
  assert.equal(res['Referrer-Policy'],'same-origin')
  return res
}
assert.match((await call()).body,/Continue with GitHub/)
assert.equal((await call('/api/auth?action=login','','POST','https://example.com')).statusCode,403)
assert.equal((await call('/api/auth?action=login','','POST','null')).statusCode,403)
const start = await call('/api/auth?action=login','','POST')
const flow = start['Set-Cookie'].split(';')[0], params = new URL(start.Location).searchParams
assert.equal(params.get('scope'),'')
assert.equal(params.get('code_challenge_method'),'S256')
const cb='/api/auth?state='+params.get('state')
assert.equal((await call(cb+'&error=access_denied',flow)).statusCode,403)
assert.equal((await call('/api/auth?code=123&state=invalid',flow)).statusCode,400)
assert.equal((await call(cb+'&code=123')).statusCode,400)
global.fetch = async url => Response.json(url.endsWith('/user')?{id:1,login:'demo'}:{access_token:'fake',scope:''})
const login=await call(cb+'&code=test',flow)
assert.equal(login.statusCode,303)
const session=login['Set-Cookie'][1].split(';')[0]
assert.match(login['Set-Cookie'][1],/HttpOnly; Secure; SameSite=Lax/)
const page=await call('/',session)
assert.match(page.body,/@demo/)
assert.match(page.body,/Sign out/)
assert.doesNotMatch((await call('/',session.slice(0,30))).body,/Sample reviews/)
const expired=await sealData({id:1,login:'test'},{password,ttl:-300})
assert.doesNotMatch((await call('/','__Host-prism='+expired)).body,/Sample reviews/)
assert.match((await call('/api/auth?action=logout',session,'POST'))['Set-Cookie'][0],/Max-Age=0/)
global.fetch=async()=>Response.json({error:'bad_verification_code'})
assert.equal((await call(cb+'&code=bad',flow)).statusCode,502)
delete process.env.GITHUB_CLIENT_SECRET
assert.equal((await call()).statusCode,503)
console.log('All simulated sign-in and access checks passed')
