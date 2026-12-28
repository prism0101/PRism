// Draws a graph as a page. Names come from somebody's code, so all of them are escaped, and the page can only send back numbers.
const escape = text => String(text).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';')
const WIDE = 212, HIGH = 48, GAP = 84, ROW = 62, MAX = 40
const HOW = { new: 'New', changed: 'Changed', removed: 'Removed', address: 'Address', other: 'Other repository' }
const base = p => p.split('/').pop(), short = (s, n) => s.length > n ? s.slice(0, n - 1) + '…' : s

// Puts what calls to the left of what it calls. A loop is cut where it closes.
function columns(ids, links) {
  const next = new Map(ids.map(i => [i, []])), level = new Map(), state = new Map()
  for (const l of links) if (next.has(l.from) && next.has(l.to) && l.from !== l.to) next.get(l.from).push(l.to)
  const order = [], visit = i => { state.set(i, 1); next.set(i, next.get(i).filter(t => state.get(t) !== 1)); for (const t of next.get(i)) if (!state.has(t)) visit(t); state.set(i, 2); order.unshift(i) }
  for (const i of ids) if (!state.has(i)) visit(i)
  for (const i of order) level.set(i, level.get(i) || 0)
  for (const i of order) for (const t of next.get(i)) level.set(t, Math.max(level.get(t), level.get(i) + 1))
  return level
}

// Boxes: {id, name, sub, kind, about}. Links: {from, to, sure, wide}. Returns an SVG.
function draw(boxes, links, level, label) {
  const least = Math.min(...boxes.map(b => level.get(b.id))), cols = []
  for (const b of boxes) (cols[level.get(b.id) - least] ||= []).push(b)
  const list = cols.filter(Boolean), y = new Map()
  for (const col of list) { col.sort((a, b) => a.sub < b.sub ? -1 : a.sub > b.sub ? 1 : 0); col.forEach((b, i) => y.set(b.id, i)) }
  // Moves each box towards what it is tied to, so that fewer lines cross.
  for (let round = 0; round < 6; round++) for (const col of round % 2 ? [...list].reverse() : list) {
    const pull = new Map(col.map(b => { const near = links.flatMap(l => l.from === b.id ? [y.get(l.to)] : l.to === b.id ? [y.get(l.from)] : []); return [b.id, near.length ? near.reduce((s, n) => s + n, 0) / near.length : y.get(b.id)] }))
    col.sort((a, b) => pull.get(a.id) - pull.get(b.id)).forEach((b, i) => y.set(b.id, i))
  }
  const tall = Math.max(...list.map(c => c.length)), place = new Map()
  list.forEach((col, c) => col.forEach((b, i) => place.set(b.id, [c * (WIDE + GAP) + 4, (i + (tall - col.length) / 2) * ROW + 4])))
  const w = list.length * (WIDE + GAP) - GAP + 8, h = tall * ROW + 4
  const lines = links.filter(l => place.has(l.from) && place.has(l.to)).map(l => {
    const [ax, ay] = place.get(l.from), [bx, by] = place.get(l.to), y1 = ay + HIGH / 2, y2 = by + HIGH / 2, back = bx <= ax
    const x1 = ax + WIDE, x2 = back ? bx + WIDE : bx, bend = back ? 46 : Math.max(30, (x2 - x1) / 2)
    return `<path class="link${l.sure ? '' : ' maybe'}" data-from="${l.from}" data-to="${l.to}" stroke-width="${l.wide || 1.4}" marker-end="url(#end)" d="M${x1} ${y1}C${x1 + bend} ${y1} ${back ? x2 + bend : x2 - bend} ${y2} ${back ? x2 + 3 : x2 - 3} ${y2}"/>`
  }).join('')
  const drawn = boxes.map(b => { const [x, top] = place.get(b.id); return `<g class="box ${b.kind || ''}" data-box="${b.id}" tabindex="0" role="button" aria-label="${escape((HOW[b.kind] ? HOW[b.kind] + ': ' : '') + b.name + ', ' + b.sub)}" transform="translate(${x} ${top})"><title>${escape(b.name + '\n' + (b.full || b.sub))}</title><rect width="${WIDE}" height="${HIGH}" rx="7"/><rect class="edge" width="5" height="${HIGH}" rx="2.5"/><text x="15" y="20">${escape(short(b.name, 25))}</text><text class="sub" x="15" y="37">${escape(short(b.sub, 32))}</text>${b.badge ? `<text class="badge ${b.badge[1]}" x="${WIDE - 9}" y="37" text-anchor="end">${escape(b.badge[0])}</text>` : ''}</g>` }).join('')
  return `${w > 640 ? '<button class="fit" data-fit>Fit to width</button>' : ''}<div class="wide"><svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="group" aria-label="${escape(label)}"><defs><marker id="end" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0L8 4L0 8z"/></marker></defs>${lines}${drawn}</svg></div>`
}

function render(graph, { title, repo, notes = [], found = [], nonce = '', whole = false } = {}) {
  const { nodes, links } = graph, opens = [], cut = []
  const note = (kind, place) => notes.find(n => n.kind === kind && n.place === place)?.text
  const open = (path, line, text, old) => `<button class="cite" data-open="${opens.push({ path, line, ...(old && { old }) }) - 1}" title="Open ${escape(path)}:${line}">${escape(text)}</button>`
  const into = new Map(), out = new Map(), add = (m, k, l) => m.has(k) ? m.get(k).push(l) : m.set(k, [l])
  for (const l of links) { add(into, l.to, l); add(out, l.from, l) }
  const called = n => n.name || 'top of ' + base(n.file)
  const said = text => text ? `<p class="note">${escape(text)} <span>written by AI</span></p>` : ''
  const listed = (head, rows, none) => `<div><h3>${head}</h3>${rows.length ? `<ul>${rows.slice(0, 12).map(r => `<li>${r}</li>`).join('')}</ul>${rows.length > 12 ? `<p>and ${rows.length - 12} more</p>` : ''}` : `<p>${none}</p>`}</div>`
  const row = (l, n) => open(nodes[l.from].file, l.line, called(n) + ' · ' + base(nodes[l.from].file) + ':' + l.line) + (l.sure ? '' : ' <span class="tag">by name</span>')

  // --- The change
  let first = ''
  const about = []
  const all = nodes.filter(n => n.how && !n.test), weight = n => (into.get(n.id)?.length || 0) + (out.get(n.id)?.length || 0), HAS = { new: 2, removed: 2, changed: 1 }
  const core = all.length > MAX ? [...all].sort((a, b) => HAS[b.how] - HAS[a.how] || weight(b) - weight(a)).slice(0, MAX) : all
  if (all.length > core.length) cut.push(`${all.length - core.length} more changed functions are not drawn`)
  if (core.length) {
    const ids = new Set(core.map(n => n.id)), level = columns([...ids], links), boxes = [], ties = links.filter(l => ids.has(l.from) && ids.has(l.to)), around = new Map()
    let hidden = 0
    for (const [side, key, other] of [[into, 'from', -1], [out, 'to', 1]]) {
      // A large change is drawn with less around it. The lists have the rest.
      let budget = core.length > 8 ? 10 : 24
      for (const n of core) {
        const near = (side.get(n.id) || []).filter(l => !ids.has(l[key]) && !nodes[l[key]].test).sort((a, b) => b.sure - a.sure)
        near.forEach((l, i) => {
          const known = around.has(l[key])
          if (!known && (i >= (core.length > 8 ? 2 : 5) || budget <= 0)) { hidden++; return }
          if (!known) { budget--; around.set(l[key], other) }
          ties.push(l)
        })
      }
    }
    if (hidden) cut.push(`${hidden} more callers or calls are in the lists, not in the picture`)
    for (const [id, side] of around) { const near = ties.flatMap(l => side < 0 ? (l.from === id && ids.has(l.to) ? [level.get(l.to)] : []) : (l.to === id && ids.has(l.from) ? [level.get(l.from)] : [])); level.set(id, side < 0 ? Math.min(...near) - 1 : Math.max(...near) + 1) }
    // A test may reach a function through others, or through its address.
    const reached = new Map(), line = links.filter(l => nodes[l.from].test).map(l => l.to)
    for (const id of line) reached.set(id, true)
    for (let i = 0; i < line.length; i++) for (const l of out.get(line[i]) || []) if (!reached.has(l.to)) { reached.set(l.to, true); line.push(l.to) }
    for (const id of [...ids, ...around.keys()]) {
      const n = nodes[id], tests = (into.get(id) || []).filter(l => nodes[l.from].test), ways = n.how ? graph.routes.filter(r => r.file === n.file && r.name === n.name).flatMap(r => r.tests || []) : []
      boxes.push({ id, name: called(n), sub: base(n.file) + (n.name ? ':' + n.from : ''), full: n.file, kind: n.how || '', badge: n.how && n.how !== 'removed' ? tests.length ? ['✓ test', 'ok'] : ways.length ? ['✓ by address', 'ok'] : reached.has(id) ? ['indirect test', ''] : ['no test seen', ''] : undefined })
      const rest = side => (side.get(id) || []).filter(l => !nodes[l.from].test)
      about.push(`<section class="about" data-about="${id}" hidden><h2>${escape(called(n))} ${n.how ? `<span class="tag ${n.how}">${HOW[n.how]}</span>` : ''}</h2><p>${open(n.file, n.from, n.file + ':' + n.from, n.how === 'removed')}</p>${said(note('function', n.file + ':' + n.name))}<div class="lists">` +
        listed('Called by', rest(into).map(l => row(l, nodes[l.from])), n.how === 'removed' ? 'Nothing calls it any more, as far as names show.' : 'No caller found. A framework, an interface or another program may call it.') +
        (n.how === 'removed' ? '' : listed('Calls', rest(out).map(l => row(l, nodes[l.to])), 'Nothing in this repository that could be found.') + (n.test ? '' : listed('Tests', [...tests.map(l => row(l, nodes[l.from])), ...ways.map(t => open(t.file, t.line, base(t.file) + ':' + t.line) + ' <span class="tag">by address</span>')], reached.has(id) ? 'None call it directly, but one calls something that leads here.' : 'None seen. A test may still reach it through an interface or a framework.'))) + '</div></section>')
    }
    // The addresses that lead in, and who uses them in the other repositories.
    let extra = -1
    const seen = new Map()
    for (const r of graph.routes) {
      const to = core.find(n => n.file === r.file && n.name === r.name)
      if (!to || seen.has(r.route + to.id) || seen.size > 11) continue
      const id = extra--, users = found.filter(f => f.route === r.route)
      seen.set(r.route + to.id, id); level.set(id, level.get(to.id) - 1); ties.push({ from: id, to: to.id, sure: true })
      boxes.push({ id, name: r.route, sub: 'address', kind: 'address' })
      about.push(`<section class="about" data-about="${id}" hidden><h2>${escape(r.route)}</h2><p>An address in the text of ${escape(to.name)}, or right above it.</p><div class="lists">${listed('Used in other open repositories', users.map(u => open(u.repo + '/' + u.file, u.line, u.repo + '/' + u.file + ':' + u.line)), 'Not found.')}</div></section>`)
      for (const u of users) {
        const at = extra--
        level.set(at, level.get(id) - 1); ties.push({ from: at, to: id, sure: false }); boxes.push({ id: at, name: u.repo, sub: base(u.file) + ':' + u.line, full: u.file, kind: 'other' })
        about.push(`<section class="about" data-about="${at}" hidden><h2>${escape(u.repo)} <span class="tag other">Other repository</span></h2><p>${open(u.repo + '/' + u.file, u.line, u.repo + '/' + u.file + ':' + u.line)}</p><p>It has the text ${escape(u.to)}, found as it is checked out there. Check that it means this address.</p></section>`)
      }
    }
    const many = k => core.filter(n => n.how === k).length
    first = `<p class="sum">${['new', 'changed', 'removed'].filter(many).map(k => `<b class="${k}">${many(k)}</b> ${k}`).join(' · ')}${found.length ? ` · used in <b>${new Set(found.map(f => f.repo)).size}</b> other ${new Set(found.map(f => f.repo)).size === 1 ? 'repository' : 'repositories'}` : ''}</p>` + draw(boxes, ties, level, 'What the change touches')
  }

  // --- The whole repository
  const code = nodes.filter(n => !n.test && n.how !== 'removed'), parts = (f, d) => f.split('/').slice(0, -1).slice(0, d).join('/') || '(top folder)'
  let deep = 1
  while (deep < 8 && new Set(code.map(n => parts(n.file, deep + 1))).size <= 24 && new Set(code.map(n => parts(n.file, deep + 1))).size >= new Set(code.map(n => parts(n.file, deep))).size && code.some(n => n.file.split('/').length > deep + 1)) deep++
  const mods = new Map()
  for (const n of code) { const m = parts(n.file, deep); if (!mods.has(m)) mods.set(m, { id: 'm' + mods.size, name: m, all: [] }); mods.get(m).all.push(n) }
  const top = [...mods.values()].filter(m => m.all.some(n => n.name || n.how)).sort((a, b) => b.all.length - a.all.length).slice(0, 30), sums = new Map()
  if (mods.size > top.length) cut.push(`${mods.size - top.length} small modules are not drawn`)
  for (const l of links) { const a = nodes[l.from], b = nodes[l.to]; if (a.test || b.test || b.how === 'removed') continue; const f = mods.get(parts(a.file, deep)), t = mods.get(parts(b.file, deep)); if (f === t || !top.includes(f) || !top.includes(t)) continue; const k = f.id + '>' + t.id, s = sums.get(k) || { from: f.id, to: t.id, n: 0, sure: false }; s.n++; s.sure ||= l.sure; sums.set(k, s) }
  const ties = [...sums.values()].map(s => ({ ...s, wide: Math.min(5, 1 + Math.log2(s.n)).toFixed(1) }))
  const boxes = top.map(m => {
    const real = m.all.filter(n => n.name), hot = m.all.filter(n => n.how), of = (k, o) => ties.filter(t => t[k] === m.id).sort((a, b) => b.n - a.n).map(t => `${escape(top.find(x => x.id === t[o]).name)} <span class="tag">${t.n}</span>`)
    const used = [...real].sort((a, b) => (into.get(b.id)?.length || 0) - (into.get(a.id)?.length || 0)).filter(n => into.has(n.id))
    about.push(`<section class="about" data-about="${m.id}" hidden><h2>${escape(m.name)}</h2>${said(note('module', m.name))}<div class="lists">${hot.length ? listed('Touched by this change', hot.map(n => open(n.file, n.from, called(n) + ' · ' + base(n.file) + ':' + n.from)), '') : ''}${listed('Called most', used.map(n => open(n.file, n.from, n.name + ' · ' + base(n.file) + ':' + n.from) + ` <span class="tag">${into.get(n.id).length}</span>`), 'Nothing found.')}${listed('Uses', of('from', 'to'), 'No other module.')}${listed('Used by', of('to', 'from'), 'No other module.')}</div></section>`)
    return { id: m.id, name: m.name.split('/').slice(-2).join('/'), full: m.name, sub: real.length + (real.length === 1 ? ' function' : ' functions'), kind: hot.length ? 'changed' : '', badge: hot.length ? [hot.length + ' touched', 'none'] : undefined }
  })
  const map = boxes.length ? `${said(note('product', '.')?.replace(/ \| /g, ' · '))}` + draw(boxes, ties, columns(boxes.map(b => b.id), ties), 'The modules of the repository') : '<p>No code that PRism can read. It knows Go, Rust, Python, TypeScript, JavaScript, Java, Kotlin, C#, C, C++, Ruby, PHP, Swift and Scala.</p>'
  if (graph.left) cut.push(`${graph.left} large or extra files were not read`)
  const show = whole || !first ? 'map' : 'change', sure = links.filter(l => l.sure).length
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'">
<meta name="viewport" content="width=device-width"><title>PRism</title><style nonce="${nonce}">${STYLE}</style></head><body>
<h1>${escape(title || repo)}</h1><div class="tabs" role="tablist">${whole ? '' : `<button role="tab" data-tab="change" aria-selected="${show === 'change'}">This change</button>`}<button role="tab" data-tab="map" aria-selected="${show === 'map'}">Whole repository</button></div>
${whole ? '' : `<div data-panel="change"${show === 'change' ? '' : ' hidden'}>${first || '<p>No function was changed outside tests, as far as PRism can read.</p>'}</div>`}<div data-panel="map"${show === 'map' ? '' : ' hidden'}>${map}</div>
<p class="key"><span class="k new">new</span><span class="k changed">changed</span><span class="k removed">removed</span><span class="k address">address</span><span class="k other">other repository</span><span>── read from the code</span><span>╌╌ matched by name only</span></p>
<div id="hint">Click a box to see what calls it and what it calls. Arrows go from the caller to what it calls.</div>${about.join('')}
<footer>Read from the code without an AI, by patterns: ${sure} links are sure and ${links.length - sure} match by name only. Calls through an interface, a callback or a framework can be missing.${cut.length ? ' ' + escape(cut.join('. ')) + '.' : ''}</footer>
<script nonce="${nonce}">${SCRIPT}</script></body></html>`
  return { html, opens }
}

const STYLE = `
body{font:var(--vscode-font-size,13px)/1.55 var(--vscode-font-family,sans-serif);color:var(--vscode-foreground);margin:0;padding:14px 20px 48px}
h1{font-size:1.25em;margin:0 0 10px}h2{font-size:1.1em;margin:0 0 4px}h3{font-size:.95em;margin:10px 0 4px}p{margin:4px 0}ul{margin:0;padding-left:18px}[hidden]{display:none!important}
button{font:inherit;cursor:pointer;border:0;background:none;color:inherit}button:focus-visible{outline:1px solid var(--vscode-focusBorder);outline-offset:2px}
.tabs{display:flex;gap:4px;margin-bottom:10px;border-bottom:1px solid var(--vscode-panel-border,#8884)}.tabs button{padding:5px 12px;border-bottom:2px solid transparent}.tabs [aria-selected=true]{border-color:var(--vscode-focusBorder);font-weight:600}
.wide{overflow:auto;max-height:62vh;border:1px solid var(--vscode-panel-border,#8884);border-radius:8px;padding:10px;background:var(--vscode-textCodeBlock-background)}svg{display:block;margin:auto}
.fit{float:right;font-size:.9em;color:var(--vscode-textLink-foreground);padding:2px 4px}.wide{clear:both}.wide.small svg{width:100%;height:auto}
.box{cursor:pointer;outline:none;--c:var(--vscode-panel-border,#888)}.box rect{fill:var(--vscode-editor-background);stroke:var(--vscode-panel-border,#888)}.box .edge{fill:var(--c);stroke:none}.box text{fill:var(--vscode-foreground);font-weight:600}
.box .sub,.box .badge{font-size:.85em;font-weight:400;fill:var(--vscode-descriptionForeground)}.box .badge.ok{fill:var(--vscode-charts-green,#3fb950)}.box .badge.none{fill:var(--vscode-charts-yellow,#d9a514)}
.new{--c:var(--vscode-charts-green,#3fb950)}.changed{--c:var(--vscode-charts-yellow,#d9a514)}.removed{--c:var(--vscode-charts-red,#e5534b)}.address{--c:var(--vscode-charts-purple,#a371f7)}.other{--c:var(--vscode-charts-blue,#3b8eea)}
.box.new rect:first-of-type,.box.changed rect:first-of-type,.box.removed rect:first-of-type,.box.address rect:first-of-type,.box.other rect:first-of-type{stroke:var(--c)}.box:hover rect:first-of-type,.box:focus-visible rect:first-of-type,.box.on rect:first-of-type{stroke:var(--vscode-focusBorder);stroke-width:2.5}
.link{fill:none;stroke:var(--vscode-descriptionForeground,#888);opacity:.75}.maybe{stroke-dasharray:5 4}marker path{fill:var(--vscode-descriptionForeground,#888)}.dim{opacity:.18}.link.on{stroke:var(--vscode-focusBorder);opacity:1}
.sum b,.k{color:var(--c)}.key{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:.9em;color:var(--vscode-descriptionForeground);margin:8px 0}.k::before{content:'■ '}
.about{border:1px solid var(--vscode-panel-border,#8884);border-radius:8px;padding:12px 16px;margin-top:12px}.lists{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:4px 24px}
.cite{font-family:var(--vscode-editor-font-family,monospace);font-size:.92em;color:var(--vscode-textLink-foreground);padding:0;text-align:left;overflow-wrap:anywhere}.cite:hover{text-decoration:underline}
.tag{font-size:.8em;font-weight:400;padding:0 6px;border-radius:8px;border:1px solid var(--c,currentColor);color:var(--c,var(--vscode-descriptionForeground))}.note span{font-size:.85em;color:var(--vscode-descriptionForeground)}
#hint,footer{color:var(--vscode-descriptionForeground);font-size:.94em}footer{margin-top:20px;border-top:1px solid var(--vscode-panel-border,#8884);padding-top:8px}`

const SCRIPT = `
const api=acquireVsCodeApi(),every=q=>[...document.querySelectorAll(q)]
const aim=()=>{const w=every('.wide').find(e=>e.offsetParent),b=w&&(w.querySelector('.box.new,.box.changed,.box.removed')||w.querySelector('.box'));if(b){const o=w.getBoundingClientRect(),r=b.getBoundingClientRect();w.scrollBy(r.left-o.left-Math.min(240,o.width/3),r.top-o.top-o.height/3)}}
const pick=id=>{every('.about').forEach(a=>a.hidden=a.dataset.about!==id);document.getElementById('hint').hidden=id!==undefined
const near=new Set([id]);every('.link').forEach(l=>{const on=l.dataset.from===id||l.dataset.to===id;if(on){near.add(l.dataset.from);near.add(l.dataset.to)}l.classList.toggle('on',on);l.classList.toggle('dim',id!==undefined&&!on)})
every('.box').forEach(b=>{b.classList.toggle('on',b.dataset.box===id);b.classList.toggle('dim',id!==undefined&&!near.has(b.dataset.box))})}
document.addEventListener('click',e=>{const b=e.target.closest('[data-box]'),t=e.target.closest('button')
if(b)return pick(b.classList.contains('on')?undefined:b.dataset.box)
if(t&&t.dataset.open)api.postMessage({open:+t.dataset.open})
else if(t&&'fit'in t.dataset)t.textContent=t.nextElementSibling.classList.toggle('small')?'Full size':'Fit to width'
else if(t&&t.dataset.tab){every('[data-tab]').forEach(x=>x.setAttribute('aria-selected',x===t));every('[data-panel]').forEach(p=>p.hidden=p.dataset.panel!==t.dataset.tab);pick();aim()}
else if(e.target.closest('svg'))pick()})
document.addEventListener('keydown',e=>{if(e.key==='Escape')pick();if((e.key==='Enter'||e.key===' ')&&e.target.dataset&&e.target.dataset.box){e.preventDefault();pick(e.target.dataset.box)}})
aim()`

module.exports = { render, columns }
