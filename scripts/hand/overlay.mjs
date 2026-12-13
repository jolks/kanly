// the drawing (filled, red) with Klee One's outline laid over it (blue line), one kanji large per cell
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire, stripTypeScriptTypes } from 'node:module'
const repo = process.cwd()
const puppeteer = createRequire(repo + '/package.json')('puppeteer-core')
const [src, brushFile, out, chars, cols = '2'] = process.argv.slice(2), S = +(process.env.S ?? 900), VB = process.env.VB ?? '0 0 109 109'
const G = JSON.parse(readFileSync(src, 'utf8')), ks = [...chars]
const brush = stripTypeScriptTypes(readFileSync(brushFile, 'utf8')).replace(/export /g, '')
const font = readFileSync(repo + '/data/raw/fonts/KleeOne.ttf').toString('base64')
const h = `<!doctype html><meta charset=utf8><style>@font-face{font-family:K;src:url(data:font/ttf;base64,${font})}
body{margin:8px;background:#fff;font:20px sans-serif}h1{font:bold 22px sans-serif;margin:0 0 8px}div.g{display:grid;grid-template-columns:repeat(${cols},auto);gap:6px;width:max-content}
svg{width:${S}px;height:${S}px;display:block;border:1px solid #999}text.k{font:109px K;fill:none;stroke:#0044ff;stroke-width:.22}.f{fill:#ff8a8a;stroke:none}</style><body>
<h1>RED FILL: our drawing &nbsp;·&nbsp; BLUE LINE: Klee One's outline, laid on top</h1><div class=g id=g></div><script>${brush}
const G=${JSON.stringify(G)}
for(const k of ${JSON.stringify(ks)}){const g=G[k]
document.getElementById('g').insertAdjacentHTML('beforeend','<svg viewBox="${VB}">'+g.d.map((d,i)=>'<path class="f" d="'+outline(d,g.t[i],g.w,g.e?.[i])+'"/>').join('')+'<text class="k" x="0" y="95.92">'+k+'</text></svg>')}
</script>`
writeFileSync(out.replace('.png', '.html'), h)
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true })
const p = await b.newPage(); p.on('pageerror', e => console.log('ERR', e.message))
await p.setViewport({ width: +cols * (S + 8) + 20, height: Math.ceil(ks.length / +cols) * (S + 8) + 60, deviceScaleFactor: 1 })
await p.goto('file://' + out.replace('.png', '.html')); await p.evaluate(() => document.fonts.ready)
await p.screenshot({ path: out }); await b.close()
