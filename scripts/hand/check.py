# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy==2.3.4", "fonttools==4.69.1", "scipy==1.16.3", "shapely==2.1.2", "pillow==12.0.0"]
# ///
# your.txt -> your.json, and a check of every stroke against Klee One's ink and against the rules of the brief.
# Prints, per stroke, either "ok" or one FIX line per rule broken, saying what to change and by how much.
# usage (from the root of the repository): uv run -q check.py your.txt your.json [kanji]
import sys, json, re
sys.path.insert(0, 'scripts')
import numpy as np, klee_lines as K
src, out = sys.argv[1], sys.argv[2]
only = sys.argv[3] if len(sys.argv) > 3 else None
f = K.Font('data/raw/fonts/KleeOne.ttf')
SEGS = {'㇐': (1, 1), '㇑': (1, 1), '㇔': (1, 1), '㇀': (1, 1), '㇒': (1, 2), '㇓': (1, 1), '㇏': (1, 1), '㇕': (2, 2), '㇇': (2, 2), '㇚': (1, 2),
        '㇖': (2, 2), '㇁': (2, 2), '㇃': (2, 2), '㇄': (2, 2), '㇗': (2, 2), '㇆': (2, 3), '㇈': (3, 4), '㇟': (3, 5), '㇛': (2, 3), '㇜': (2, 3), '㇙': (2, 2), '㇋': (4, 8)}
HOOKED = '㇚㇆㇟㇁㇂㇃㇈㇉㇖㇙㇞㇡'
num = lambda s: [float(x) for x in re.findall(r'-?\d+\.?\d*', s)]
blocks = [b for b in re.split(r'\n\s*\n', '\n'.join(l for l in open(src).read().split('\n') if not l.startswith('#'))) if b.strip()]
res = {}; raw = {}
for b in blocks:
    lines = b.strip().split('\n'); ch, w = lines[0].split(); ds, ts, es = [], '', []
    for l in lines[1:]:
        kind, path = l.split(' ', 1); es.append(kind[1] if len(kind) > 1 else ' '); kind = kind[0]; cur = None; d = ''
        for op, args in re.findall(r'([MLQC])([^MLQC]*)', path):
            v = np.array(num(args)).reshape(-1, 2)
            if op == 'Q':
                q, e = v; c1, c2 = cur + 2 / 3 * (q - cur), e + 2 / 3 * (q - e); v = np.array([c1, c2, e]); op = 'C'
            d += (' ' if d else '') + op + ' '.join(f'{round(float(x), 2):g},{round(float(y), 2):g}' for x, y in v); cur = v[-1]
        ds.append(d); ts += kind
    res[ch] = {'d': ds, 't': ts, 'w': float(w), 'e': ''.join(es)}
json.dump(res, open(out, 'w'), ensure_ascii=False)
def ahead(D, P, u):
    st = np.arange(0, 12, 0.25); on = K.at(D, P + st[:, None] * u) > 0.05
    return float(st[np.argmin(on)]) if not on.all() else 12.0
bad = 0
for ch, g in res.items():
    if only and ch not in only: continue
    mask, D = K.raster(f.glyph(ch)); w = g['w']; print(f'{ch}  (width {w})')
    for n, (d, t, e) in enumerate(zip(g['d'], g['t'], g['e'])):
        fix = []
        runs = [r for r in re.split(r'(?=M)', d) if r.strip()]
        segs = len(re.findall(r'[LC]', d)); lo, hi = SEGS.get(t, (1, 9))
        if len(runs) > 1 and t not in '㇜㇙': fix.append('a second M is only for ㇜ and ㇙ (the head behind the corner)')
        if len(runs) == 1 and not lo <= segs <= hi: fix.append(f'{segs} segments; a {t} has {lo}' + (f' to {hi}' if hi > lo else '') + ': one segment a movement of the pen')
        # the side of the ink's middle, at nine places of each run
        row = []
        for r in runs:
            s = K.sample_path(r, 0.5); m = len(s); offs = np.arange(-4, 4.01, 0.25)
            for i in np.linspace(3, m - 4, 17).astype(int):
                tg = s[min(m - 1, i + 3)] - s[max(0, i - 3)]; tg /= max(1e-9, np.hypot(*tg)); nr = np.array([-tg[1], tg[0]])
                v = K.at(D, s[i] + offs[:, None] * nr)
                if v.max() < 0.8: row.append((i / m, None)); continue
                if v[0] > 0.05 or v[-1] > 0.05: continue   # another stroke crosses or runs beside: no reading
                best = offs[np.abs(v - v.max()) < 0.12]; row.append((i / m, float(best[np.argmin(np.abs(best))])))
        for where, o in row:
            if o is None: fix.append(f'no ink under the line at {where:.0%} of it')
            elif abs(o) > 0.8 and 0.1 < where < 0.92: fix.append(f'at {where:.0%} of it the ink\'s middle is {abs(o):.1f} to the {"right" if o > 0 else "left"} of the way the line goes: move the line there')
        # the two ends
        s = K.sample_path(runs[0], 0.5); u = s[0] - s[4]; u /= max(1e-9, np.hypot(*u)); a0 = ahead(D, s[0], u)
        s2 = K.sample_path(runs[-1], 0.5); u2 = s2[-1] - s2[-5]; u2 /= max(1e-9, np.hypot(*u2)); a1 = ahead(D, s2[-1], u2)
        sj = e in '^+'; ej = e in '|+HV'
        if not sj:
            if a0 > 0.9 and a0 < 12: fix.append(f'start: {a0:.1f} of ink lies behind it. A free start is at the ink\'s edge: move it back {a0:.1f}; or, if it starts inside another stroke, mark it ^')
            if a0 == 0 and K.at(D, (s[0] - 0.6 * u)[None])[0] < 0.05: fix.append('start: it lies outside the ink: move it forward to the ink\'s edge')
        elif a0 < 1.2: fix.append(f'start is marked as inside another stroke, but only {a0:.1f} of ink lies behind it: put it on that stroke\'s middle line, or drop the mark')
        if not ej and t == '㇏':
            if a1 < 0.2: fix.append('end: a ㇏ ends 0.5 SHORT of the ink\'s tip (0.2 to 1.0): move it back ' + f'{0.5 - a1:.1f}')
            if a1 > 1.0 and a1 < 12: fix.append(f'end: {a1:.1f} of ink lies ahead of it; a ㇏ ends 0.5 short of the tip: move it on {a1 - 0.5:.1f}')
        elif not ej:
            if a1 > 0.9 and a1 < 12: fix.append(f'end: {a1:.1f} of ink lies ahead of it. A free end is at the ink\'s tip: move it on {a1:.1f}; or, if it ends inside another stroke, mark it')
            if a1 == 0 and K.at(D, (s2[-1] - 0.6 * u2)[None])[0] < 0.05: fix.append('end: it lies outside the ink: move it back to the ink\'s tip')
        elif a1 < 1.2: fix.append(f'end is marked as inside another stroke, but only {a1:.1f} of ink lies ahead of it: put it on that stroke\'s middle line, or make it a free end')
        # the sharp corners
        for r in runs:
            pts = []; prev = None
            for op, a in re.findall(r'([MLC])([^MLC]*)', r):
                v = np.array(num(a)).reshape(-1, 2)
                if op == 'M': prev = v[0]; pts.append((prev, None, None)); continue
                for i in range(0, len(v), 3 if op == 'C' else 1):
                    first = v[i]; end = v[i + 2] if op == 'C' else v[i]; back = v[i + 1] if op == 'C' else prev
                    pts.append((end, first - prev, end - back)); prev = end
            for i in range(1, len(pts) - 1):
                P, _, inn = pts[i]; o = pts[i + 1][1]; a = inn / max(1e-9, np.hypot(*inn)); b = o / max(1e-9, np.hypot(*o))
                if a @ b > 0.64: continue
                if len(runs) > 1: continue
                x = ahead(D, P, a) / w; hook = i == len(pts) - 2 and t in HOOKED
                lo2, hi2 = (0.27, 0.8) if hook else (0.4, 0.75)
                if not lo2 <= x <= hi2: fix.append(f'corner {P[0]:g},{P[1]:g}: {x * w:.1f} of ink lies beyond it the way the leg arrives; it should be {lo2 * w:.1f} to {hi2 * w:.1f} (about {(0.46 if hook else 0.55) * w:.1f}): move the corner {"on" if x > hi2 else "back"} {abs(x - (0.46 if hook else 0.55)) * w:.1f} along that leg')
        bad += len(fix)
        print(f'  {n + 1} {t}{e.strip()} ' + ('ok' if not fix else ''))
        for q in fix: print('      FIX: ' + q)
print(f'{bad} to fix')
