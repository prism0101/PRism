// Shows what an explanation says beside the lines it is about, in VS Code's own comment boxes, also inside a diff.
// Only this window has them. There is no reply box, and nothing here can post to GitHub or GitLab.
const { remarks } = require('./reader')

const SIGNS = { fix: '🔴 Fix', ask: '🟡 Ask', note: '🔵 Note', '': 'Point' }
// The text comes from an AI that read somebody's change: no pictures, no HTML and no links, which could call out or mislead.
const calm = text => text.replace(/!?\[([^\]]*)\]\([^()\s]*\)/g, '$1').replace(/[<>[\]]/g, '\\$&').replace(/\b(https?|ftp|file|command|vscode):/gi, '$1\u200b:').replace(/\bwww\./gi, 'www\u200b.')
const lines = text => text.replace(/\r\n/g, '\n').split('\n')

// Where a line of one version is in another one: the nearest line with the same text, if it says enough to tell.
function moved(line, from, to) {
  const text = from[line - 1]
  if (text === undefined || !text.trim()) return
  if (to[line - 1] === text) return line
  let best
  to.forEach((t, i) => { if (t === text && (!best || Math.abs(i + 1 - line) < Math.abs(best - line))) best = i + 1 })
  return text.trim().length > 5 ? best : undefined
}

let shown // what is shown now: {controller, list, about, threads}

// `about` is {folder, commit, base}; `content(ref, path)` gives a file as it was, or nothing.
function start(v, text, about, content) {
  stop()
  const list = remarks(text)
  if (!list.length || !about.commit) return 0
  const controller = v.comments.createCommentController('prism', 'PRism')
  const now = shown = { controller, list, threads: new Map(), hidden: new Set(), text }
  const listening = [v.workspace.onDidOpenTextDocument(doc => place(v, now, doc, about, content)), v.workspace.onDidCloseTextDocument(doc => { for (const t of now.threads.get(doc.uri.toString()) || []) t.dispose(); now.threads.delete(doc.uri.toString()) })]
  now.end = () => { listening.forEach(l => l.dispose()); controller.dispose() }
  now.ready = Promise.all(v.workspace.textDocuments.map(doc => place(v, now, doc, about, content)))
  return list.filter(r => r.point !== undefined).length
}
function stop() { shown?.end(); shown = undefined }

// Any editor counts whose text is a file of the change: the checked-out file, or either side of a diff, whichever extension opened it.
async function place(v, now, doc, about, content) {
  const key = doc.uri.toString()
  if (!/^(file|git|pr|review|gl-review)$/.test(doc.uri.scheme) || now.threads.has(key)) return
  const path = decodeURIComponent(doc.uri.path || ''), here = p => path === '/' + p || path.endsWith('/' + p)
  const about_ = now.list.flatMap(r => r.places.filter(p => here(p.path)).map(p => ({ r, p })))
  if (!about_.length) return
  now.threads.set(key, [])
  const text = lines(doc.getText()), sides = new Map()
  for (const p of new Set(about_.map(a => a.p.path))) sides.set(p, await Promise.all([about.commit, about.base].map(async ref => { const t = ref && await content(ref, p); return t === undefined ? undefined : lines(t) })))
  if (shown !== now || !now.threads.has(key)) return
  const same = (a, b) => a && b && a.length === b.length && a.every((l, i) => l === b[i])
  for (const { r, p } of about_) {
    const [after, before] = sides.get(p.path)
    let line
    if (doc.uri.scheme !== 'file') { if (same(text, p.old ? before : after)) line = p.line } // the other side of the diff has other lines
    else if (!p.old && after) line = moved(p.line, after, text)
    if (!line || line > doc.lineCount || now.hidden.has(r)) continue
    const at = line - 1, body = new v.MarkdownString((r.title ? '**' + calm(r.title) + '**\n\n' : '') + calm(r.body))
    const thread = now.controller.createCommentThread(doc.uri, new v.Range(at, 0, at, 0), [{ body, mode: v.CommentMode.Preview, author: { name: r.point === undefined ? 'PRism · what it is for' : 'PRism · ' + SIGNS[r.kind] }, label: 'written by AI, only you see this' }])
    Object.assign(thread, { canReply: false, label: r.point === undefined ? r.name : `Point ${r.point} of ${now.list.filter(x => x.point !== undefined).length}`, contextValue: r.point === undefined ? 'function' : 'point', collapsibleState: r.point !== undefined && p.first ? v.CommentThreadCollapsibleState.Expanded : v.CommentThreadCollapsibleState.Collapsed })
    thread.remark = r
    now.threads.get(key).push(thread)
  }
}
// Hides one point everywhere, for example once it is checked.
function hide(thread) { if (!shown || !thread?.remark) return; shown.hidden.add(thread.remark); for (const [key, list] of shown.threads) shown.threads.set(key, list.filter(t => t.remark !== thread.remark || t.dispose())) }

module.exports = { start, stop, hide, moved, calm, current: () => shown }
