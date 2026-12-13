// What a person sees, not area: where the edge of the drawing runs in another direction than Klee One's edge.
// For each point of Klee One's edge the nearest edge of the drawing along the normal is found; what is measured is the
// angle between the two edges there (degrees), and the same from the drawing's edge to Klee One's (a bump Klee One
// does not have). A place with no edge of the other within REACH units counts as 90° (something touches or is missing).
// Runs of points over MIN degrees are gathered into places, each with its length and mean angle, worst first.
// usage: node edges.mjs json brush out.png [chars]    env TOP (places listed and shown close), Z
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire, stripTypeScriptTypes } from 'node:module'
const repo = process.cwd()
const puppeteer = createRequire(repo + '/package.json')('puppeteer-core')
const [src, brushFile, out, chars] = process.argv.slice(2), Z = +(process.env.Z ?? 10), TOP = +(process.env.TOP ?? 16)
const G = JSON.parse(readFileSync(src, 'utf8')), ks = chars ? [...chars] : Object.keys(G)
const brush = stripTypeScriptTypes(readFileSync(brushFile, 'utf8')).replace(/export /g, '')
const font = readFileSync(repo + '/data/raw/fonts/KleeOne.ttf').toString('base64')
const h = `<!doctype html><meta charset=utf8><style>@font-face{font-family:K;src:url(data:font/ttf;base64,${font})}
body{margin:8px;background:#fff;font:15px sans-serif;width:max-content}h1{font:bold 17px sans-serif;margin:4px 0 8px}
#a,#b{display:grid;gap:4px}#a{grid-template-columns:repeat(4,auto)}#b{grid-template-columns:repeat(4,auto);margin-top:14px}
canvas{display:block;border:1px solid #999}figure{margin:0}figcaption{font:14px sans-serif;padding:2px 0 6px}</style><body>
<h1>DIRECTION OF THE EDGE: where the drawing's edge runs at another angle than Klee One's. Grey: Klee One's ink. Black line: the drawing's edge. Yellow: 8–15°, orange: 15–25°, red: over 25° or no edge</h1>
<div id=a></div><h1>THE WORST PLACES CLOSE UP. Blue line: Klee One's edge. Black line: the drawing's edge</h1><div id=b></div><script>${brush}
const G=${JSON.stringify(G)},Z=${Z},M=4,N=(109+2*M)*Z,BL=0.3*Z,REACH=0.7*Z,MIN=8;window.places=[]
const mk=(n,z,ox,oy)=>{const c=document.createElement('canvas');c.width=c.height=n;const x=c.getContext('2d',{willReadFrequently:true});x.setTransform(z,0,0,z,-ox*z,-oy*z);return [c,x]}
const ours=(x,k)=>{const g=G[k];g.d.forEach((d,i)=>x.fill(new Path2D(outline(d,g.t[i],g.w,g.e?.[i])),'nonzero'))}
const field=(draw)=>{const [c,x]=mk(N,Z,-M,-M);x.filter='blur('+BL+'px)';draw(x);const D=x.getImageData(0,0,N,N).data,a=new Float32Array(N*N);for(let i=0;i<N*N;i++)a[i]=D[i*4+3]/255
 const gx=new Float32Array(N*N),gy=new Float32Array(N*N);for(let y=1;y<N-1;y++)for(let x2=1;x2<N-1;x2++){const i=y*N+x2;gx[i]=(a[i+1]-a[i-1])/2;gy[i]=(a[i+N]-a[i-N])/2}return{a,gx,gy}}
const at=(f,x,y)=>{const xi=Math.max(1,Math.min(N-2,Math.round(x))),yi=Math.max(1,Math.min(N-2,Math.round(y)));return yi*N+xi}
// the angle between edge A at pixel i and the nearest edge of B along A's normal
function angle(A,B,i){const m=Math.hypot(A.gx[i],A.gy[i]);if(m<1e-4)return null;const nx=A.gx[i]/m,ny=A.gy[i]/m,x=i%N,y=i/N|0;let best=null
 let bu=1e9;for(let u=-REACH;u<REACH;u++){const j=at(B,x+nx*u,y+ny*u),j2=at(B,x+nx*(u+1),y+ny*(u+1));if((B.a[j]-0.5)*(B.a[j2]-0.5)<=0&&B.a[j]!==B.a[j2]&&Math.abs(u+0.5)<bu){bu=Math.abs(u+0.5);best=Math.abs(B.a[j]-0.5)<Math.abs(B.a[j2]-0.5)?j:j2}}
 if(best===null)return [90,REACH/Z];const mb=Math.hypot(B.gx[best],B.gy[best]);if(mb<1e-4)return [90,REACH/Z]
 const dot=(nx*B.gx[best]+ny*B.gy[best])/mb;return [Math.acos(Math.max(-1,Math.min(1,dot)))*180/Math.PI,Math.hypot(best%N-x,(best/N|0)-y)/Z]}
const edge=(f,i)=>{const v=f.a[i]>=0.5;return v&&(f.a[i-1]<0.5||f.a[i+1]<0.5||f.a[i-N]<0.5||f.a[i+N]<0.5)}
async function go(){await document.fonts.load('109px K')
const rl=document.createElementNS('http://www.w3.org/2000/svg','path')
for(const k of ${JSON.stringify(ks)}){const g=G[k],K=field(x=>{x.font='109px K';x.fillText(k,0,95.92)}),O=field(x=>ours(x,k))
 const S=[];g.d.forEach((d,si)=>{rl.setAttribute('d',d);const L=rl.getTotalLength();for(let q=0;q<=L;q+=0.5){const p=rl.getPointAtLength(q);S.push([p.x,p.y,si,q,L])}})
 const [c,x]=mk(N,Z,-M,-M);x.fillStyle='#d8d8d8';x.font='109px K';x.fillText(k,0,95.92);x.setTransform(1,0,0,1,0,0)
 const bad=new Float32Array(N*N)
 for(let i=N+1;i<N*N-N-1;i++){let v=0;if(edge(K,i)){const r=angle(K,O,i);if(r)v=r[0]}if(edge(O,i)){const r=angle(O,K,i);if(r)v=Math.max(v,r[0]);x.fillStyle='#000';x.fillRect(i%N,i/N|0,1,1)}bad[i]=v}
 for(let i=0;i<N*N;i++)if(bad[i]>=MIN){x.fillStyle=bad[i]>25?'#e00000':bad[i]>15?'#ff8a00':'#f2d000';x.beginPath();x.arc(i%N+.5,(i/N|0)+.5,bad[i]>25?3:2.4,0,7);x.fill()}
 // places: points over MIN degrees within 0.4 units of each other
 const R=Math.round(0.4*Z),seen=new Uint8Array(N*N)
 for(let i=0;i<N*N;i++)if(bad[i]>=MIN&&!seen[i]){const st=[i];seen[i]=1;let n=0,sx=0,sy=0,sum=0,mx=0;while(st.length){const j=st.pop();n++;sx+=j%N;sy+=j/N|0;sum+=bad[j];mx=Math.max(mx,bad[j]);const jx=j%N,jy=j/N|0;for(let dy=-R;dy<=R;dy++)for(let dx=-R;dx<=R;dx++){const q=(jy+dy)*N+jx+dx;if(q>0&&q<N*N&&bad[q]>=MIN&&!seen[q]){seen[q]=1;st.push(q)}}}
  const px=sx/n/Z-M,py=sy/n/Z-M;let b=0,bd=1e9;for(let j=0;j<S.length;j++){const dd=(S[j][0]-px)**2+(S[j][1]-py)**2;if(dd<bd){bd=dd;b=j}}
  const [, ,si,q,L]=S[b],where=q<Math.min(6,L/3)?'start':q>L-Math.min(6,L/3)?'end':'middle ('+Math.round(100*q/L)+'%)'
  if(n/Z>=0.6)places.push({k,x:px,y:py,len:n/Z,mean:sum/n,max:mx,score:sum/Z,name:k+' '+(si+1)+' '+g.t[si]+' '+where})}
 const f=document.createElement('figure');f.append(c);const cap=document.createElement('figcaption');cap.textContent=k;f.append(cap);document.getElementById('a').append(f)}
places.sort((p,q)=>q.score-p.score)
for(const p of places.slice(0,${TOP})){const V=14,z=30,[c,x]=mk(V*z,z,p.x-V/2,p.y-V/2);x.fillStyle='#ffe3e3';ours(x,p.k)
 // the drawing's edge: the union of its strokes, as the line where its ink ends
 const [c2,x2]=mk(V*z,z,p.x-V/2,p.y-V/2);ours(x2,p.k);const D=x2.getImageData(0,0,V*z,V*z).data,n=V*z;x.setTransform(1,0,0,1,0,0);x.fillStyle='#000'
 for(let y=1;y<n-1;y++)for(let xx=1;xx<n-1;xx++){const i=y*n+xx;if(D[i*4+3]>127&&(D[(i-1)*4+3]<=127||D[(i+1)*4+3]<=127||D[(i-n)*4+3]<=127||D[(i+n)*4+3]<=127))x.fillRect(xx-1,y-1,2.5,2.5)}
 x.setTransform(z,0,0,z,-(p.x-V/2)*z,-(p.y-V/2)*z);x.strokeStyle='#0050ff';x.lineWidth=0.09;x.font='109px K';x.strokeText(p.k,0,95.92)
 const f=document.createElement('figure');f.append(c);const cap=document.createElement('figcaption');cap.textContent=p.name+': mean '+p.mean.toFixed(0)+'°, over a length of '+p.len.toFixed(1);f.append(cap);document.getElementById('b').append(f)}
window.done=1}
go()
</script>`
writeFileSync(out.replace('.png', '.html'), h)
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true })
const p = await b.newPage(); p.on('pageerror', e => console.log('ERR', e.message))
await p.setViewport({ width: 1800, height: 1200, deviceScaleFactor: 1 })
await p.goto('file://' + out.replace('.png', '.html')); await p.waitForFunction('window.done', { timeout: 300000 })
const pl = await p.evaluate(() => window.places)
for (const r of pl.slice(0, +(process.env.LIST ?? 40))) console.log(r.name.padEnd(22), 'mean', r.mean.toFixed(0).padStart(2) + '°', 'max', r.max.toFixed(0).padStart(2) + '°', 'len', r.len.toFixed(1), ' (' + r.x.toFixed(0) + ',' + r.y.toFixed(0) + ')')
const tot = {}; for (const r of pl) tot[r.k] = (tot[r.k] ?? 0) + r.score
console.log('degrees × length a kanji:', Object.entries(tot).map(([k, v]) => k + ' ' + v.toFixed(0)).join('  '))
await p.screenshot({ path: out, fullPage: true }); await b.close()
