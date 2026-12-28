// Turns a copied explanation into a page to read beside the code. The text comes from an AI model
// that read somebody's change, so all of it is escaped, and the page can only send back numbers.

const { named, languageOf } = require('./cards')

const PARTS = /^\W*(In one line|The product|Before you approve|Where it sits|The flow|Watch it run|Each changed function|Worth knowing|Why it was done this way)\b/
const LABELS = { fix: ['🔴', 'Fix'], ask: ['🟡', 'Ask'], note: ['🔵', 'Note'] }
const escape = text => text.replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';')
const plainText = text => text.replace(/\[([^\]]*)\]\([^()\s]*\)/g, '$1').replace(/\*\*|`/g, '').replace(/\s*\n\s*/g, ' ').trim()

// The answer in its parts. Headings inside code do not count.
function partsOf(text) {
  const parts = []
  let now = { name: '', lines: [] }, code = false
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) code = !code
    const name = !code && PARTS.exec(line)?.[1]
    const end = !code && !name && /^\W*(Commit:|A[.)]\W)|^\s*---+\s*$/.test(line) && now.name && now.name !== 'end' && parts.length > 2
    if (name || end) {
      parts.push(now)
      now = { name: name || 'end', lines: [] }
      if (name) { const rest = line.replace(PARTS, '').replace(/^[\s:.*#]+/, ''); if (rest) now.lines.push(rest); continue }
    }
    now.lines.push(line)
  }
  return [...parts, now].map(p => ({ name: p.name, text: p.lines.join('\n').trim() })).filter(p => p.text)
}

// What the answer says about concepts and language features in this change: `- **Name** (src/a.go:12): why it matters`.
function knowing(text) {
  return entries(partsOf(text).find(p => p.name === 'Worth knowing')?.text || '', /^(?:[-*] )?\*\*/).list.flatMap(entry => {
    const m = /^(?:[-*] )?\*\*`?(.+?)`?[:.]?\*\*\s*([\s\S]*)$/.exec(entry), [, path, line] = /([\w./@+-]+\.[A-Za-z]\w*)(?::|#L)(\d+)/.exec(m?.[2]) || []
    // The place comes first, then the reason.
    return m ? [{ name: m[1], rest: m[2], path, line: +line || undefined, why: plainText(m[2]).replace(/^[(\s]*[\w./@+-]+:\d+(?: at base)?[)\s]*/, '').replace(/^[\s:–—-]+/, '') }] : []
  })
}

// A point is numbered. The lines on promises and tests end the last one.
const POINTS = /^(?:\d+[.)]\s|(?:- )?(?:\*\*)?`?(?:Promises|Tests)\b)/
// Splits at lines that start an entry, and keeps what comes before the first.
function entries(text, starts) {
  const before = [], list = []
  let code = false
  for (const line of text.split('\n')) {
    if (/^\s*```/.test(line)) code = !code
    if (!code && starts.test(line)) list.push([line])
    else (list.at(-1) || before).push(line)
  }
  return { before: before.join('\n').trim(), list: list.map(l => l.join('\n').trim()) }
}

// What the explanation says about certain lines: its points, and what each changed function is for.
function remarks(text) {
  const parts = partsOf(text), list = [], full = new Map()
  const CITE = /\[([^\]\n]*)\]\(([^()\s#]+)#L(\d+)[^()\s]*\)|(?<![\w/.:@\\-])((?:[\w.@+-]+\/)*[\w@+-][\w.@+-]*\.[A-Za-z]\w*):(\d+)/g
  for (const m of text.matchAll(CITE)) { const p = m[2] || m[4], name = p.split('/').pop(); if (p !== name) full.set(name, full.has(name) && full.get(name) !== p ? '' : p) }
  const places = s => {
    const found = []
    for (const m of s.matchAll(CITE)) {
      const p = m[2] || m[4], path = p.includes('/') ? p : full.get(p) || p, end = s.slice(m.index + m[0].length)
      if (path.split('/').includes('..')) continue
      // A line of today's main branch is not a line of this change.
      if (/^`?\s*(?:on|at|in) (?:main|master)\b/.test(end) || /\bon main\b[^.]{0,60}$/i.test(s.slice(Math.max(0, m.index - 80), m.index))) continue
      if (!found.some(o => o.path === path) && found.length < 3) found.push({ path, line: +(m[3] || m[5]), old: / at base\b/.test(m[1] || '') || /^`?\s*(?:at base|\(base\))/.test(end), first: !found.length })
    }
    return found
  }
  let point = 0
  for (const entry of entries(parts.find(p => p.name === 'Before you approve')?.text || '', POINTS).list) {
    if (!/^\d/.test(entry)) continue
    const { kind, shown } = labelled(entry.replace(/^\d+[.)]\s+/, '')), [, title, more] = /^\*\*([\s\S]+?)\*\*\s*([\s\S]*)$/.exec(shown) || [, '', shown]
    list.push({ point: ++point, kind, title: title.replace(/\s+/g, ' '), body: more.replace(/^ {3}/gm, ''), places: places(entry), copy: plainText(shown) })
  }
  const functions = parts.find(p => p.name === 'Each changed function')?.text || ''
  for (const row of functions.split('\n')) {
    // `**name** (src/a.js:12): what it is for`, with the place right behind the name.
    const m = /^(?:[-*] )?(?:#+ )?(?:\*\*`?([\w$.*]+)[^*]*\*\*|`([\w$.]+)(?:\([^`]*\))?`)(.*)$/.exec(row), [at] = m ? places(row) : []
    const [, said] = (at && /^[\s`(:,–—-]*(?:\[[^\]]*\]\([^()\s]+\)|[\w./@+-]+:\d+)`?\)?[\s.,:;–—-]*(.*)$/.exec(m[3])) || []
    if (said?.length > 8) list.push({ name: m[1] || m[2], kind: '', title: '', body: said, places: [{ ...at, first: true }] })
  }
  return list.filter(r => r.places.length)
}

// Takes the label off a point: `🔴 **Fix: words**` keeps its bold, `**Fix:** words` has none left.
function labelled(body) {
  const kind = Object.keys(LABELS).find(k => new RegExp('^\\W*' + LABELS[k][1] + '\\b[:.]', 'iu').test(body)) || ''
  return { kind, shown: kind ? body.replace(new RegExp('^[^\\p{L}*]*(\\*\\*)?[^\\p{L}*]*' + LABELS[kind][1] + '[:.]?(\\*\\*)?[:.]?\\s*', 'iu'), (_, opened, closed) => opened && !closed ? '**' : '') : body }
}

function render(text, { commit = '', nonce = '' } = {}) {
  const cites = [], copies = [], full = new Map()
  let last
  for (const [, path] of text.matchAll(/(?<![\w/.:@\\-])((?:[\w.@+-]+\/)+[\w@+-][\w.@+-]*\.[A-Za-z]\w*)(?=:\d|#L\d)/g)) {
    const name = path.split('/').pop()
    full.set(name, full.has(name) && full.get(name) !== path ? '' : path)
  }
  // now: the answer says that the line is in the main branch as it is today.
  const cite = (path, line, old, label, now) => {
    path = path ? (path.includes('/') ? path : full.get(path) || path) : last
    if (!path || path.split('/').includes('..')) return escape(label)
    last = path
    return `<button class="cite" data-open="${cites.push({ path, line: +line, old, ...(now && { now }) }) - 1}" title="Open ${escape(path)}:${line}${now ? ' in the main branch' : old ? ' before the change' : ''}">${escape(label)}</button>`
  }
  const button = (label, value) => `<button class="act" data-copy="${copies.push(value) - 1}">${label}</button>`

  const PLACE = '((?:[\\w.@+-]+\\/)*[\\w@+-][\\w.@+-]*\\.[A-Za-z]\\w*)?:(\\d+)'
  const INLINE = new RegExp([
    '`([^`\\n]+)`', // 1 code
    '\\*\\*(.+?)\\*\\*', // 2 bold
    '\\[([^\\]\\n]*)\\]\\(([^()\\s#]+)#L(\\d+)[^()\\s]*\\)', // 3 label, 4 path, 5 line
    '\\[([^\\]\\n]*)\\]\\([^()\\s]*\\)', // 6 any other link: its label only
    '(?<![\\w/.:@\\\\-])((?:[\\w.@+-]+\\/)*[\\w@+-][\\w.@+-]*\\.[A-Za-z]\\w*):(\\d+)', // 7 path, 8 line
    '(?<!\\w)\\*([^*\\n]+)\\*(?!\\w)', // 9 italic
  ].join('|'), 'g')
  const place = new RegExp('^' + PLACE + '$')
  const inline = s => {
    let out = '', at = 0
    for (const m of s.matchAll(INLINE)) {
      out += escape(s.slice(at, m.index)); at = m.index + m[0].length
      const old = / at base\b/.test(m[3] || '') || /^\s*(?:at base|\(base\))/.test(s.slice(at, at + 9)) || /\bbase\s+$/.test(s.slice(Math.max(0, m.index - 6), m.index))
      const now = /^`?\s*(?:on|at|in) (?:main|master)\b/.test(s.slice(at, at + 12)) || /\b(?:on|at|in) (?:main|master) \(`?$/.test(s.slice(Math.max(0, m.index - 14), m.index))
      if (m[1] !== undefined) { const p = place.exec(m[1].trim()); out += p ? cite(p[1], p[2], old, m[1], now) : `<code>${escape(m[1])}</code>` }
      else if (m[2] !== undefined) out += `<b>${inline(m[2])}</b>`
      else if (m[4] !== undefined) out += cite(m[4], m[5], old, m[3] || m[4] + ':' + m[5], now)
      else if (m[6] !== undefined) out += escape(m[6])
      else if (m[7] !== undefined) out += cite(m[7], m[8], old, m[0], now)
      else out += `<i>${inline(m[9])}</i>`
    }
    return out + escape(s.slice(at))
  }
  const cells = row => row.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'))

  // The Markdown that explanations use: paragraphs, nested lists, tables and code.
  function blocks(source) {
    const lines = source.split('\n'), out = [], depth = []
    const close = to => { while (depth.length && depth.at(-1) > to) { out.push('</li></ul>'); depth.pop() } }
    let para = []
    const flush = () => { if (para.length) out.push(`<p>${inline(para.join(' '))}</p>`); para = [] }
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i], item = /^(\s*)(?:[-*•]|\d+[.)])\s+(.*)$/.exec(line)
      if (/^\s*```/.test(line)) {
        const body = []
        while (++i < lines.length && !/^\s*```/.test(lines[i])) body.push(lines[i])
        const indent = Math.min(...body.filter(l => l.trim()).map(l => l.search(/\S/)))
        flush(); out.push(`<pre>${body.map(l => inlineCode(l.slice(Number.isFinite(indent) ? indent : 0))).join('\n')}</pre>`)
      } else if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] || '')) {
        flush()
        const rows = []; i++
        while (/^\s*\|.*\|\s*$/.test(lines[i + 1] || '')) rows.push(cells(lines[++i]))
        out.push(`<table><tr>${cells(line).map(c => `<th>${inline(c)}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</table>`)
      } else if (item) {
        flush()
        const at = item[1].length
        close(at)
        if (depth.at(-1) === at) out.push('</li>')
        else { out.push('<ul>'); depth.push(at) }
        out.push(`<li>${inline(item[2])}`)
      } else if (!line.trim()) { flush(); if (!/^\s+\S/.test(lines[i + 1] || '') && !/^\s*(?:[-*•]|\d+[.)])\s/.test(lines[i + 1] || '')) close(-1) }
      else if (/^\s*---+\s*$/.test(line)) flush()
      else if (depth.length && /^\s/.test(line)) out.push(' ' + inline(line.trim()))
      else { if (depth.length) close(-1); para.push(line.replace(/^#+\s*/, '').trim()) }
    }
    flush(); close(-1)
    return out.join('')
  }
  // In code only cited places become buttons.
  const inlineCode = (line, bare) => {
    let out = '', at = 0
    // A bare `:96` means the file named just before it.
    for (const m of line.matchAll(/(?<![\w/.:@\\-])((?:[\w.@+-]+\/)*[\w@+-][\w.@+-]*\.[A-Za-z]\w*)?:(\d+)\b/g)) { if (!m[1] && !/(^|[\s(,])$/.test(line.slice(0, m.index))) continue; out += escape(line.slice(at, m.index)) + cite(m[1], m[2], false, m[0]); at = m.index + m[0].length }
    out += escape(line.slice(at))
    const mark = !bare && /^\s*(?:\d+\.?)?\s*([●+])[\s\d]/.exec(line)
    return mark ? `<span class="${mark[1] === '+' ? 'new' : 'changed'}">${out}</span>` : out
  }

  // The steps of the flow as boxes, grouped by the file they are in, so that the eye sees where the path crosses files.
  function drawn(source) {
    const steps = []
    for (const line of source.replace(/^\s*```.*$/gm, '').split('\n')) {
      const m = /^\s*([●+]?)\s*(\d+)\.?\s*([●+]?)(?=\s)\s*(.*)$/.exec(line)
      if (m) steps.push({ n:m[2], mark:m[1] || m[3], lines:[m[4]] })
      else if (steps.length && line.trim()) steps.at(-1).lines.push(line.trim())
    }
    if (steps.length < 2) return ''
    const CITE = /(?<![\w/.:@\\-])((?:[\w.@+-]+\/)*[\w@+-][\w.@+-]*\.[A-Za-z]\w*):(\d+)/
    let out = '', file
    for (const [i, s] of steps.entries()) {
      const at = CITE.exec(s.lines.join('\n')), path = at ? (at[1].includes('/') ? at[1] : full.get(at[1]) || at[1]) : file
      const lines = s.lines.map(l => (at && l.includes(at[0]) ? l.replace(at[0], '   ').replace(/ {3}[,;]\s*/, '   ') : l).trim()).filter(Boolean)
      const [name, ...note] = (lines.shift() || '').split(/\s{2,}/)
      if (path !== file || !i) out += (i ? '</div><div class="arrow" aria-hidden="true">↓</div>' : '') + `<div class="where"><div class="file">${escape(path || '')}</div>`
      file = path
      const kind = s.mark === '+' ? 'new' : s.mark ? 'changed' : ''
      const rest = [...note, ...lines], stops = rest.filter(l => /^[└├─╰]|→|\bstops?\b/.test(l)), said = rest.filter(l => !stops.includes(l))
      out += `<div class="step ${kind}"><span class="n">${s.n}</span><div><b>${escape(name)}</b>${kind ? ` <span class="tag">${kind}</span>` : ''}${at ? ' ' + cite(at[1], at[2], false, 'line ' + at[2]) : ''}` +
        (said.length ? `<div>${inlineCode(said.join(' '), true)}</div>` : '') + stops.map(l => `<div class="stop">${inlineCode(l.replace(/^[└├─╰\s]+/, ''), true)}</div>`).join('') + '</div></div>'
    }
    return `<div class="map">${out}</div></div>`
  }

  const parts = partsOf(text), merged = /\b(?:already|was|is) merged\b|already in (?:the )?(?:main|master)\b/i.test(parts.slice(0, 4).filter(p => ['In one line', 'Before you approve', ''].includes(p.name)).map(p => p.text).join('\n'))
  let points = 0
  const cards = {
    'In one line': t => `<header>${blocks(t)}</header>`,
    'Before you approve': t => {
      const { before, list } = entries(t, POINTS)
      return `<section><h2>${merged ? 'Check or fix next' : 'Before you approve'} <span id="progress"></span></h2>${before ? `<div class="hint">${blocks(before)}</div>` : ''}` + list.map(entry => {
        if (!/^\d/.test(entry)) return `<div class="aside">${blocks(entry.replace(/^- /, ''))}</div>`
        const { kind, shown } = labelled(entry.replace(/^\d+[.)]\s+/, ''))
        const from = cites.length, [, title, more] = /^(\*\*[\s\S]+?\*\*)\s*([\s\S]*)$/.exec(shown) || [, '', shown], n = points++
        const html = (title ? `<h3>${inline(title.replace(/\n\s*/g, ' '))}</h3>` : '') + blocks(more.replace(/^ {3}/gm, ''))
        return `<article class="${kind}" data-point="${n}">${kind ? `<span class="label">${LABELS[kind].join(' ')}</span>` : ''}${html}<div class="acts">` +
          (cites.length > from ? `<button class="act main" data-open="${from}">Open code</button>` : '') + button('Copy as comment', plainText(shown)) +
          `<label><input type="checkbox" data-check="${n}"> Checked</label></div></article>`
      }).join('') + '</section>'
    },
    'The product': t => `<section class="product"><h2>The product</h2>${blocks(t)}</section>`,
    'The flow': t => { const map = drawn(t); return `<section><h2>The flow</h2>${map ? map + `<details><summary>As text</summary>${blocks(t)}</details>` : blocks(t)}</section>` },
    'Each changed function': t => {
      // Entries begin with a name in bold. Where they are bullets, so are the names; otherwise a bullet is an argument.
      const bold = /^(?:#+ )?(?:\*\*|`)/m.test(t), rest = /^(?:\*\*|#+ )?(?:The other|Others?\b|Functions? that|Pass|Tests?\b|Docs?\b|Only)/
      const { before, list } = entries(t, new RegExp(rest.source + '|' + (bold ? '^(?:#+ )?(?:\\*\\*|`)' : '^- (?:\\*\\*|`)')))
      if (!list.length) return `<section><h2>Each changed function</h2>${blocks(t)}</section>`
      return `<section><h2>Each changed function <button class="act" id="all">Open all</button></h2>${before ? blocks(before) : ''}` + list.map(entry => {
        if (rest.test(entry)) return `<div class="line">${blocks(entry)}</div>`
        const [first, ...more] = entry.replace(/^(?:- )?(?:#+ )?/, '').split('\n')
        return more.join('').trim() ? `<details><summary>${inline(first)}</summary>${blocks(more.join('\n').replace(bold ? /^$/ : /^ {2}/gm, ''))}</details>` : `<div class="line">${inline(first)}</div>`
      }).join('') + '</section>'
    },
    'Worth knowing': t => {
      const list = knowing('## Worth knowing\n' + t)
      if (!list.length) return `<section><h2>Worth knowing</h2>${blocks(t)}</section>`
      return `<section><h2>Worth knowing</h2>` + list.map(k => {
        const c = named(k.name, languageOf(k.path || last))
        return `<details><summary><b>${escape(k.name)}</b></summary>${blocks(k.rest.replace(/^[\s:–—-]+/, ''))}` + (c ? `<div class="aside"><p>${escape(c.what)}</p><p><b>Solves:</b> ${escape(c.solves)}</p>${c.look ? `<p><b>Look for:</b> ${escape(c.look)}</p>` : ''}</div>` : '') + '</details>'
      }).join('') + '</section>'
    },
    end: t => {
      const { before, list } = entries(t, /^\W*[A-C][.)]\W/)
      const ask = list.map(q => { const [first, ...rest] = q.split('\n\n'), letter = /[A-C]/.exec(first)[0], said = plainText(first).replace(/^\W*[A-C][.)]\W*/, ''); return [`<li>${button(letter, said)} ${escape(said)}</li>`, rest.join('\n\n')] })
      return (ask.length ? `<section><h2>Ask next</h2><p class="hint">Click a letter to copy the question, then paste it into the chat.</p><ul class="questions">${ask.map(a => a[0]).join('')}</ul></section>` : '') +
        (before ? `<footer>${blocks(before)}</footer>` : '')
    },
  }
  const body = parts.map(p => (cards[p.name] || (t => p.name ? `<section><h2>${p.name}</h2>${blocks(t)}</section>` : `<div class="hint">${blocks(t)}</div>`))(p.text)).join('')
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'">
<meta name="viewport" content="width=device-width"><title>PRism</title><style nonce="${nonce}">${STYLE}</style></head><body>
<div class="badges">${merged ? '<span>Merged</span>' : ''}${points ? `<span>${points} ${points === 1 ? 'point' : 'points'}</span>` : ''}${commit ? `<span title="The commit that lines open at">${escape(commit.slice(0, 7))}</span><button class="act main" data-graph="1">See it as a graph</button><button class="act" data-beside="1">Show beside the code</button>` : ''}</div>
${body}<script nonce="${nonce}">${SCRIPT}</script></body></html>`
  return { html, cites, copies }
}

const STYLE = `
body{font:var(--vscode-font-size,13px)/1.6 var(--vscode-font-family,sans-serif);color:var(--vscode-foreground);max-width:820px;margin:0 auto;padding:16px 24px 64px}
h2{font-size:1.15em;margin:32px 0 10px;display:flex;align-items:center;gap:10px}
h3{font-size:1.05em;margin:4px 0 6px;line-height:1.45}p{margin:6px 0}ul{margin:6px 0;padding-left:20px}li{margin:3px 0}
header p{font-size:1.2em;line-height:1.5}
code,pre,.cite{font-family:var(--vscode-editor-font-family,monospace);font-size:.92em}
code{background:var(--vscode-textCodeBlock-background);padding:1px 4px;border-radius:3px}
pre{background:var(--vscode-textCodeBlock-background);padding:12px;border-radius:6px;overflow-x:auto;line-height:1.7}
button{font:inherit;cursor:pointer;border:0;border-radius:4px}
button:focus-visible,summary:focus-visible,input:focus-visible{outline:1px solid var(--vscode-focusBorder);outline-offset:2px}
.cite{background:none;padding:0;color:var(--vscode-textLink-foreground);text-align:left;overflow-wrap:anywhere}.cite:hover{text-decoration:underline}
.act{font-size:.9em;padding:3px 10px;border:1px solid var(--vscode-button-border,var(--vscode-panel-border,#8884));color:var(--vscode-button-secondaryForeground);background:var(--vscode-button-secondaryBackground)}.act:hover{background:var(--vscode-button-secondaryHoverBackground)}
.act.main{color:var(--vscode-button-foreground);background:var(--vscode-button-background)}.act.main:hover{background:var(--vscode-button-hoverBackground)}
.badges{display:flex;align-items:center;gap:8px}.badges span{font-size:.85em;padding:1px 9px;border-radius:10px;color:var(--vscode-badge-foreground);background:var(--vscode-badge-background)}
article{border:1px solid var(--vscode-panel-border,#8884);border-left:4px solid var(--vscode-panel-border,#888);border-radius:6px;padding:8px 14px 10px;margin:10px 0}
article.fix{border-left-color:var(--vscode-charts-red,#e5534b)}article.ask{border-left-color:var(--vscode-charts-yellow,#d9a514)}article.note{border-left-color:var(--vscode-charts-blue,#3b8eea)}
article.done{opacity:.55}.label{font-weight:600;font-size:.9em}
.acts{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:8px}.acts label{margin-left:auto;cursor:pointer}
.aside{margin:8px 0;padding-left:14px;border-left:2px solid var(--vscode-panel-border,#8884)}
.hint,footer,#progress{color:var(--vscode-descriptionForeground);font-size:.94em}#progress{font-weight:400}
details,.line{border-top:1px solid var(--vscode-panel-border,#8884);padding:7px 2px}summary{cursor:pointer}details[open]{padding-bottom:12px}
table{border-collapse:collapse;margin:8px 0;width:100%}th,td{text-align:left;vertical-align:top;padding:5px 10px 5px 0;border-bottom:1px solid var(--vscode-panel-border,#8884)}
.map{margin:10px 0}.where{border:1px solid var(--vscode-panel-border,#8884);border-radius:8px;padding:6px 10px 10px;background:var(--vscode-textCodeBlock-background)}
.file{font:.85em var(--vscode-editor-font-family,monospace);color:var(--vscode-descriptionForeground);margin-bottom:4px;overflow-wrap:anywhere}.arrow{text-align:center;color:var(--vscode-descriptionForeground);line-height:1.5}
.step{display:flex;gap:10px;margin-top:6px;padding:6px 10px;border-radius:6px;border-left:4px solid var(--vscode-panel-border,#888);background:var(--vscode-editor-background)}.step>div{min-width:0}.step .n{color:var(--vscode-descriptionForeground);min-width:1.4em;text-align:right}
.step.new{border-left-color:var(--vscode-charts-green,#3fb950)}.step.changed{border-left-color:var(--vscode-charts-yellow,#d9a514)}.step.new,.step.changed,.step{color:inherit}
.tag{font-size:.8em;padding:0 6px;border-radius:8px;border:1px solid currentColor;opacity:.75}.stop{font-size:.94em;margin-top:3px;padding-left:10px;border-left:2px dotted var(--vscode-charts-red,#e5534b)}
.product{color:var(--vscode-descriptionForeground)}.product h2{font-size:1em;margin-top:18px}
.changed{color:var(--vscode-charts-yellow,#d9a514)}.new{color:var(--vscode-charts-green,#3fb950)}
.questions{list-style:none;padding:0}.questions li{display:flex;gap:10px;align-items:baseline;margin:8px 0}footer{margin-top:32px;border-top:1px solid var(--vscode-panel-border,#8884)}`

const SCRIPT = `
const api=acquireVsCodeApi(),checked=new Set(api.getState()||[]),boxes=[...document.querySelectorAll('[data-check]')]
const show=()=>{for(const b of boxes){b.checked=checked.has(b.dataset.check);b.closest('article').classList.toggle('done',b.checked)}
const p=document.getElementById('progress');if(p&&boxes.length)p.textContent=checked.size+' of '+boxes.length+' checked'}
document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;e.preventDefault()
if(b.id==='all'){const all=[...document.querySelectorAll('details')],open=all.some(d=>!d.open);all.forEach(d=>d.open=open);b.textContent=open?'Close all':'Open all'}
else if(b.dataset.open)api.postMessage({open:+b.dataset.open})
else if(b.dataset.graph)api.postMessage({graph:1})
else if(b.dataset.beside)api.postMessage({beside:1})
else if(b.dataset.copy){api.postMessage({copy:+b.dataset.copy});const was=b.textContent;b.textContent='Copied';setTimeout(()=>b.textContent=was,1200)}})
document.addEventListener('change',e=>{const i=e.target.dataset.check;if(i===undefined)return;checked[e.target.checked?'add':'delete'](i);api.setState([...checked]);show()})
show()`

module.exports = { render, partsOf, knowing, remarks }
