const {test} = require('node:test'), assert = require('node:assert/strict')
const {render, partsOf} = require('./reader')

const F = '```'
const ANSWER = `## In one line
Saves once.

## Before you approve

This PR is already merged, as f7d3c95.

1. 🔴 **Fix: A video can be replaced.** The address still works (src/b.js:4).
2. 🟡 **Ask: Is this meant?** See [a.js:3 at base](src/a.js#L3).
3. **No label.** Nothing cited.

- \`Promises:\` "once": **kept** (b.js:9).
- \`Tests:\` none.

## The flow
${F}
1   route  src/a.js:1
2 ● save   b.js:12
3. + check  b.js:14
+4  log    b.js:15
●5  done   b.js:16
6   a + b
${F}

## Each changed function

Two changed.

**\`save(token)\`** (\`src/b.js:12\`): saves.

| Argument | What it holds | Trusted |
| --- | --- | --- |
| \`token\` | a \\| b | No |

- **Returns** nothing.
  - nested

**\`check\`** (src/b.js:14)
- \`x\`: a number.

The others:
- \`run\` (src/a.js:9): passes it on.

## Why it was done this way
A guess.

Commit: aaaaaaa

- **A.** Is **it** safe?
- **B.** Why?
- **C.** When?`

test('an answer becomes parts, cards and foldable functions', () => {
  assert.deepEqual(partsOf(ANSWER).map(p => p.name), ['In one line', 'Before you approve', 'The flow', 'Each changed function', 'Why it was done this way', 'end'])
  const {html, cites, copies} = render(ANSWER, {commit:'a'.repeat(40), nonce:'n1'})
  assert.equal(html.match(/<article/g).length, 3)
  assert.match(html, /<article class="fix" data-point="0"><span class="label">🔴 Fix<\/span><h3><b>A video can be replaced\.<\/b><\/h3><p>The address/)
  assert.match(html, /<article class="" data-point="2"><h3><b>No label/)
  assert.match(html, />Merged</); assert.match(html, /3 points/)
  assert.deepEqual([...html.matchAll(/<summary>(.*?)<\/summary>/g)].map(m => m[1].replace(/<[^>]+>/g, '')), ['As text', 'save(token) (src/b.js:12): saves.', 'check (src/b.js:14)'])
  assert.match(html, /<td><code>token<\/code><\/td><td>a \| b<\/td><td>No<\/td>/)
  assert.match(html, /nothing\.<ul><li>nested<\/li><\/ul><\/li><\/ul>/)
  assert.match(html, /<span class="changed">2 ● save   <button/); assert.match(html, /<span class="new">3\. \+ check/); assert.match(html, /<span class="new">\+4  log/); assert.match(html, /<span class="changed">●5  done/); assert.match(html, /\n6   a \+ b</)
  assert.deepEqual([...html.matchAll(/<div class="step (\w*)"><span class="n">(\d+)<\/span><div><b>(.*?)<\/b>/g)].map(m => m.slice(1).join(' ')), [' 1 route', 'changed 2 save', 'new 3 check', 'new 4 log', 'changed 5 done', ' 6 a + b'])
  assert.deepEqual([...html.matchAll(/<div class="file">(.*?)<\/div>/g)].map(m => m[1]), ['src/a.js', 'src/b.js'])
  assert.deepEqual(cites.slice(0, 3), [{path:'src/b.js', line:4, old:false}, {path:'src/a.js', line:3, old:true}, {path:'src/b.js', line:9, old:false}])
  assert.equal(copies[0], 'A video can be replaced. The address still works (src/b.js:4).')
  assert.deepEqual(copies.slice(-3), ['Is it safe?', 'Why?', 'When?'])
})
test('text from the answer can never become markup, a script or a path outside', () => {
  const bad = '<img src=x onerror=alert(1)>"\'&'
  const {html, cites} = render(`## In one line\n${bad}\n## Before you approve\n1. **${bad}** \`${bad}\` [${bad}](javascript:alert(1)) [x](../../etc/passwd.txt#L1) ../../up.js:3 (a/../../b.js:4)\n## The flow\n${F}\n1 ${bad} a.js:1\n${F}\n</script><script>x</script>`, {nonce:'n1', commit:'"><b>'})
  const page = html.replace(/<style[\s\S]*?<\/style>/, '').replace(/<script nonce="n1">[\s\S]*<\/script>/, '')
  assert.doesNotMatch(page, /<img|<script|<a |href/)
  assert.deepEqual(cites.map(c => c.path), ['a.js'])
  assert.match(html, /default-src 'none'; style-src 'nonce-n1'; script-src 'nonce-n1'/)
})
test('the drawn flow shows early stops, and falls back to text', () => {
  const flow = body => render(`## The flow\n${F}\n${body}\n${F}`).html
  const html = flow('1  a  x/a.go:3, :9  reads\n   └ no key → 401\n2 + b\n     y/b.go:4')
  assert.match(html, /<div class="stop">no key → 401<\/div>/); assert.match(html, /<div><button[^>]*Open x\/a\.go:9"[^>]*>:9<\/button>/)
  assert.match(html, /<div class="file">y\/b\.go<\/div>/)
  assert.doesNotMatch(flow('one line only').split('<body>')[1], /class="map"/)
  assert.doesNotMatch(flow('1 <img src=x> a.js:1\n2 <script>').split('<body>')[1].split('<script nonce')[0], /<img|<script/)
})
test('a line in the main branch is told apart, and only a merged change is called merged', () => {
  const at = text => render('## In one line\nx\n## Before you approve\n' + text)
  assert.deepEqual(at('1. **A.** Gone (a/b.md:36 on main), same on main (a/c.go:2), old (a/d.go:3).').cites.map(c => c.now), [true, true, undefined])
  assert.match(at('This was merged in f7d3c95.').html, />Merged</)
  assert.doesNotMatch(at('It is not merged into any branch.').html, />Merged</)
})
test('an answer without the usual parts is still shown', () => {
  const {html, cites} = render('It changes src/a.js:3.\n\n* one\n* two')
  assert.match(html, /<ul><li>one<\/li><li>two<\/li><\/ul>/); assert.equal(cites.length, 1)
})
