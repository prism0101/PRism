// Where each service signs people in, and the least access PRism can ask for.
const site = 'https://prism.deepak.live/api/auth'

// Sign-in: PRism reads one profile, keeps the name and ID, and throws the token away.
export const accounts = {
  github: {
    name: 'GitHub', authorize: 'https://github.com/login/oauth/authorize', token: 'https://github.com/login/oauth/access_token',
    params: { redirect_uri: site, scope: '' }, exchange: { redirect_uri: site }, pkce: true,
    allowed: grant => !grant.scope,
    profile: 'https://api.github.com/user', person: p => ({ id: p.id, login: p.login })
  },
  gitlab: {
    name: 'GitLab', authorize: 'https://gitlab.com/oauth/authorize', token: 'https://gitlab.com/oauth/token',
    params: { redirect_uri: site, scope: 'read_user' }, exchange: { redirect_uri: site }, pkce: true,
    allowed: grant => grant.scope === 'read_user',
    profile: 'https://gitlab.com/api/v4/user', person: p => ({ id: p.id, login: p.username })
  },
  // Bitbucket takes its callback and permissions from the registered consumer, not from the request.
  bitbucket: {
    name: 'Bitbucket', authorize: 'https://bitbucket.org/site/oauth2/authorize', token: 'https://bitbucket.org/site/oauth2/access_token',
    params: {}, exchange: {}, basic: true, allowed: () => true,
    profile: 'https://api.bitbucket.org/2.0/user', person: p => ({ id: p.uuid, login: p.username || p.nickname })
  },
  // Azure DevOps signs people in through Microsoft Entra ID; its own OAuth no longer takes new apps.
  azure: {
    name: 'Azure DevOps', authorize: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize', token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    params: { redirect_uri: site, scope: 'openid profile' }, exchange: { redirect_uri: site }, pkce: true, allowed: () => true,
    profile: 'https://graph.microsoft.com/oidc/userinfo', person: p => ({ id: p.sub, login: p.name })
  }
}

// Tools a signed-in reviewer can connect. `keep` picks what goes into their encrypted cookie.
export const tools = {
  jira: {
    name: 'Jira', authorize: 'https://auth.atlassian.com/authorize', token: 'https://auth.atlassian.com/oauth/token',
    params: { audience: 'api.atlassian.com', scope: 'read:jira-work write:jira-work', redirect_uri: site, prompt: 'consent' },
    exchange: { redirect_uri: site },
    async keep(grant) {
      const found = await ask('https://api.atlassian.com/oauth/token/accessible-resources', { headers: bearer(grant.access_token) })
      if (!found.ok) throw Error()
      const sites = (await found.json()).filter(s => s.scopes?.includes('write:jira-work') && /^[\w-]{1,64}$/.test(s.id) && /^https:\/\/[^/\s]+$/.test(s.url))
        .slice(0, 5).map(({ id, name, url }) => ({ id, name, url }))
      if (!grant.access_token || !sites.length) throw Error()
      return { token: grant.access_token, sites, label: sites.map(s => s.name).join(', '), ttl: Math.min(grant.expires_in || 3600, 28800) }
    }
  },
  slack: {
    name: 'Slack', authorize: 'https://slack.com/oauth/v2/authorize', token: 'https://slack.com/api/oauth.v2.access',
    params: { scope: 'incoming-webhook', redirect_uri: site }, exchange: { redirect_uri: site },
    async keep(grant) {
      const hook = grant.incoming_webhook
      if (!grant.ok || !hook?.url?.startsWith('https://hooks.slack.com/')) throw Error()
      return { hook: hook.url, label: hook.channel + (grant.team?.name ? ' in ' + grant.team.name : ''), ttl: 28800 }
    }
  }
}

const bearer = token => ({ Authorization: 'Bearer ' + token, Accept: 'application/json' })
export const ask = (url, options = {}) => fetch(url, { redirect: 'error', signal: AbortSignal.timeout(8000), ...options })

export function credentials(key) {
  const client = process.env[key.toUpperCase() + '_CLIENT_ID'], secret = process.env[key.toUpperCase() + '_CLIENT_SECRET']
  return client && secret ? { client, secret } : null
}
export const ready = list => Object.keys(list).filter(credentials)

export async function redeem(key, service, code, verifier) {
  const { client, secret } = credentials(key)
  const form = { grant_type: 'authorization_code', code, ...service.exchange }
  const headers = { Accept: 'application/json' }
  if (service.pkce) form.code_verifier = verifier
  if (service.basic) headers.Authorization = 'Basic ' + Buffer.from(client + ':' + secret).toString('base64')
  else Object.assign(form, { client_id: client, client_secret: secret })
  const reply = await ask(service.token, { method: 'POST', headers, body: new URLSearchParams(form) })
  if (!reply.ok) throw Error()
  return reply.json()
}

export async function identify(service, grant) {
  if (!grant.access_token || !service.allowed(grant)) throw Error()
  const reply = await ask(service.profile, { headers: { ...bearer(grant.access_token), 'User-Agent': 'PRism-review' } })
  if (!reply.ok) throw Error()
  const { id, login } = service.person(await reply.json())
  if (!(Number.isSafeInteger(id) || /^(\{[\w-]{1,64}\}|[\w-]{20,64})$/.test(id)) || typeof login !== 'string' || !login || login.length > 255) throw Error()
  return { id, login }
}

// A problem worth showing to the reviewer, as opposed to an unexpected failure.
export class Problem extends Error {
  constructor(status, message) { super(message); this.status = status }
}
const text = (value, limit, what) => {
  if (typeof value !== 'string' || !value.trim() || value.length > limit) throw new Problem(400, `Enter ${what} of up to ${limit} characters.`)
  return value.trim()
}
const lapsed = name => new Problem(401, name + ' needs to be connected again.')

export async function projects(jira) {
  const lists = await Promise.all(jira.sites.map(async site => {
    const reply = await ask(`https://api.atlassian.com/ex/jira/${site.id}/rest/api/3/project/search?action=create&expand=issueTypes&orderBy=name&maxResults=50`, { headers: bearer(jira.token) })
    if (reply.status === 401) throw lapsed('Jira')
    if (!reply.ok) throw new Problem(502, 'Jira did not return its projects. Please retry.')
    return (await reply.json()).values.map(p => ({
      site: site.id, id: p.id, name: `${p.name} (${p.key})` + (jira.sites.length > 1 ? ' on ' + site.name : ''),
      types: (p.issueTypes || []).filter(t => !t.subtask).map(t => ({ id: t.id, name: t.name }))
    })).filter(p => p.types.length)
  }))
  return lists.flat()
}

export async function ticket(jira, body) {
  const site = jira.sites.find(s => s.id === body.site)
  if (!site || !/^\d{1,20}$/.test(body.project) || !/^\d{1,20}$/.test(body.type)) throw new Problem(400, 'Choose a project and a ticket type.')
  const summary = text(body.title, 250, 'a title').replace(/\s+/g, ' ')
  const lines = text(body.message, 8000, 'a description').split('\n')
  const paragraph = line => ({ type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [] })
  let reply
  try {
    reply = await ask(`https://api.atlassian.com/ex/jira/${site.id}/rest/api/3/issue`, {
      method: 'POST', headers: { ...bearer(jira.token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { project: { id: body.project }, issuetype: { id: body.type }, summary, description: { type: 'doc', version: 1, content: lines.map(paragraph) } } })
    })
  } catch { throw new Problem(504, 'Jira did not answer in time. Check the project before retrying, because the ticket may exist.') }
  if (reply.status === 401) throw lapsed('Jira')
  const result = await reply.json().catch(() => ({}))
  if (!reply.ok) {
    const reasons = [...(result.errorMessages || []), ...Object.values(result.errors || {})].join(' ').slice(0, 300)
    throw new Problem(422, 'Jira did not create the ticket. ' + (reasons || 'Check your permissions in that project.'))
  }
  if (!/^[A-Z][A-Z0-9_]*-\d+$/.test(result.key)) throw new Problem(502, 'Jira replied without a ticket number. Check the project before retrying.')
  return { key: result.key, url: site.url + '/browse/' + result.key }
}

export async function notify(slack, body) {
  // Escaping keeps text such as <!channel> from alerting everyone.
  const message = text(body.message, 3000, 'a message').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  let reply
  try {
    reply = await ask(slack.hook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: message }) })
  } catch { throw new Problem(504, 'Slack did not answer in time. Check the channel before retrying, because the message may be there.') }
  if ([403, 404, 410].includes(reply.status)) throw lapsed('Slack')
  if (!reply.ok) throw new Problem(502, 'Slack did not accept the message. Please retry.')
  return { sent: slack.label }
}
