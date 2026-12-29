// Every edit of a change, numbered, with the same edits put together. No AI takes part, so this is what a review can be checked against.
const { git, defines, kind, TEST } = require('./graph')

const MADE = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|go\.sum|Cargo\.lock|poetry\.lock|uv\.lock|composer\.lock|Gemfile\.lock)$|\.(min\.js|map|snap|pb\.go|lock)$|(^|\/)(dist|vendor|node_modules|generated|single_include)\//
const KEY = new Set('if else elif for while return await async def class import from as with try except finally raise yield assert in is not and or None True False lambda pass break continue const let var function new throw catch switch case export default public private protected static void int bool string func fn type struct interface impl range go defer nil null undefined true false self this super'.split(' '))

// Reads the diff by its counted lines, so that text in it cannot pass for a header.
function parse(diff) {
  const edits = []
  let file, old, now, plus = 0, minus = 0, any = true
  const alone = () => { if (!any && (file || old)) edits.push({ file: file || old, from: 0, at: 1, in: '', minus: [], plus: [], note: 'No text to show: a binary or empty file, or only its mode or name changed.' }) }
  for (const line of diff.split('\n')) {
    if (plus > 0 || minus > 0) {
      if (line[0] === '+') { now.plus.push(line.slice(1)); plus--; continue }
      if (line[0] === '-') { now.minus.push(line.slice(1)); minus--; continue }
      if (line[0] === '\\') continue
    }
    let m
    if ((m = /^diff --git a\/(.*) b\/(.*)$/.exec(line))) { alone(); old = m[1]; file = m[2]; any = false }
    else if (line.startsWith('+++ ') && line !== '+++ /dev/null') file = line.slice(6).replace(/\t$/, '')
    else if ((m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)/.exec(line))) {
      minus = +(m[2] ?? 1); plus = +(m[4] ?? 1); any = true
      edits.push(now = { file, from: +m[1], at: +m[3], in: m[5].trim(), minus: [], plus: [] })
    }
  }
  alone()
  return edits
}

// A long new piece of code holds several ideas. It is cut where a function begins, with the comments above it.
function cut(edit) {
  if (edit.plus.length <= 40 || edit.minus.length > edit.plus.length / 3) return [edit]
  const k = kind(edit.file), deep = s => /^\s*/.exec(s)[0].length, found = edit.plus.map((s, i) => defines(s, k) ? [i, deep(s)] : 0).filter(Boolean)
  const levels = [...new Set(found.map(f => f[1]))].sort((a, b) => a - b)
  for (const level of levels) {
    const starts = found.filter(f => f[1] === level).map(([i]) => { while (i > 0 && /^\s*(@|#|\/\/|\/\*|\*)/.test(edit.plus[i - 1])) i--; return i }).filter(i => i > 0)
    if (!starts.length) continue
    const at = [0, ...new Set(starts)], pieces = at.map((a, i) => ({ ...edit, at: edit.at + a, minus: i ? [] : edit.minus, plus: edit.plus.slice(a, at[i + 1]), in: i ? '' : edit.in }))
    return pieces.filter((p, i) => p.plus.some(s => s.trim()) || p.minus.length || !i)
  }
  return [edit]
}

const words = s => s.match(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[A-Za-z_$][\w$]*|\d+|[^\s\w]/g) || []

// The same edit: the same words in the same places, but for one name that may differ. What differs is kept, to be shown.
function together(edits) {
  const shapes = new Map(), groups = []
  for (const e of edits) {
    const names = [], ids = new Map(), all = [...words(e.minus.join('\n')), '⇒', ...words(e.plus.join('\n'))]
    const shape = e.note ? 'note' + e.id : all.map(t => /^[\w$"']/.test(t) && !KEY.has(t) ? (ids.has(t) || (ids.set(t, ids.size), names.push(t)), '$' + ids.get(t)) : t).join(' ')
    const list = shapes.get(shape) || shapes.set(shape, []).get(shape)
    const same = list.find(g => { const d = g.names.filter((n, i) => n !== names[i]).length; return d === 0 || (d === 1 && names.length > 4) })
    if (same) same.edits.push({ ...e, differs: names.filter((n, i) => n !== same.names[i]) })
    else { const g = { names, edits: [e] }; list.push(g); groups.push(g) }
  }
  return groups.map((g, i) => ({ id: i + 1, edits: g.edits, first: g.edits[0], test: TEST.test(g.edits[0].file), made: MADE.test(g.edits[0].file) }))
}

async function editsOf(root, base, head, program) {
  const diff = (await git(root, ['diff', '--no-color', '--no-ext-diff', '--no-textconv', '--no-renames', '--unified=0', base, head], { program, limit: 6e7 })).toString()
  const edits = parse(diff).flatMap(cut)
  edits.forEach((e, i) => { e.id = i + 1 })
  return { edits, groups: together(edits) }
}

// Goes up when the same change would be numbered differently, so that a kept plan is not used for other numbers.
const NUMBERING = 1

module.exports = { NUMBERING, parse, cut, together, editsOf }
