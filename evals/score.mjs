// Scores one answer from understand-pr against what we already know about that change.
// node evals/score.mjs <case> <answer file>. It reads files only and calls no model.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const cases = JSON.parse(readFileSync(new URL('cases.json', import.meta.url), 'utf8'))

const heading = name => new RegExp('^[\\s#*]*' + name, 'im')
function part(text, from, to) {
  const start = text.search(heading(from))
  if (start < 0) return ''
  const rest = text.slice(start), end = rest.slice(1).search(heading(to))
  return end < 0 ? rest : rest.slice(0, end + 1)
}
// A point counts when one paragraph or list item has all its words. Words spread over the answer prove nothing.
const says = (text, words) => text.split(/\n\s*\n|\n(?=\s*(?:\d+\.|[-*]) )/).some(block => words.every(w => new RegExp(w, 'i').test(block)))

export function score(one, answer) {
  const first = part(answer, 'Before you approve', 'The flow')
  const code = [...answer.matchAll(/^```[^\n]*\n([\s\S]*?)^```/gm)].flatMap(m => m[1].split('\n'))
  return {
    points: one.points.map(p => ({ id: p.id, first: says(first, p.words), found: says(answer, p.words) })),
    wrong: (one.wrong || []).filter(p => says(answer, p.words)).map(p => p.id),
    format: Object.entries({
      'starts with one line': /^[\s#*]*In one line/i.test(answer),
      'decision before the flow': first !== '' && answer.search(heading('In one line')) < answer.search(heading('Before you approve')),
      'names the commit': new RegExp('^\\W*Commit:\\W*' + one.head, 'm').test(answer),
      'three questions': ['A', 'B', 'C'].every(l => new RegExp('^[\\s*-]*' + l + '[.)*]', 'm').test(answer)),
      'fits a terminal': code.every(l => l.length <= 80),
    }).filter(([, ok]) => !ok).map(([name]) => name),
    words: [first, answer].map(t => t.split(/\s+/).filter(Boolean).length),
  }
}

export function line(name, s) {
  const mark = p => (p.first ? '+' : p.found ? '~' : '-') + p.id
  return `${name.padEnd(16)} ${s.points.filter(p => p.first).length}/${s.points.length}  ${s.points.map(mark).join('  ')}` +
    `${s.wrong.length ? '  WRONG: ' + s.wrong.join(', ') : ''}  (${s.words.join('/')} words)${s.format.length ? '  format: ' + s.format.join(', ') : ''}`
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [name, file] = process.argv.slice(2)
  if (!cases[name] || !file) { console.error('Usage: node evals/score.mjs <case> <answer file>\nCases: ' + Object.keys(cases).join(', ')); process.exit(2) }
  console.log(line(name, score(cases[name], readFileSync(file, 'utf8'))))
}
