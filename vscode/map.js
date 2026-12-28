// Shows the local map of a repository in the editor: what a function, its module and the product are for.
// The scripts of the skill write the notes (see map.sh). This file reads them, and can turn the map on.
const fs = require('node:fs'), path = require('node:path'), { createHash } = require('node:crypto')

const LOCAL = '/.prism/'

// The folder that holds .git for this clone. In a worktree or submodule .git is a file that says where it is.
function gitFolder(root) {
  const at = path.join(root, '.git')
  if (fs.statSync(at).isDirectory()) return at
  const dir = path.resolve(root, /^gitdir: (.+)$/m.exec(fs.readFileSync(at, 'utf8'))[1].trim())
  try { return path.resolve(dir, fs.readFileSync(path.join(dir, 'commondir'), 'utf8').trim()) } catch { return dir }
}

const isOn = root => { try { return fs.lstatSync(path.join(root, '.prism')).isDirectory() } catch { return false } }

// Makes .prism, after telling Git to ignore it. Returns a reason if it cannot.
function turnOn(root, tracked = false) {
  if (tracked) return '.prism is already part of this repository, so PRism leaves it alone.'
  try { if (!fs.lstatSync(path.join(root, '.prism')).isDirectory()) return '.prism is not a folder here, so PRism leaves it alone.' } catch {}
  const info = path.join(gitFolder(root), 'info'), file = path.join(info, 'exclude')
  fs.mkdirSync(info, { recursive: true })
  const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
  if (!old.split(/\r?\n/).includes(LOCAL)) fs.appendFileSync(file, (old && !old.endsWith('\n') ? '\n' : '') + LOCAL + '\n')
  fs.mkdirSync(path.join(root, '.prism', 'changes'), { recursive: true })
  fs.closeSync(fs.openSync(path.join(root, '.prism', 'map.tsv'), 'a'))
}

// Notes that wait for a merge come last, so that the newest word about a place wins.
let cache = {}
function notes(root) {
  if (!isOn(root)) return []
  const files = [path.join(root, '.prism', 'map.tsv')], waiting = path.join(root, '.prism', 'changes')
  try { files.push(...fs.readdirSync(waiting).filter(f => /^[0-9a-f]{40,64}\.tsv$/.test(f)).map(f => path.join(waiting, f))) } catch {}
  const stamp = files.map(f => { try { return f + fs.statSync(f).mtimeMs } catch { return '' } }).join()
  if (cache.root === root && cache.stamp === stamp) return cache.list
  const list = new Map()
  for (const f of files) {
    let text = ''
    try { if (fs.statSync(f).size < 5e6) text = fs.readFileSync(f, 'utf8') } catch {}
    for (const row of text.split('\n')) {
      const [kind, place, , commit, day, blob, ...said] = row.split('\t')
      if (said.length && /^(product|module|function)$/.test(kind)) list.set(kind + '\t' + place, { kind, place, commit, day, blob, text: said.join(' '), waiting: f !== files[0] })
    }
  }
  cache = { root, stamp, list: [...list.values()] }
  return cache.list
}

const blobOf = text => { const body = Buffer.from(text.replace(/\r\n/g, '\n')); return createHash('sha1').update(`blob ${body.length}\0`).update(body).digest('hex') }

// From a function up to the product: the notes about each level, nearest first.
function trail(root, file, name) {
  const all = notes(root), find = (kind, place) => all.find(n => n.kind === kind && n.place === place), up = []
  const own = name && find('function', file + ':' + name)
  if (own) up.push(own)
  for (let dir = path.posix.dirname(file); dir !== '.' && dir !== '/'; dir = path.posix.dirname(dir)) { const n = find('module', dir); if (n) { up.push(n); break } }
  const product = find('product', '.')
  if (product) up.push(product)
  return up
}

// The function around a line, from the language extension when there is one.
async function functionAt(v, doc, line) {
  let found
  const look = list => { for (const s of list || []) { const r = s.range || s.location?.range; if (r && r.start.line <= line && r.end.line >= line) { if ([4, 5, 8, 11].includes(s.kind)) found = s; look(s.children) } } }
  try { look(await v.commands.executeCommand('vscode.executeDocumentSymbolProvider', doc.uri)) } catch {}
  if (found) return { name: found.name.replace(/^\(.*?\)\.?/, '').replace(/^.*[.#]/, '').replace(/[^\w$].*$/, ''), line: (found.selectionRange || found.location.range).start.line }
  // Without one, the nearest line above that looks like a definition and is not indented deeper.
  const deep = s => /^\s*/.exec(s)[0].length, here = doc.lineAt(line).text
  for (let i = line; i >= 0 && line - i < 400; i--) {
    const text = doc.lineAt(i).text, m = /^\s*(?:(?:export|default|async|public|private|protected|static|pub(?:\([a-z]+\))?|unsafe|override|final)\s+)*(?:def|func|fn|function|fun)\s+(?:\([^)]*\)\s*)?([A-Za-z_$][\w$]*)/.exec(text)
    if (m && (i === line || !here.trim() || deep(text) < deep(here) || /^\s*[)}\]]/.test(here))) return { name: m[1], line: i }
  }
}

const fresh = (note, blob) => note.kind !== 'function' ? '' : note.blob === blob ? 'matches this file' : 'this file has changed since'
const about = (note, blob) => ['written by AI', note.day, fresh(note, blob), note.waiting && 'from a change that is not merged'].filter(Boolean).join(' · ')

module.exports = { turnOn, isOn, notes, trail, functionAt, blobOf, about }
