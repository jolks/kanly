// what KanjiVG says of each kanji given: the width Klee One has there, and stroke by stroke its kind and where the script laid it
import { readFileSync } from 'node:fs'
const S = JSON.parse(readFileSync(process.cwd() + '/src/data/strokes.json', 'utf8'))
for (const k of process.argv[2]) { const g = S[k]; if (!g) { console.log(k, 'NOT IN THE DATA'); continue }
  console.log(k + ' ' + g.w); g.d.forEach((d, i) => console.log(g.t[i] + ' ' + d)); console.log() }
