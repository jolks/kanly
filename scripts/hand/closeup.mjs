// one place close up: the drawing (pink, its middle lines black, numbered) under Klee One's edge (blue)
// usage: node closeup.mjs json brush out.png char x y size [json2 brush2 ...]  (several states side by side)
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire, stripTypeScriptTypes } from 'node:module'
const repo = process.cwd()
const puppeteer = createRequire(repo + '/package.json')('puppeteer-core')
const [out, k, X, Y, V, ...rest] = process.argv.slice(2), z = +(process.env.Z ?? 36)
const font = readFileSync(repo + '/data/raw/fonts/KleeOne.ttf').toString('base64')
const st = []; for (let i = 0; i < rest.length; i += 3) st.push({ name: rest[i], g: JSON.parse(readFileSync(rest[i + 1], 'utf8'))[k], b: stripTypeScriptTypes(readFileSync(rest[i + 2], 'utf8')).replace(/export /g, '') })
const h = `<!doctype html><meta charset=utf8><style>@font-face{font-family:K;src:url(data:font/ttf;base64,${font})}body{margin:8px;background:#fff;font:bold 16px sans-serif;display:flex;gap:8px;width:max-content}canvas{display:block;border:1px solid #999}figcaption{padding:4px 0}figure{margin:0}</style><body><script>
const ST=${JSON.stringify(st.map(s => ({ name: s.name, g: s.g })))},O=[${st.map(s => `(()=>{${s.b};return outline})()`).join(',')}],z=${z},V=${V},X=${X},Y=${Y}
async function go(){await document.fonts.load('109px K')
ST.unshift({name:'WZÓR (Klee One)'});O.unshift(null)
ST.forEach((s,n)=>{const c=document.createElement('canvas');c.width=c.height=V*z;const x=c.getContext('2d');x.setTransform(z,0,0,z,-(X-V/2)*z,-(Y-V/2)*z)
 if(s.g){x.fillStyle='#f4a0a0';s.g.d.forEach((d,i)=>x.fill(new Path2D(O[n](d,s.g.t[i],s.g.w,s.g.e?.[i]))));x.strokeStyle='#000';x.lineWidth=0.06;s.g.d.forEach((d,i)=>{x.stroke(new Path2D(d));const m=d.match(/-?[\\d.]+/g).map(Number);x.fillStyle='#000';x.font='bold 1px sans-serif';x.fillText(i+1,m[0]+0.2,m[1]-0.2)})
  x.strokeStyle='#0040ff';x.lineWidth=0.08;x.font='109px K';x.strokeText('${k}',0,95.92)}
 else{x.fillStyle='#222';x.font='109px K';x.fillText('${k}',0,95.92)}
 const f=document.createElement('figure');f.append(c);const cap=document.createElement('figcaption');cap.textContent=s.name;f.append(cap);document.body.append(f)})
window.done=1}
go()</script>`
writeFileSync(out.replace('.png', '.html'), h)
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true })
const p = await b.newPage(); p.on('pageerror', e => console.log('ERR', e.message))
await p.setViewport({ width: (st.length + 1) * (V * z + 10) + 16, height: V * z + 50, deviceScaleFactor: 1 })
await p.goto('file://' + out.replace('.png', '.html')); await p.waitForFunction('window.done')
await p.screenshot({ path: out }); await b.close()
