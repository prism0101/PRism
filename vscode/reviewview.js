// The review as a page: one stop at a time. All text comes from a change or an AI, so it is escaped, and the page can only send back numbers.
const escape = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';')
const inline = s => escape(s).replace(/`([^`]+)`/g, '<code>$1</code>')
const plural = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many)

function render({ groups, plan, title, merged = false, answers = {}, nonce = '' }) {
  const opens = [], open = (e, text) => `<button class="link" data-open="${opens.push({ path: e.file, line: e.plus.length ? e.at : Math.max(1, e.from), ...(!e.plus.length && e.minus.length && { old: true }) }) - 1}" title="Open ${escape(e.file)} in the editor">${text}</button>`
  const by = i => groups[i - 1], count = s => s.edits.reduce((n, i) => n + by(i).edits.length, 0), total = groups.reduce((n, g) => n + g.edits.length, 0)
  function code(e, look) {
    if (e.note) return `<p class="none">${escape(e.note)}</p>`
    const row = (t, k, n) => `<div class="r ${k}${look && t.includes(look.line) ? ' look' : ''}"><i>${n}</i><b>${k === 'm' ? '-' : '+'}</b><span>${escape(t.slice(0, 600)) || ' '}</span></div>`
    const rows = [...e.minus.map((t, i) => row(t, 'm', e.from + i)), ...e.plus.map((t, i) => row(t, 'p', e.at + i))], hit = rows.findIndex(r => /^<div class="r . look/.test(r))
    if (rows.length <= 36) return `<div class="code">${rows.join('')}</div>`
    // A long edit opens at the line that decides.
    const a = Math.max(0, hit - 5), b = Math.min(rows.length, a + 24), fold = (l, w) => l.length ? `<details class="more"><summary>${plural(l.length, 'line')} ${w}</summary><div class="code">${l.join('')}</div></details>` : ''
    return fold(rows.slice(0, a), 'before this') + `<div class="code">${rows.slice(a, b).join('')}</div>` + fold(rows.slice(b), 'after this')
  }
  function group(i, s) {
    const g = by(i), e = g.first, look = s.look?.edit === i ? s.look : undefined, rest = g.edits.slice(1), name = e.file.split('/').pop(), dir = e.file.split('/').slice(0, -1).join('/')
    const where = /^(?:export |default |async |public |private |protected |static |pub )*(?:def|class|function|func|fn)\b\s*(?:\([^)]*\)\s*)?([\w$]+)/.exec(e.in)?.[1]
    return `<section class="edit${look ? ' key' : ''}"><div class="file">${open(e, escape(name))} <small>${escape(dir)}${e.note ? '' : ':' + (e.plus.length ? e.at : e.from)}${where ? ' · in ' + escape(where) : ''}</small>${look ? '<em>decides it</em>' : ''}</div>${code(e, look)}` +
      (rest.length ? `<details><summary>The same edit <b>${plural(rest.length, 'more time', 'more times')}</b>, compared word for word by a script${rest.some(r => r.differs.length) ? '. Where a name differs, it is shown' : ''}.</summary><ul>${rest.map(r => `<li>${open(r, escape(r.file) + ':' + r.at)}${r.differs.length ? ' ' + r.differs.map(d => `<code>${escape(d.slice(0, 120))}</code>`).join(' ') : ''}</li>`).join('')}</ul></details>` : '') + '</section>'
  }
  const page = (s, n) => {
    const key = s.look ? [s.look.edit] : [], left = s.edits.filter(i => !key.includes(i)), src = left.filter(i => !by(i).test), tests = left.filter(i => by(i).test)
    const loose = !key.length && !src.length, tested = tests.reduce((a, i) => a + by(i).edits.length, 0)
    return `<div data-stop="${n}" hidden><p class="kind">Stop ${n} of ${plan.stops.length} · ${s.kind === 'judge' ? 'your decision' : 'only skim'}</p><h1 tabindex="-1">${inline(s.title)}</h1>${s.why ? `<p class="why">${inline(s.why)}</p>` : ''}` +
      (s.question ? `<div class="q"><p>${inline(s.question)}</p>${s.risk ? `<small>If not: ${inline(s.risk)}</small>` : ''}</div>` : '') +
      // The code that decides stands right below the question.
      key.map(i => group(i, s)).join('') + (s.also.length ? `<div class="also"><b>Also look at</b><ul>${s.also.map(a => `<li>${inline(a)}</li>`).join('')}</ul></div>` : '') + src.map(i => group(i, s)).join('') + (!tests.length ? '' : loose ? tests.map(i => group(i, s)).join('') : `<details class="tests"><summary>${plural(tested, 'edit')} in tests that belong to this</summary>${tests.map(i => group(i, s)).join('')}</details>`) + '</div>'
  }
  const judge = plan.stops.filter(s => s.kind === 'judge').length, files = new Set(groups.flatMap(g => g.edits.map(e => e.file))).size, end = plan.stops.length + 1
  const data = JSON.stringify({ total, answers, stops: plan.stops.map(s => ({ q: s.question || s.title, k: s.kind, n: count(s), f: by(s.look?.edit ?? s.edits[0]).first.file })) }).replace(/</g, '\\u003c')
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'">
<meta name="viewport" content="width=device-width"><title>PRism</title><style nonce="${nonce}">${STYLE}</style></head><body>
<header><div class="top"><b>${escape(title)}${merged ? ' · merged' : ''}</b><span id="done" aria-live="polite"></span></div><div class="bar">${plan.stops.map((s, i) => `<button data-go="${i + 1}" title="${escape(s.title)}" aria-label="Stop ${i + 1}: ${escape(s.title)}"></button>`).join('')}</div></header>
<main><div data-stop="0"><p class="kind">The whole change</p><h1 tabindex="-1">${plan.idea ? inline(plan.idea) : escape(title)}</h1>
<p class="why"><b>${plural(total, 'edit')}</b> in ${plural(files, 'file')}, to read as <b>${plural(plan.stops.length, 'stop')}</b>${plan.ai ? `. <b>${judge || 'None'}</b> ${judge === 1 ? 'needs' : 'need'} a decision from you.` : ', folder by folder.'}</p>
<ol>${plan.stops.map((s, i) => `<li><button class="link" data-go="${i + 1}">${inline(s.title)}</button> <small>${s.kind === 'judge' ? 'decide' : 'skim'} · ${plural(count(s), 'edit')}</small></li>`).join('')}</ol>
<p class="hint">${plan.ai ? 'An AI chose the stops and wrote the words, and it can be wrong. A script counted the edits and checked that each one is in a stop.' + (plan.lost ? ` The AI had left out ${plan.lost}.` : '') : 'No AI was used. A script counted the edits, put equal ones together and checked that each one is in a stop.'} Your place is kept if you close this.</p></div>
${plan.stops.map((s, i) => page(s, i + 1)).join('')}
<div data-stop="${end}" hidden><p class="kind">The end</p><h1 id="sum" tabindex="-1"></h1><p class="why" id="left"></p><textarea id="out" aria-label="Questions for the author"></textarea><p><button id="copy" class="act">Copy</button></p><p class="hint">PRism posts nothing. Paste this into your review yourself.</p></div></main>
<footer><button id="back" class="act">Back <kbd>←</kbd></button><button id="no" class="act">Ask the author <kbd>A</kbd></button><button id="yes" class="act main"><span></span> <kbd>Enter</kbd></button></footer>
<script nonce="${nonce}">const D=${data};${SCRIPT}</script></body></html>`
  return { html, opens }
}

const STYLE = `
*{box-sizing:border-box}body{margin:0;padding:0;font:var(--vscode-font-size,13px)/1.55 var(--vscode-font-family,sans-serif);color:var(--vscode-foreground);background:var(--vscode-editor-background)}button{font:inherit;cursor:pointer;color:inherit;border:0;background:none}[hidden]{display:none!important}
button:focus-visible,summary:focus-visible{outline:1px solid var(--vscode-focusBorder);outline-offset:2px}h1:focus{outline:none}
header{position:sticky;top:0;z-index:2;background:var(--vscode-editor-background);border-bottom:1px solid var(--vscode-panel-border,#8884);padding:9px 22px}.top{display:flex;justify-content:space-between;gap:16px}.top span{color:var(--vscode-descriptionForeground)}
.bar{display:flex;gap:4px;margin-top:7px}.bar button{flex:1;height:7px;border-radius:4px;background:var(--vscode-panel-border,#8886);padding:0}.bar .now{background:var(--vscode-focusBorder)}.bar .v1{background:var(--vscode-charts-green,#3fb950)}.bar .v2{background:var(--vscode-charts-yellow,#d9a514)}
main{max-width:980px;margin:0 auto;padding:22px 22px 110px}h1{font-size:1.75em;line-height:1.28;margin:3px 0 10px;max-width:34em}.kind,.hint,small{color:var(--vscode-descriptionForeground)}.kind{margin:0}.why{font-size:1.15em;max-width:66ch;margin:0 0 14px}ol li{margin:6px 0}
.q{border-left:4px solid var(--vscode-charts-yellow,#d9a514);background:var(--vscode-textCodeBlock-background);padding:12px 16px;border-radius:0 6px 6px 0;margin:0 0 12px}.q p{margin:0;font-size:1.22em;font-weight:600;max-width:62ch}.q small{display:block;margin-top:5px;font-size:1em}.also{margin:0 0 18px}.also ul{margin:4px 0;padding-left:20px}
.edit{border:1px solid var(--vscode-panel-border,#8884);border-radius:6px;margin:0 0 12px;overflow:hidden}.edit.key{border-color:var(--vscode-charts-yellow,#d9a514)}.file{padding:6px 12px;border-bottom:1px solid var(--vscode-panel-border,#8884);overflow-wrap:anywhere}.file em{float:right;font-style:normal;color:var(--vscode-charts-yellow,#d9a514)}
.link{color:var(--vscode-textLink-foreground);padding:0;text-align:left}.link:hover{text-decoration:underline}.file .link{font-weight:600}
.code{overflow-x:auto;font:var(--vscode-editor-font-size,13px)/1.55 var(--vscode-editor-font-family,monospace);padding:5px 0}.r{display:flex;min-width:max-content;padding-right:12px}.r i{width:52px;flex:none;text-align:right;font-style:normal;color:var(--vscode-editorLineNumber-foreground);user-select:none}.r b{width:24px;flex:none;text-align:center;font-weight:400;user-select:none}.r span{white-space:pre}
.p{background:var(--vscode-diffEditor-insertedLineBackground,#2ea04326)}.m{background:var(--vscode-diffEditor-removedLineBackground,#f8514926)}.look{background:var(--vscode-editor-findMatchHighlightBackground,#d9a51466);font-weight:700}
.none{padding:0 12px}details{padding:7px 12px;color:var(--vscode-descriptionForeground)}.edit>details:not(.more){border-top:1px solid var(--vscode-panel-border,#8884)}summary{cursor:pointer}summary b{color:var(--vscode-foreground)}.more .code{margin:4px -12px 0;color:var(--vscode-foreground)}.tests{padding:0;color:inherit}.tests>summary{margin:14px 0 8px}details ul{padding-left:18px}
code{font-family:var(--vscode-editor-font-family,monospace);font-size:.92em;background:var(--vscode-textCodeBlock-background);padding:1px 4px;border-radius:3px}.q code{background:var(--vscode-editor-background)}
footer{position:fixed;bottom:0;left:0;right:0;display:flex;justify-content:center;gap:10px;padding:10px 20px;background:var(--vscode-editor-background);border-top:1px solid var(--vscode-panel-border,#8884)}.act{padding:7px 16px;border-radius:4px;border:1px solid var(--vscode-button-border,var(--vscode-panel-border,#8884));background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground)}.act.main{background:var(--vscode-button-background);color:var(--vscode-button-foreground)}kbd{opacity:.75;font-size:.88em;font-family:inherit}
textarea{width:100%;min-height:220px;font:inherit;color:var(--vscode-input-foreground);background:var(--vscode-input-background);border:1px solid var(--vscode-panel-border,#8884);border-radius:4px;padding:10px}`

const SCRIPT = `
const api=acquireVsCodeApi(),S=D.stops,got=D.answers,$=q=>document.querySelector(q),all=q=>[...document.querySelectorAll(q)];let at=0,put=''
const show=i=>{at=Math.max(0,Math.min(S.length+1,i));all('[data-stop]').forEach(d=>d.hidden=+d.dataset.stop!==at);scrollTo(0,0);const s=S[at-1]
$('#done').textContent=S.reduce((a,s,j)=>a+(got[j+1]?s.n:0),0)+' of '+D.total+' edits gone through';all('.bar button').forEach((b,j)=>b.className=at===j+1?'now':got[j+1]?'v'+got[j+1]:'')
$('#back').hidden=at===0;$('#no').hidden=!s;$('#yes').hidden=at>S.length;$('#yes span').textContent=at===0?(S.every((s,j)=>got[j+1])?'See the end':Object.keys(got).length?'Go on':'Start'):s&&s.k==='judge'?'Yes, fine':'Seen, next'
if(at>S.length)finish();const h=$('[data-stop="'+at+'"] h1');if(h)h.focus({preventScroll:true})}
const finish=()=>{const ask=S.filter((s,j)=>got[j+1]===2),miss=S.filter((s,j)=>!got[j+1]);$('#sum').textContent=miss.length?miss.length+(miss.length===1?' stop is':' stops are')+' still open':'Nothing left: '+D.total+' of '+D.total+' edits gone through.'
$('#left').textContent=ask.length?(ask.length===1?'One question':ask.length+' questions')+' for the author. Change the words as you like:':'No questions for the author. The decision is yours.';$('#out').hidden=$('#copy').hidden=!ask.length;const text=ask.map((s,i)=>(i+1)+'. '+s.q+' (\`'+s.f+'\`)').join('\\n');if(put!==text)$('#out').value=put=text}
const mark=v=>{if(at>0&&at<=S.length){got[at]=v;api.postMessage({stop:at,answer:v})}show(at===0?S.findIndex((s,j)=>!got[j+1])+1||S.length+1:at+1)}
document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.open)api.postMessage({open:+b.dataset.open});else if(b.dataset.go)show(+b.dataset.go);else if(b.id==='yes')mark(1);else if(b.id==='no')mark(2);else if(b.id==='back')show(at-1);else if(b.id==='copy'){const t=$('#out');t.focus();t.select();document.execCommand('copy');b.textContent='Copied';setTimeout(()=>b.textContent='Copy',1500)}})
document.addEventListener('keydown',e=>{if(e.target.tagName==='TEXTAREA'||e.metaKey||e.ctrlKey||e.altKey)return;const own=/^(BUTTON|SUMMARY)$/.test(e.target.tagName)
if(e.key==='Enter'&&!own&&at<=S.length){e.preventDefault();mark(1)}else if(/^a$/i.test(e.key)&&at>0&&at<=S.length)mark(2);else if(e.key==='ArrowLeft')show(at-1);else if(e.key==='ArrowRight')show(at+1)})
show(0)`

module.exports = { render }
