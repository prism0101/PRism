// Runs the prism-review command once, in its own small world: no files, four allowed hosts and an optional text to read as input.
import '../build/wasm_exec.js'
import wasm from '../build/prism.wasm'

const hosts = ['api.github.com', 'gitlab.com', 'api.anthropic.com', 'generativelanguage.googleapis.com']

// asking is called when the change has been read and the model is about to be asked.
export async function run(args, env, input = '', asking = () => {}) {
  const output = ['', ''], decoders = [new TextDecoder(), new TextDecoder()]
  let refused = ''
  const write = (fd, bytes) => { output[fd - 1] += decoders[fd - 1].decode(bytes, { stream: true }); return bytes.length }
  let unread = new TextEncoder().encode(input)
  const missing = (...rest) => rest.pop()(Object.assign(Error('not available'), { code: 'ENOSYS' }))
  const fs = new Proxy({
    constants: { O_WRONLY: -1, O_RDWR: -1, O_CREAT: -1, O_TRUNC: -1, O_APPEND: -1, O_EXCL: -1, O_DIRECTORY: -1 },
    writeSync: write,
    write: (fd, buffer, offset, length, position, done) => done(null, write(fd, buffer.subarray(offset, offset + length))),
    read: (fd, buffer, offset, length, position, done) => {
      if (fd !== 0) return missing(done)
      const part = unread.subarray(0, length)
      buffer.set(part, offset); unread = unread.subarray(part.length); done(null, part.length)
    }
  }, { get: (target, name) => target[name] ?? missing })

  async function fetchFor(url, init) {
    const { host, protocol, pathname } = new URL(url)
    if (protocol !== 'https:' || !hosts.includes(host) || host === 'gitlab.com' && (!pathname.startsWith('/api/v4/projects/') || init.method !== 'GET')) throw Error('host not allowed')
    if (host !== 'api.github.com' && host !== 'gitlab.com') asking()
    // Redirects go back to the Go client, which only follows them on the same host.
    const reply = await fetch(url, {
      method: init.method, headers: init.headers, body: init.body, redirect: 'manual',
      signal: AbortSignal.any([init.signal, AbortSignal.timeout(600_000)].filter(Boolean))
    })
    // The service's own token must never turn a private pull request into a report. GitLab is read without a token, so it only shows public projects.
    if (host === 'api.github.com' && reply.ok && /\/pulls\/\d+$/.test(pathname) && reply.headers.get('content-type')?.includes('json')) {
      const pull = await reply.clone().json()
      if (pull.base?.repo?.private !== false) { refused = 'private'; throw Error('not public') }
    }
    return reply
  }

  const go = new Go()
  go.world = Object.create(globalThis, Object.fromEntries(Object.entries({
    fs, fetch: fetchFor, process: { pid: -1, ppid: -1, cwd: () => '/', umask: () => 0, getuid: () => -1, getgid: () => -1, geteuid: () => -1, getegid: () => -1, getgroups: () => [] },
    path: { resolve: (...parts) => parts.join('/') }
  }).map(([name, value]) => [name, { value, writable: true }])))
  go.argv = ['prism-review', ...args]
  go.env = env
  let code = 1
  go.exit = c => { code = c }
  await go.run(await WebAssembly.instantiate(wasm, go.importObject))
  return { code, out: output[0], log: output[1], refused }
}
