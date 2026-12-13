// pairs: Klee One (left, black) and the drawing (right), kanji after kanji.  usage: node pairs.mjs json brush out.png "title" [perRow]
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire, stripTypeScriptTypes } from 'node:module'
const repo = process.cwd()
const puppeteer = createRequire(repo + '/package.json')('puppeteer-core')
const [src, brushFile, out, title, per = '5'] = process.argv.slice(2), S = +(process.env.S ?? 150)
const G = JSON.parse(readFileSync(src, 'utf8'))
const brush = stripTypeScriptTypes(readFileSync(brushFile, 'utf8')).replace(/export /g, '')
const font = readFileSync(repo + '/data/raw/fonts/KleeOne.ttf').toString('base64')
const h = `<!doctype html><meta charset=utf8><style>@font-face{font-family:K;src:url(data:font/ttf;base64,${font})}
body{margin:12px;background:#fff;font:bold 20px sans-serif;width:max-content}#g{display:grid;grid-template-columns:repeat(${per},auto);gap:10px 22px;margin-top:10px}
.p{display:flex;border:1px solid #999}.p div{text-align:center;font:12px sans-serif;color:#333}svg{width:${S}px;height:${S}px;display:block}text{font:109px K}</style><body>
<div>${title}</div><div id=g></div><script>${brush}
const G=${JSON.stringify(G)}
const sv=x=>'<svg viewBox="-4 -4 117 117">'+x+'</svg>'
for(const k in G){const g=G[k];document.getElementById('g').insertAdjacentHTML('beforeend','<div class=p><div>'+sv('<text x="0" y="95.92">'+k+'</text>')+'wzór</div><div>'+sv(g.d.map((p,i)=>'<path d="'+outline(p,g.t[i],g.w,g.e?g.e[i]:' ')+'"/>').join(''))+'rysunek</div></div>')}
</script>`
const f = out.replace('.png', '.html'); writeFileSync(f, h)
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true })
const p = await b.newPage(); p.on('pageerror', e => console.log('ERR', e.message))
await p.setViewport({ width: 800, height: 600, deviceScaleFactor: 2 }); await p.goto('file://' + f); await p.evaluate(() => document.fonts.ready)
await (await p.$('body')).screenshot({ path: out }); await b.close()
