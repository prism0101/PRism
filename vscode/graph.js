// The graph of a repository: which function calls which, read from Git at one commit, without an AI.
// It uses patterns, not a parser. So a link is "sure" only when the names leave no other choice, and otherwise marked as a match by name.
const { spawn } = require('node:child_process'), fs = require('node:fs'), path = require('node:path')

const CODE = /\.(go|py|rs|rb|jsx?|mjs|cjs|tsx?|mts|java|kts?|cs|php|swift|scala|cc?|cpp|hpp?)$/
const MADE = /(^|\/)(dist|build|vendor|node_modules|generated|third_party|single_include|\.venv)\/|\.min\.js$|\.pb\.go$|\.d\.ts$/
const TEST = /(^|\/)(tests?|__tests__|specs?|testing)\/|(^|\/)(test_|conftest)[^/]*$|(^|\/)(tests?|specs?)\.\w+$|[._-](tests?|spec)\.\w+$|(Test|Tests|Spec)\.(java|kt|cs|scala)$/
const MAX_FILES = 8000, MAX_SIZE = 400000

// Only reads Git objects. Nothing here goes through a shell.
function git(root, args, { program = 'git', input, limit = 3e8 } = {}) {
  return new Promise((done, failed) => {
    const p = spawn(program, ['-c', 'core.quotepath=off', ...args], { cwd: root, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' } }), out = []
    let size = 0, said = ''
    p.stdout.on('data', d => { size += d.length; if (size > limit) p.kill(); else out.push(d) })
    p.stderr.on('data', d => { said = (said + d).slice(-500) })
    p.on('error', failed)
    p.on('close', code => code === 0 ? done(Buffer.concat(out)) : failed(Error(said.trim() || 'git ended with ' + code)))
    p.stdin.on('error', () => {})
    p.stdin.end(input)
  })
}

// --- One file

const kind = file => { const e = CODE.exec(file)?.[1]; return /^(jsx?|mjs|cjs|tsx?|mts)$/.test(e) ? 'js' : /^(cc?|cpp|hpp?)$/.test(e) ? 'c' : /^kts?$/.test(e) ? 'kt' : e }
const NOT = /^(if|for|while|switch|catch|return|else|do|try|await|throw|new|case|typeof|sizeof|function|func|fn|def|class|super|elif|except|with|match|and|or|not|in|print|lambda|assert|yield|del|raise|from|import|defer|go|select|unless|until|foreach|using|lock|fixed|when)$/

// The name that a line defines, or nothing. The same patterns as functions.sh in the skill.
function defines(s, k) {
  let m
  if (k === 'go') m = /^func (?:\([^)]*\) )?([A-Za-z_]\w*)/.exec(s)
  else if (k === 'py') m = /^\s*(?:async )?(?:def|class) ([A-Za-z_]\w*)/.exec(s)
  else if (k === 'rs') m = /^\s*(?:pub(?:\([a-z]*\))? )?(?:(?:async|const|unsafe) )*(?:fn|struct|enum|trait) ([A-Za-z_]\w*)/.exec(s)
  else if (k === 'rb') m = /^\s*(?:def|class|module) (?:self\.)?([A-Za-z_]\w*)/.exec(s)
  else if (k === 'js') m = /^\s*(?:(?:export|default|async|abstract|declare) )*(?:function\*?|class|interface|enum) ?([A-Za-z_$][\w$]*)/.exec(s) || /^\s*(?:export )?(?:const|let|var) ([\w$]+)[^=]*= *(?:async *)?(?:\([^()]*(?:\([^()]*\)[^()]*)*\)\s*(?::[^=]+)?=>|\([^)]*$|function|[\w$]+ *=>)/.exec(s) || /^\s+(?:(?:async|static|get|set|public|private|protected|readonly|override) |\*)*#?([A-Za-z_$][\w$]*)(?:<[^(]*>)?\([^=]*\)[^=()]*\{ *$/.exec(s)
  else {
    if (/;\s*$/.test(s) || !/^\s*[A-Za-z_@]/.test(s)) return
    if (!/(^|\s)(fun|func|def|function|public|private|protected|internal|static|void|override|inline|const|auto|int|bool|template)[\s<]/.test(s) && !/^[A-Za-z_].*[\s*&]+[A-Za-z_~][\w:~]*\(/.test(s)) return
    m = /([A-Za-z_]\w*)\s*\(/.exec(s)
  }
  if (m && !NOT.test(m[1])) return m[1]
}

// Takes strings and comments out of a line, so that words in them are not calls. Keeps the length.
const bare = (s, k) => s.replace(/"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`|'(?:[^'\\]|\\.)*'/g, t => k === 'rs' && t[0] === "'" && t.length > 6 ? t : t[0] + ' '.repeat(t.length - 2) + t[0]).replace(k === 'py' || k === 'rb' ? /(^|\s)#.*$/ : /(^|\s)\/\/.*$|^\s*\*.*$|\/\*.*?\*\//, t => ' '.repeat(t.length))

// Its functions as [name, first line, last line], its calls as [index of the function or -1, name, what stands before the dot, line], and the names it imports.
function parse(text, file) {
  const k = kind(file), lines = text.split(/\r?\n/), defs = [], calls = [], imports = new Set(), open = []
  const deep = s => /^\s*/.exec(s)[0].length, code = lines.map(l => l.length > 1000 ? '' : bare(l, k))
  let quoted = false
  lines.forEach((line, i) => {
    // Python's long strings hold prose.
    if (k === 'py') { const marks = (line.match(/"""|'''/g) || []).length; if (quoted) { code[i] = ''; if (marks % 2) quoted = false; return } if (marks % 2) quoted = true }
    if (/^\s*(?:import|from|use|using|require|#include|include)\b|\brequire\(|^\s*\}\s*from\b/.test(line)) for (const w of line.match(/[A-Za-z_$][\w$]*/g) || []) imports.add(w)
    const s = code[i]
    if (!s.trim()) return
    const d = deep(s), closing = /^\s*[)}\]]/.test(s)
    while (open.length && d <= open.at(-1).deep && i > open.at(-1).at && !(closing && d === open.at(-1).deep) && !(/^\s*[{:]/.test(s) && d === open.at(-1).deep)) defs[open.pop().i][2] = i
    const name = defines(s, k)
    if (name) { open.push({ i: defs.push([name, i + 1, i + 1]) - 1, deep: d, at: i }) }
    const inside = open.length ? open.at(-1).i : -1
    for (const m of s.matchAll(/(?:([A-Za-z_$][\w$]*|[)\]?])\s*(\.|::|->|\?\.)\s*)?([A-Za-z_$][\w$]*)\s*(?:::<[^>()]*>|<[\w\s,.[\]]*>)?!?\(/g)) {
      if (NOT.test(m[3]) || (name === m[3] && m.index + m[0].length <= s.indexOf('(') + 1)) continue
      calls.push([inside, m[3], m[2] ? m[1] : '', i + 1])
    }
    // Ends where it began: a function on one line, or the closing bracket.
    if (closing && open.length && d === open.at(-1).deep && i > open.at(-1).at && !/[{:(,]\s*$/.test(s)) defs[open.pop().i][2] = i + 1
  })
  for (const o of open) defs[o.i][2] = lines.length
  for (const d of defs) while (d[2] > d[1] && !lines[d[2] - 1].trim()) d[2]--
  return { defs, calls, imports: [...imports].slice(0, 400) }
}

// --- One commit

const VERSION = 1
const remembered = new Map() // what a file holds, by its Git fingerprint, so it can never be out of date
const stored = root => path.join(root, '.prism', 'code.json')

async function read(root, commit, { program, keep = false } = {}) {
  const files = [], list = (await git(root, ['ls-tree', '-r', '-l', '-z', '--full-tree', commit], { program })).toString().split('\0')
  let left = 0
  for (const row of list) {
    const m = /^100\d+ blob ([0-9a-f]+) +(\d+)\t(.+)$/s.exec(row)
    if (!m || !CODE.test(m[3]) || MADE.test(m[3])) continue
    if (+m[2] > MAX_SIZE || files.length >= MAX_FILES) { left++; continue }
    files.push({ blob: m[1], file: m[3], key: m[1] + kind(m[3]) })
  }
  if (keep) try { const old = JSON.parse(fs.readFileSync(stored(root), 'utf8')); if (old.version === VERSION) for (const [key, f] of Object.entries(old.files)) if (Array.isArray(f?.defs) && Array.isArray(f.calls) && Array.isArray(f.imports) && !remembered.has(key)) remembered.set(key, f) } catch {}
  const need = files.filter(f => !remembered.has(f.key))
  if (need.length) {
    const all = await git(root, ['cat-file', '--batch'], { program, input: need.map(f => f.blob).join('\n') + '\n' })
    let at = 0
    for (const f of need) {
      const end = all.indexOf(10, at), size = +all.subarray(at, end).toString().split(' ')[2]
      remembered.set(f.key, parse(all.subarray(end + 1, end + 1 + size).toString(), f.file)); at = end + size + 2
    }
  }
  if (keep && need.length) try { const now = stored(root) + '.new'; fs.writeFileSync(now, JSON.stringify({ version: VERSION, files: Object.fromEntries(files.map(f => [f.key, remembered.get(f.key)])) })); fs.renameSync(now, stored(root)) } catch {}
  return { files, left }
}

// Ties each call to the function it means. `sure` is false when only the name fits.
function link(files) {
  const nodes = [], byName = new Map(), links = new Map(), first = new Map()
  for (const f of files) {
    first.set(f.file, nodes.length)
    for (const [name, from, to] of remembered.get(f.key).defs) { const n = { id: nodes.length, name, file: f.file, from, to, test: TEST.test(f.file), kind: kind(f.file) }; nodes.push(n); byName.set(name, [...(byName.get(name) || []), n]) }
  }
  const tops = new Map(), top = f => tops.get(f.file) || (tops.set(f.file, { id: nodes.length, name: '', file: f.file, from: 1, to: 0, test: TEST.test(f.file), kind: kind(f.file) }), nodes.push(tops.get(f.file)), tops.get(f.file))
  const dir = p => path.posix.dirname(p), stem = p => path.posix.basename(p).replace(/\.\w+$/, '')
  for (const f of files) {
    const { calls, imports } = remembered.get(f.key), known = new Set(imports), k = kind(f.file), base = first.get(f.file)
    for (const [inside, name, before, line] of calls) {
      const all = (byName.get(name) || []).filter(n => n.kind === k)
      if (!all.length) continue
      const own = all.filter(n => n.file === f.file), near = all.filter(n => dir(n.file) === dir(f.file))
      let to, sure = true
      if (!before) { if (own.length === 1) to = own[0]; else if (!own.length && k === 'go' && near.length === 1) to = near[0]; else if (!own.length && known.has(name) && all.length === 1) to = all[0] }
      else if (/^(self|this|Self|cls)$/.test(before)) { if (own.length === 1) to = own[0] }
      else { const named = all.filter(n => n.file !== f.file && (stem(n.file) === before || path.posix.basename(dir(n.file)) === before)); if (named.length === 1 && (known.has(before) || k === 'go')) to = named[0] }
      if (!to) { const some = all.filter(n => !n.test || TEST.test(f.file)); if (some.length !== 1 || name.length < 4) continue; to = some[0]; sure = false }
      const from = inside < 0 ? top(f) : nodes[base + inside]
      if (from === to) continue
      const key = from.id + '>' + to.id, had = links.get(key)
      if (!had) links.set(key, { from: from.id, to: to.id, line, sure }); else if (sure) had.sure = true
    }
  }
  return { nodes, links: [...links.values()] }
}

// --- One change

// Which lines of each file changed: as they are after, and as they were before.
async function changedLines(root, base, head, program) {
  const out = (await git(root, ['diff', '--no-color', '--no-ext-diff', '--no-textconv', '--no-renames', '--unified=0', base, head], { program, limit: 6e7 })).toString(), files = new Map()
  let now, left = 0, gone = 0, old
  for (const line of out.split('\n')) {
    if (left > 0 || gone > 0) { if (line[0] === '+') { left--; now?.text.push([now.at++, line.slice(1)]) } else if (line[0] === '-') { gone--; now?.text.push([-now.was++, line.slice(1)]) } continue }
    if (line.startsWith('--- ')) old = line.slice(6).replace(/\t$/, '')
    else if (line.startsWith('+++ ')) { const file = line === '+++ /dev/null' ? old : line.slice(6).replace(/\t$/, ''); now = { after: [], before: [], text: [] }; files.set(file, now) }
    else { const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line); if (m && now) { gone = +(m[2] ?? 1); left = +(m[4] ?? 1); now.was = +m[1]; now.at = +m[3]; if (left) now.after.push([+m[3], +m[3] + left - 1]); if (gone) now.before.push([+m[1], +m[1] + gone - 1]) } }
  }
  return files
}
const inner = (defs, line) => defs.reduce((best, d, i) => d[1] <= line && line <= d[2] && (best < 0 || d[1] >= defs[best][1]) ? i : best, -1)

async function graphOf(root, { base, head, program, keep }) {
  const after = await read(root, head, { program, keep }), { nodes, links } = link(after.files), at = new Map(nodes.map(n => [n.file + ':' + n.name + ':' + n.from, n]))
  const routes = []
  if (base) {
    const before = new Map((await read(root, base, { program })).files.map(f => [f.file, remembered.get(f.key)])), now = new Map(after.files.map(f => [f.file, remembered.get(f.key)]))
    for (const [file, lines] of await changedLines(root, base, head, program)) {
      const was = before.get(file)?.defs || [], is = now.get(file)?.defs || []
      const mark = (d, how) => { const n = at.get(file + ':' + d[0] + ':' + d[1]); if (n && !n.how) n.how = how }
      for (const [no, text] of lines.text) {
        if (no > 0 && text.trim()) { const i = inner(is, no); if (i >= 0) mark(is[i], was.some(d => d[0] === is[i][0]) ? 'changed' : 'new') }
        if (no < 0 && text.trim()) {
          const i = inner(was, -no)
          if (i < 0) continue
          const same = is.filter(d => d[0] === was[i][0])
          if (same.length) { if (same.length === 1) mark(same[0], 'changed') }
          else if (!nodes.some(n => n.how === 'removed' && n.file === file && n.name === was[i][0])) nodes.push({ id: nodes.length, name: was[i][0], file, from: was[i][1], to: was[i][2], test: TEST.test(file), kind: kind(file), how: 'removed' })
        }
        // An address stands in the function, or on the line above it.
        for (const m of text.matchAll(/["'`](\/[\w./{}:<>$-]{4,})["'`]/g)) {
          const list = no > 0 ? is : was, i = inner(list, Math.abs(no)), next = list.find(d => d[1] > Math.abs(no) && d[1] - Math.abs(no) < 6), d = i >= 0 ? list[i] : next
          if (d && !TEST.test(file)) routes.push({ route: m[1], file, name: d[0] })
        }
      }
    }
    // Who still calls what is gone, by name, because the call leads nowhere now.
    for (const n of nodes.filter(n => n.how === 'removed')) for (const f of after.files) {
      if (kind(f.file) !== n.kind || nodes.some(o => o !== n && o.name === n.name && o.kind === n.kind)) continue
      const { calls, defs } = remembered.get(f.key)
      for (const [inside, name, , line] of calls) if (name === n.name && inside >= 0) { const from = at.get(f.file + ':' + defs[inside][0] + ':' + defs[inside][1]); if (from) links.push({ from: from.id, to: n.id, line, sure: false }) }
    }
  }
  // Tests often go through an address, and then never name the function.
  const start = r => r.route.replace(/[{:<$].*$/, ''), words = [...new Set(routes.map(start))].filter(s => s.length > 5), tested = []
  if (words.length) {
    let out = ''
    try { out = (await git(root, ['grep', '-I', '-n', '-F', ...words.flatMap(s => ['-e', s]), head, '--'], { program, limit: 5e6 })).toString() } catch {}
    for (const row of out.split('\n')) { const m = /^[0-9a-f]+:(.+?):(\d+):(.*)$/.exec(row); if (m && TEST.test(m[1]) && CODE.test(m[1])) for (const s of words) if (m[3].includes(s)) tested.push({ start: s, file: m[1], line: +m[2] }) }
  }
  for (const r of routes) r.tests = tested.filter(t => t.start === start(r))
  return { nodes, links, routes, left: after.left }
}

// Where other repositories use an address that the change touches. The part before a value in it is enough.
async function elsewhere(graph, others, program) {
  const found = []
  const starts = new Map(graph.routes.map(r => [r.route.replace(/[{:<$].*$/, ''), r]).filter(([s]) => s.length > 5))
  if (!starts.size) return found
  for (const o of others) {
    let out = ''
    try { out = (await git(o.root, ['grep', '-I', '-n', '-F', ...[...starts.keys()].flatMap(s => ['-e', s]), 'HEAD', '--'], { program, limit: 5e6 })).toString() } catch {}
    const files = new Set()
    for (const row of out.split('\n')) {
      const m = /^HEAD:(.+?):(\d+):(.*)$/.exec(row), hit = m && CODE.test(m[1]) && !MADE.test(m[1]) && !TEST.test(m[1]) && [...starts].find(([s]) => m[3].includes(s))
      if (!hit || files.has(m[1] + hit[0]) || files.size >= 8) continue
      files.add(m[1] + hit[0]); found.push({ repo: o.name, file: m[1], line: +m[2], route: hit[1].route, to: hit[0] })
    }
  }
  return found
}

module.exports = { git, kind, parse, defines, read, link, graphOf, elsewhere, changedLines, TEST }
