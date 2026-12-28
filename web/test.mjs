import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { randomBytes, createPublicKey, verify } from 'node:crypto'
import handler from './api/auth.mjs'
import { sealData } from 'iron-session'
const host = 'prism.deepak.live', origin = 'https://' + host
const password = randomBytes(32).toString('hex')
Object.assign(process.env, { SESSION_SECRET: password, GITHUB_CLIENT_ID: 'test', GITHUB_CLIENT_SECRET: 'fixture' })
async function call(url = '/', cookie = '', method = 'GET', from = origin, body) {
  const res = { setHeader(k,v){ this[k]=v }, end(v){ this.body=v } }
  await handler({ url, method, body, headers:{host,cookie,origin:from} }, res)
  assert.equal(res['Cache-Control'],'private, no-store')
  // With no-referrer, browsers send "Origin: null" and sign-in and sign-out are rejected.
  assert.equal(res['Referrer-Policy'],'same-origin')
  return res
}
const homepage = await call()
const landing = homepage.body
assert.equal(homepage['X-Robots-Tag'], undefined)
const siteMetadata = JSON.parse(landing.match(/<script type="application\/ld\+json">([^]*?)<\/script>/)[1])
assert.equal(siteMetadata['@type'], 'WebSite')
assert.equal(siteMetadata.name, 'PRism')
assert.equal(siteMetadata.url, origin + '/')
assert.equal(siteMetadata.about.codeRepository, 'https://github.com/prism0101/PRism')
assert.ok(landing.includes('<link rel="canonical" href="' + origin + '/">'))
assert.ok(landing.includes('href="https://github.com/prism0101/PRism"'))
assert.equal((await call('/?code=unused'))['X-Robots-Tag'], 'noindex')
const asset = file => readFileSync(new URL('./public/' + file, import.meta.url), 'utf8')
const guidePath = '/pull-request-review.html'
const guide = asset(guidePath.slice(1))
assert.ok(landing.includes('href="' + guidePath + '"'))
assert.ok(guide.includes('<link rel="canonical" href="' + origin + guidePath + '">'))
assert.ok(guide.includes('href="' + siteMetadata.about.codeRepository + '"'))
const rules = asset('robots.txt')
assert.ok(rules.split('\n').includes('Allow: ' + guidePath + '$'))
assert.match(rules, /^Allow: \/\$/m)
assert.match(rules, /^Disallow: \/$/m)
assert.ok(rules.includes('Sitemap: ' + origin + '/sitemap.xml'))
assert.deepEqual([...asset('sitemap.xml').matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1]), [origin + '/', origin + guidePath])
assert.match(landing,/<dialog id="login"[^]*?Continue with GitHub[^]*?<\/dialog>/)
assert.match(landing,/href="#handoff"/)
assert.match(landing,/id="trace"/)
assert.match(landing,/href="#chat"/)
assert.match(landing,/<textarea id="chat-text"[^>]+readonly/)
assert.match(landing,/id="chat-copy"/)
assert.match(landing,/popovertarget="browse-links"/)
for(const panel of ['in-chat','in-editor','in-shell']){
  assert.ok(landing.includes('aria-controls="'+panel+'"'))
  assert.ok(landing.includes('id="'+panel+'"'))
}
assert.ok(landing.indexOf('id="flow"')<landing.indexOf('id="stage"'))
assert.match(landing,/Watch the change run/)
assert.match(landing,/id="price-tabs"[^]*?id="catalog-price"[^]*?id="cache-price"[^]*?id="shopper-price"/)
assert.doesNotMatch(landing,/id="pm-summary"/)
assert.doesNotMatch(landing,/id="(who|level)"/)
process.env.VERCEL_ENV = 'preview'
const preview = await call('/api/auth?action=login','','POST')
assert.equal(preview.statusCode,200)
assert.equal(preview['X-Robots-Tag'], 'noindex')
assert.match(preview.body,/This is a preview/)
assert.match(preview.body,/class="demo-link" href="#flow"/)
assert.match(asset('pull-request-review.html'),/<details><summary>Should the app retry[?]<\/summary>/)
assert.match(preview.body,/id="handoff"/)
assert.doesNotMatch(preview.body,/Continue with GitHub/)
assert.ok(!preview.body.includes('<form') && !preview.Location && !preview['Set-Cookie'])
delete process.env.VERCEL_ENV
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
assert.equal(page['X-Robots-Tag'], 'noindex')
assert.match(page.body,/@demo/)
for (const id of ['finder','priority','scope','order','query','refresh']) {
  assert.ok(page.body.includes('id="'+id+'"'))
}
assert.match(page.body,/id="pm-summary"[^>]+hidden/)
assert.match(page.body,/id="pm-headline"/)
assert.match(page.body,/Sign out/)
assert.doesNotMatch(page.body,/id="(mylevel|levels|level|r-levels)"/)
assert.ok(!page.body.includes('<!--account-->')&&!page.body.includes('<!--initial-->'))
assert.doesNotMatch((await call('/',session.slice(0,30))).body,/Sample reviews/)
const expired=await sealData({id:1,login:'test'},{password,ttl:-300})
assert.doesNotMatch((await call('/','__Host-prism='+expired)).body,/Sample reviews/)
assert.match((await call('/api/auth?action=logout',session,'POST'))['Set-Cookie'][0],/Max-Age=0/)

// Other services. Only configured ones are offered, and each asks for no more than a profile.
assert.doesNotMatch((await call()).body,/Continue with GitLab/)
assert.equal((await call('/api/auth?action=login&with=gitlab','','POST')).statusCode,400)
assert.equal((await call('/api/auth?action=login&with=constructor','','POST')).statusCode,400)
for (const k of ['GITLAB','BITBUCKET','AZURE','JIRA','SLACK']) Object.assign(process.env,{[k+'_CLIENT_ID']:'test',[k+'_CLIENT_SECRET']:'fixture'})
const jar = r => [r['Set-Cookie']].flat().map(c=>c.split(';')[0]).filter(c=>!c.endsWith('=')).join('; ')
async function visit(action, key, replies, cookie='') {
  const go = await call(`/api/auth?action=${action}&with=${key}`,cookie,'POST'), to = new URL(go.Location)
  const sent = []
  global.fetch = async (url, options) => { sent.push([url, options]); const hit = Object.keys(replies).find(k=>url.startsWith(k)); assert.ok(hit,url); return Response.json(replies[hit]) }
  const back = await call('/api/auth?code=c&state='+to.searchParams.get('state'),jar(go)+'; '+cookie)
  return { to, back, sent }
}
const gitlab = await visit('login','gitlab',{'https://gitlab.com/oauth/token':{access_token:'t',scope:'read_user'},'https://gitlab.com/api/v4/user':{id:7,username:'lab.dev_1'}})
assert.equal(gitlab.to.host,'gitlab.com'); assert.equal(gitlab.to.searchParams.get('scope'),'read_user')
assert.match((await call('/',jar(gitlab.back))).body,/@lab\.dev_1<\/strong><br>GitLab/)
const broad = await visit('login','gitlab',{'https://gitlab.com/oauth/token':{access_token:'t',scope:'api'}})
assert.equal(broad.back.statusCode,502)
const bucket = await visit('login','bitbucket',{'https://bitbucket.org/site/oauth2/access_token':{access_token:'t'},'https://api.bitbucket.org/2.0/user':{uuid:'{ab-12}',nickname:'<b>$& O\'Dev'}})
assert.match(bucket.sent[0][1].headers.Authorization,/^Basic /)
const bucketPage = (await call('/',jar(bucket.back))).body
assert.ok(bucketPage.includes('@&#60;b&#62;$&#38; O&#39;Dev</strong><br>Bitbucket'))

const azure = await visit('login','azure',{'https://login.microsoftonline.com/common/oauth2/v2.0/token':{access_token:'t',scope:'openid profile'},'https://graph.microsoft.com/oidc/userinfo':{sub:'OLu859SGc2Sr9ZsqbkG-QbeLgJlb41KcdiPoLYNpSFA',name:'Dev One'}})
assert.equal(azure.to.host,'login.microsoftonline.com'); assert.equal(azure.to.searchParams.get('scope'),'openid profile')
assert.match((await call('/',jar(azure.back))).body,/<strong>Dev One<\/strong><br>Azure DevOps/)

// Jira and Slack need a session, stay with the person who connected them, and reject anything unexpected.
const site = {id:'cloud-1',name:'Acme',url:'https://acme.atlassian.net',scopes:['write:jira-work']}
const big = 'j'.repeat(4000), atlassian = {'https://auth.atlassian.com/oauth/token':{access_token:big,expires_in:3600},'https://api.atlassian.com/oauth/token/accessible-resources':[site]}
assert.equal((await call('/api/auth?action=connect&with=jira','','POST')).Location,'/')
const jira = await visit('connect','jira',atlassian,session)
assert.equal(jira.back.Location,'/#integrations/jira')
for (const c of jira.back['Set-Cookie']) assert.ok(c.length<4096)
const withJira = session+'; '+jar(jira.back)
assert.match((await call('/',withJira)).body,/"jira":\{"ready":true,"label":"Acme"\}/)
assert.ok(!(await call('/',withJira)).body.includes(big))
assert.match((await call('/',jar(gitlab.back)+'; '+jar(jira.back))).body,/"jira":\{"ready":true,"label":""\}/)
const send = async (action, body, cookie, from) => { const r = await call('/api/auth?action='+action,cookie,'POST',from,body); return [r.statusCode, r.body[0]==='{'||r.body[0]==='['?JSON.parse(r.body):r.body] }
const fields = {site:'cloud-1',project:'10',type:'2',title:'Old\nprice',message:'One\n\nTwo'}
let calls = []
const answer = (body,status=200) => { calls=[]; global.fetch = async (url,o) => { calls.push([url,o]); return typeof body==='string'?new Response(body,{status}):Response.json(body,{status}) } }
answer({key:'SHOP-7'})
assert.deepEqual(await send('ticket',fields,withJira),[200,{key:'SHOP-7',url:'https://acme.atlassian.net/browse/SHOP-7'}])
assert.equal(calls[0][0],'https://api.atlassian.com/ex/jira/cloud-1/rest/api/3/issue')
assert.equal(JSON.parse(calls[0][1].body).fields.summary,'Old price')
assert.equal(JSON.parse(calls[0][1].body).fields.description.content.length,3)
answer({key:'SHOP-7'})
assert.equal((await send('ticket',fields,withJira,'https://example.com'))[0],403)
assert.equal((await send('ticket',fields,session))[0],401)
assert.equal((await send('ticket',fields,jar(jira.back)))[0],401)
assert.equal((await send('ticket',{...fields,site:'../other'},withJira))[0],400)
assert.equal((await send('ticket',{...fields,project:'10/x'},withJira))[0],400)
assert.equal((await send('ticket',{...fields,title:' '},withJira))[0],400)
assert.equal((await send('ticket',undefined,withJira))[0],400)
assert.equal(calls.length,0)
answer({errors:{customfield_1:'Team is required.'}},400)
assert.match((await send('ticket',fields,withJira))[1].error,/Team is required/)
answer({},401); assert.equal((await send('ticket',fields,withJira))[0],401)
global.fetch = async () => { throw Error('timeout') }
assert.match((await send('ticket',fields,withJira))[1].error,/ticket may exist/)
answer({values:[{id:'10',name:'Shop',key:'SHOP',issueTypes:[{id:'2',name:'Bug'},{id:'3',name:'Sub',subtask:true}]},{id:'11',name:'Empty',key:'E'}]})
assert.deepEqual(await send('projects',{},withJira),[200,[{site:'cloud-1',id:'10',name:'Shop (SHOP)',types:[{id:'2',name:'Bug'}]}]])

const slackReply = url => ({'https://slack.com/api/oauth.v2.access':{ok:true,team:{name:'Acme</script>'},incoming_webhook:{channel:'#dev',url}}})
const slack = await visit('connect','slack',slackReply('https://hooks.slack.com/services/T/B/x'),session)
assert.equal(slack.to.searchParams.get('scope'),'incoming-webhook')
const withSlack = session+'; '+jar(slack.back)
assert.ok((await call('/',withSlack)).body.includes('#dev in Acme\\u003c/script>'))
assert.ok(!(await call('/',withSlack)).body.includes('hooks.slack.com'))
answer('ok')
assert.equal((await send('notify',{message:'<!channel> hi & bye'},withSlack))[0],200)
assert.equal(JSON.parse(calls[0][1].body).text,'&lt;!channel&gt; hi &amp; bye')
answer('no_service',404); assert.equal((await send('notify',{message:'hi'},withSlack))[0],401)
assert.equal((await visit('connect','slack',slackReply('https://evil.example/x'),session)).back.Location,'/#integrations/failed')
// A connection started by one person cannot finish in another person's session.
const mixed = await call('/api/auth?action=connect&with=slack',session,'POST')
assert.equal((await call('/api/auth?code=c&state='+new URL(mixed.Location).searchParams.get('state'),jar(mixed)+'; '+jar(gitlab.back))).Location,'/#integrations/failed')
assert.equal((await call('/api/auth?action=disconnect&with=jira',withJira,'POST'))['Set-Cookie'].length,3)
assert.equal((await call('/api/auth?action=logout',withJira,'POST'))['Set-Cookie'].length,8)
// Hosted reviews: the site signs each request with the visitor's verified account, whatever the page sent.
const publicKey = createPublicKey({ format:'jwk', key:{ kty:'OKP', crv:'Ed25519', x:(await call('/api/auth?action=key')).body } })
answer({id:'r1'},202)
const ask = {do:'submit',url:'https://github.com/a/b/pull/1',level:'expert',owner:'github:99'}
assert.deepEqual(await send('review',ask,session),[200,{id:'r1'}])
const [to, sent] = calls[0]
assert.equal(new URL(to).protocol,'https:')
assert.equal(JSON.parse(sent.body).owner,'github:1')
assert.ok(verify(null,Buffer.from(sent.headers['X-PRism-Time']+'.'+sent.body),publicKey,Buffer.from(sent.headers['X-PRism-Signature'],'base64url')))
answer({error:'Daily limit'},429); assert.deepEqual(await send('review',ask,session),[429,{error:'Daily limit'}])
answer({error:'Not allowed'},403); assert.match((await send('review',ask,session))[1].error,/not set up/)
answer({})
assert.equal((await send('review',ask,''))[0],401)
assert.equal((await send('review',ask,session,'https://example.com'))[0],403)
assert.equal((await send('review',{do:'delete'},session))[0],400)
assert.equal(calls.length,0)
global.fetch=async()=>Response.json({error:'bad_verification_code'})
assert.equal((await call(cb+'&code=bad',flow)).statusCode,502)
for (const k of ['GITHUB','GITLAB','BITBUCKET','AZURE']) delete process.env[k+'_CLIENT_SECRET']
assert.equal((await call()).statusCode,503)
console.log('All simulated sign-in, access and integration checks passed')
