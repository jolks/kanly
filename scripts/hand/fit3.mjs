// Fit to Klee One, by number: (1) each end shape, one per kind of end, so that all ends of that kind together differ
// least from Klee One's ink; (2) each hand-written line, moved by at most a unit, its structure kept (upright stays
// upright, smooth joins and rounded corners stay as written), so that the kanji differs least. Alternated.
// usage: node fit.mjs in.json brush.ts out.json outbrush.ts chars
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire, stripTypeScriptTypes } from 'node:module'
const repo = process.cwd()
const puppeteer = createRequire(repo + '/package.json')('puppeteer-core')
const [src, brushFile, out, outBrush, chars] = process.argv.slice(2)
const ROUNDS = +(process.env.ROUNDS || 2), DO = process.env.DO || 'SL'
const G = JSON.parse(readFileSync(src, 'utf8'))
let ts = readFileSync(brushFile, 'utf8')
const brush = stripTypeScriptTypes(ts).replace(/export /g, '').replace('const LEVEL = ', 'let LEVEL = ').replace(/(\n\s*const E = k \+ 2 < cut\.length[^\n]*)/, '$1\n    ;(globalThis.USED ??= []).push([S, E])')
if (!brush.includes('globalThis.USED')) throw new Error('hook not placed')
const font = readFileSync(repo + '/data/raw/fonts/KleeOne.ttf').toString('base64')
const page = `<!doctype html><meta charset=utf8><style>@font-face{font-family:K;src:url(data:font/ttf;base64,${font})}</style><body><span style="font-family:K">大</span><script>${brush}
const G=${JSON.stringify(G)}, CH=${JSON.stringify([...chars])}
const mk=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c.getContext('2d',{willReadFrequently:true})}
const alpha=(c)=>{const d=c.getImageData(0,0,c.canvas.width,c.canvas.height).data,a=new Uint8Array(d.length/4);for(let i=0;i<a.length;i++)a[i]=d[i*4+3];return a}
const ol=(k,i)=>(made.clear(),outline)(G[k].d[i],G[k].t[i],G[k].w,G[k].e?.[i])
const paths={};const path=(k,i)=>(paths[k+i]??=new Path2D(ol(k,i)))
const drop=(k,i)=>{delete paths[k+i]}
// a view: a rectangle of the box at so many pixels a unit, with Klee One's ink in it
function view(k,x,y,w,h,px){const c=mk(Math.round(w*px),Math.round(h*px));c.setTransform(px,0,0,px,-x*px,-y*px);c.font='109px K';c.fillText(k,0,95.92);const klee=alpha(c);const W=c.canvas.width,H=c.canvas.height,c2=mk(W,H);c2.setTransform(px,0,0,px,-x*px,-y*px);c2.filter='blur('+0.3*px+'px)';c2.font='109px K';c2.fillText(k,0,95.92);const kf=alpha(c2),ke=edges(kf,W,H);return{c,klee,x,y,w,h,px,c2,kf,ke,W,H}}
const edges=(a,W,H)=>{const r=[];for(let y=2;y<H-2;y++)for(let x=2;x<W-2;x++){const i=y*W+x;if(a[i]>=128&&(a[i-1]<128||a[i+1]<128||a[i-W]<128||a[i+W]<128))r.push(i)}return r}
// the angle, squared, between edge A at pixel i and the nearest edge of B along A's normal; a quarter turn if B has none near
function turn(A,B,i,W,H,R){const gx=A[i+1]-A[i-1],gy=A[i+W]-A[i-W],m=Math.hypot(gx,gy);if(m<1)return 0;const nx=gx/m,ny=gy/m,x=i%W,y=i/W|0;let best=-1,bu=1e9
  for(let u=-R;u<R;u++){const xa=Math.round(x+nx*u),ya=Math.round(y+ny*u),xb=Math.round(x+nx*(u+1)),yb=Math.round(y+ny*(u+1));if(xa<1||ya<1||xb<1||yb<1||xa>W-2||xb>W-2||ya>H-2||yb>H-2)continue;const j=ya*W+xa,j2=yb*W+xb;if((B[j]-128)*(B[j2]-128)<=0&&B[j]!==B[j2]&&Math.abs(u+0.5)<bu){bu=Math.abs(u+0.5);best=Math.abs(B[j]-128)<Math.abs(B[j2]-128)?j:j2}}
  if(best<0)return 2.47;const hx=B[best+1]-B[best-1],hy=B[best+W]-B[best-W],mb=Math.hypot(hx,hy);if(mb<1)return 2.47;const a=Math.acos(Math.max(-1,Math.min(1,(nx*hx+ny*hy)/mb)));return a*a}
const LAMBDA=3
function look(v,k,mask){const c=v.c2;c.save();c.setTransform(1,0,0,1,0,0);c.filter='none';c.clearRect(0,0,v.W,v.H);c.restore();G[k].d.forEach((_,i)=>c.fill(path(k,i)));const o=alpha(c),R=Math.round(0.7*v.px);let t=0
  for(const i of v.ke)if(!mask||mask[i])t+=turn(v.kf,o,i,v.W,v.H,R)
  for(const i of edges(o,v.W,v.H))if(!mask||mask[i])t+=turn(o,v.kf,i,v.W,v.H,R)
  return LAMBDA*t/v.px}
function miss(v,k,mask){const c=v.c;c.save();c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,c.canvas.width,c.canvas.height);c.restore();G[k].d.forEach((_,i)=>c.fill(path(k,i)));const a=alpha(c);let s=0;if(mask){for(let i=0;i<a.length;i++)if(mask[i])s+=Math.abs(a[i]-v.klee[i])}else for(let i=0;i<a.length;i++)s+=Math.abs(a[i]-v.klee[i]);return s/255/v.px/v.px+look(v,k,mask)}
const whole={}
const total=()=>CH.map(k=>miss(whole[k],k))
const ink=k=>{let s=0;for(const a of whole[k].klee)s+=a;return s/255/36}
// ---- shapes
const rl=document.createElementNS('http://www.w3.org/2000/svg','path')
const JOINS={};function joins(){const r2=document.createElementNS('http://www.w3.org/2000/svg','path');for(const k of CH){JOINS[k]=[];G[k].d.forEach((d,j)=>{const m=G[k].e?.[j]??' ';r2.setAttribute('d',d);if('^+vV'.includes(m)){const p=r2.getPointAtLength(0);JOINS[k].push([p.x,p.y,j,'S'])}if('|+V'.includes(m)){const p=r2.getPointAtLength(r2.getTotalLength());JOINS[k].push([p.x,p.y,j])}})}}
function ends(){const by={};joins();for(const k of CH)G[k].d.forEach((d,i)=>{globalThis.USED=[];ol(k,i);if(!globalThis.USED.length){console.log('none',k,i);return};const USED=globalThis.USED;const S=USED[0][0],E=USED[USED.length-1][1];rl.setAttribute('d',d);const L=rl.getTotalLength()
  for(const [name,at] of [[S,0],[E,L]]){if(!name)continue;const p=rl.getPointAtLength(at);if(name!=='S-box'&&name!=='S-from'&&name!=='S-anew'&&JOINS[k].some(([x,y,j])=>j!==i&&Math.hypot(x-p.x,y-p.y)<1.3*G[k].w))continue;const V=14,px=10,v=view(k,p.x-V/2,p.y-V/2,V,V,px),n=V*px,mask=new Uint8Array(n*n);for(let y=0;y<n;y++)for(let x=0;x<n;x++)mask[y*n+x]=Math.hypot(x-n/2,y-n/2)<6*px?1:0;(by[name]??=[]).push({k,i,v,mask})}});return by}
const kink=name=>{const p=shape(name);let s=0,last=null;for(let i=1;i<p.length;i++){const dx=p[i][0]-p[i-1][0],dy=p[i][1]-p[i-1][1];if(Math.hypot(dx,dy)<1e-3)continue;const a=Math.atan2(dy,dx);if(last!==null){let d=Math.abs(a-last);if(d>Math.PI)d=2*Math.PI-d;s+=d*d}last=a}return s}
function shapeMiss(list,name){let s=0;for(const e of list){s+=miss(e.v,e.k,e.mask)}return s+(name?0.5*list.length*kink(name):0)}
function fitShape(name,list){const T=SHAPES[name],base=T.map(r=>r.slice()),vars=[]
  T.forEach((r,j)=>{if(j===0)return;r.forEach((_,q)=>{if(j===T.length-1&&q>=3)return;if(j===1&&q===1)return;vars.push([j,q])})})
  const redo=()=>{shapes.clear();for(const e of list)drop(e.k,e.i)}
  redo();let best=shapeMiss(list,name);const start=best
  for(const step of [0.16,0.08,0.04,0.02])for(let rep=0;rep<3;rep++){let moved=false
    for(const [j,q] of vars){const was=T[j][q];let pick=was
      for(const sgn of [1,-1]){const v=was+sgn*step;if(Math.abs(v-base[j][q])>0.7)continue;T[j][q]=v;redo();const m=shapeMiss(list,name);if(m<best-1e-3){best=m;pick=v}}
      T[j][q]=pick;if(pick!==was)moved=true}
    redo();if(!moved)break}
  return [name,list.length,start,best]}
// ---- lines
function parse(d){const segs=[],pts=[];for(const m of d.matchAll(/([MLCQ])([^MLCQ]*)/g)){const n=m[2].match(/-?[\\d.]+/g).map(Number),idx=[];for(let i=0;i<n.length;i+=2){idx.push(pts.length);pts.push([n[i],n[i+1]])}segs.push({c:m[1],idx})}return{segs,pts}}
const r2=x=>Math.round(x*100)/100
const build=(P)=>P.segs.map(s=>s.c+s.idx.map(i=>r2(P.pts[i][0])+','+r2(P.pts[i][1])).join(' ')).join(' ')
function fitLine(k,i){const g=G[k],P=parse(g.d[i]),n=P.pts.length,par=Array.from({length:2*n},(_,j)=>j),lock=new Uint8Array(2*n)
  const find=x=>par[x]===x?x:(par[x]=find(par[x])),tie=(a,b)=>{par[find(a)]=find(b)}
  for(let s=1;s<P.segs.length;s++){const S=P.segs[s],a=P.segs[s-1].idx.at(-1),b=S.idx.at(-1)
    if(S.c==='L'){if(Math.abs(P.pts[a][0]-P.pts[b][0])<0.05)tie(2*a,2*b);if(Math.abs(P.pts[a][1]-P.pts[b][1])<0.05)tie(2*a+1,2*b+1)}
    if(s+1<P.segs.length){const N=P.segs[s+1],p=P.pts[b],u=P.pts[b-1],v=P.pts[b+1],a1=Math.atan2(p[1]-u[1],p[0]-u[0]),a2=Math.atan2(v[1]-p[1],v[0]-p[0]);let da=Math.abs(a1-a2);if(da>Math.PI)da=2*Math.PI-da
      if(da<0.09){const inC=S.c!=='L',outC=N.c!=='L';if(inC&&outC){for(const ax of [0,1]){tie(2*(b-1)+ax,2*b+ax);tie(2*(b+1)+ax,2*b+ax)}}else{for(const ax of [0,1]){if(inC)tie(2*(b-1)+ax,2*b+ax);if(outC)tie(2*(b+1)+ax,2*b+ax)}}}}}
  const groups={};for(let j=0;j<2*n;j++)(groups[find(j)]??=[]).push(j)
  const vars=Object.values(groups).filter(gr=>!gr.some(j=>lock[j]))
  const base=P.pts.map(p=>p.slice()),delta=vars.map(()=>0),anch=new Set(P.segs.map(S=>S.idx.at(-1))),lim=vars.map(gr=>gr.some(j=>anch.has(j>>1))?1.001:2.501)
  let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;for(const [x,y] of base){x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y)}
  const m=g.w+2.5;x0=Math.max(-4,x0-m);y0=Math.max(-4,y0-m);x1=Math.min(113,x1+m);y1=Math.min(113,y1+m)
  const v=view(k,x0,y0,x1-x0,y1-y0,6)
  const ends=[[0,1],[n-1,n-2]].map(([e,o])=>{const l=Math.hypot(base[e][0]-base[o][0],base[e][1]-base[o][1])||1;return [e,(base[e][0]-base[o][0])/l,(base[e][1]-base[o][1])/l]}),along=[0,0]
  const set=()=>{P.pts.forEach((p,j)=>{p[0]=base[j][0];p[1]=base[j][1]});vars.forEach((gr,q)=>{for(const j of gr)P.pts[j>>1][j&1]=base[j>>1][j&1]+delta[q]});ends.forEach(([e,ux,uy],q)=>{P.pts[e][0]+=ux*along[q];P.pts[e][1]+=uy*along[q]});g.d[i]=build(P);drop(k,i)}
  set();let best=miss(v,k);const start=best
  for(const step of [0.4,0.2,0.1,0.05])for(let rep=0;rep<3;rep++){let moved=false
    for(let q=0;q<vars.length;q++){const was=delta[q];let pick=was
      for(const sgn of [1,-1]){const d=was+sgn*step;if(Math.abs(d)>lim[q])continue;delta[q]=d;set();let m;try{m=miss(v,k)}catch(e){m=1e9}if(m<best-2e-3){best=m;pick=d}}
      delta[q]=pick;if(pick!==was)moved=true}
    for(let q=0;q<2;q++){const was=along[q];let pick=was
      for(const sgn of [1,-1]){const d=was+sgn*step;if(Math.abs(d)>3)continue;along[q]=d;set();let m;try{m=miss(v,k)}catch(e){m=1e9}if(m<best-2e-3){best=m;pick=d}}
      along[q]=pick;if(pick!==was)moved=true}
    set();if(!moved)break}
  return [k+(i+1),start,best]}
function fitWidths(){const log=[],all=()=>{made.clear();for(const q in paths)delete paths[q]},sum=ks=>{let t=0;for(const k of ks)t+=miss(whole[k],k);return t}
  const down=(get,set,ks,lim)=>{const base=get();let best=(all(),sum(ks));for(const step of [0.04,0.02,0.01]){for(let rep=0;rep<2;rep++){const was=get();let pick=was;for(const sgn of [1,-1]){const v=was+sgn*step*(lim>1?lim:1);if(Math.abs(v-base)>0.25*(lim>1?lim:1))continue;set(v);all();const m=sum(ks);if(m<best-2e-3){best=m;pick=v}}set(pick);if(pick===was)break}}all()}
  const t0=sum(CH)
  for(const k of CH)down(()=>G[k].w,v=>{G[k].w=Math.round(v*100)/100},[k],G[k].w)
  down(()=>LEVEL,v=>{LEVEL=v},CH,1);down(()=>UPRIGHT,v=>{UPRIGHT=v},CH,1)
  for(const T of [TAIL,FILL,HEAD,DOT])for(const row of T)down(()=>row[1],v=>{row[1]=v},CH,1)
  K.forEach((_,q)=>{if(q===3)down(()=>K[q]*10,v=>{K[q]=v/10},CH,1);else down(()=>K[q],v=>{K[q]=v},CH,1)});C.forEach((_,q)=>down(()=>C[q],v=>{C[q]=v},CH,1))
  all();return 'widths '+t0.toFixed(1)+' -> '+sum(CH).toFixed(1)+'  w '+CH.map(k=>k+G[k].w).join(' ')+' LEVEL '+LEVEL.toFixed(3)+' UPRIGHT '+UPRIGHT.toFixed(3)}
window.run=(rounds,what)=>{const log=[];joins();for(const k of CH){const g=G[k];let e=[...(g.e??' '.repeat(g.d.length))];g.d.forEach((d,i)=>{if(!' |'.includes(e[i]))return;rl.setAttribute('d',d);const p=rl.getPointAtLength(0);if(JOINS[k].some(([x,y,j,w])=>w==='S'&&j!==i&&Math.hypot(x-p.x,y-p.y)<g.w))e[i]=e[i]===' '?'h':'H'});g.e=e.join('')}
for(const k of CH)whole[k]=view(k,-4,-4,117,117,6);const t0=total();log.push('before '+CH.map((k,j)=>k+' '+(100*t0[j]/ink(k)).toFixed(1)+'%').join('  '))
  for(let r=0;r<rounds;r++){
    if(what.includes('W'))log.push(fitWidths())
    if(what.includes('S')){const by=ends();const done=new Set();for(const name of Object.keys(by)){if(done.has(SHAPES[name]))continue;done.add(SHAPES[name]);const same=Object.keys(by).filter(n=>SHAPES[n]===SHAPES[name]).flatMap(n=>by[n]);const [nm,cnt,a,b]=fitShape(name,same);log.push('shape '+nm+' x'+cnt+' '+a.toFixed(2)+' -> '+b.toFixed(2))}}
    if(what.includes('L'))for(let pass=0;pass<2;pass++)for(const k of CH){let s='';G[k].d.forEach((_,i)=>{const [nm,a,b]=fitLine(k,i);if(a-b>0.05)s+=' '+nm+' '+a.toFixed(1)+'>'+b.toFixed(1)});if(s)log.push('lines'+s)}
    const t=total();log.push('round '+(r+1)+' '+CH.map((k,j)=>k+' '+(100*t[j]/ink(k)).toFixed(1)+'%').join('  '))}
  return {log,G,SHAPES,LEVEL,UPRIGHT,TAIL,FILL,HEAD,DOT,K,C}}
</script>`
const f = out.replace('.json', '.fit.html'); writeFileSync(f, page)
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, protocolTimeout: 0 })
const p = await b.newPage(); p.on('pageerror', e => console.log('ERR', e.message)); p.on('console', m => console.log('LOG', m.text()))
await p.goto('file://' + f); await p.evaluate(() => document.fonts.ready)
const r = await p.evaluate((n, w) => window.run(n, w), ROUNDS, DO); await b.close()
console.log(r.log.join('\n'))
writeFileSync(out.replace('.json', '.raw.json'), JSON.stringify(r))
writeFileSync(out, JSON.stringify(r.G))
const seen = new Set()
for (const [name, T] of Object.entries(r.SHAPES)) {
  const val = '[' + T.map(row => '[' + row.map(x => +x.toFixed(2)).join(', ') + ']').join(', ') + ']'
  const re = new RegExp("^(  '" + name + "': )\\[\\[.*\\]\\],$", 'm')
  if (re.test(ts)) ts = ts.replace(re, '$1' + val + ',')
  else console.log('not a literal:', name)
}
for (const name of ['TAIL', 'FILL', 'HEAD', 'DOT']) {
  const re = new RegExp('^const ' + name + ' = \\[\\[.*\\]\\]$', 'm')
  if (!re.test(ts)) throw new Error('no table ' + name)
  ts = ts.replace(re, 'const ' + name + ' = [' + r[name].map(([a, b]) => '[' + a + ', ' + +b.toFixed(2) + ']').join(', ') + ']')
}
if (!/^const K = \[.*\]$/m.test(ts)) throw new Error('no K')
if (!/^const C = \[.*\]$/m.test(ts)) throw new Error('no C')
ts = ts.replace(/^const C = \[.*\]$/m, 'const C = [' + r.C.map(x => +x.toFixed(3)).join(', ') + ']')
ts = ts.replace(/^const K = \[.*\]$/m, 'const K = [' + r.K.map(x => +x.toFixed(3)).join(', ') + ']')
if (!/const LEVEL = [\d.]+, UPRIGHT = [\d.]+/.test(ts)) throw new Error('no LEVEL')
ts = ts.replace(/const LEVEL = [\d.]+, UPRIGHT = [\d.]+/, 'const LEVEL = ' + +r.LEVEL.toFixed(3) + ', UPRIGHT = ' + +r.UPRIGHT.toFixed(3))
writeFileSync(outBrush, ts)
