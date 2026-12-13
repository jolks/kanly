# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy==2.3.4", "fonttools==4.69.1", "scipy==1.16.3", "shapely==2.1.2", "pillow==12.0.0"]
# ///
"""Where the strokes of a kanji lie in a typeface: KanjiVG's lines moved onto the glyph, then made clean.

The app draws a kanji stroke by stroke, each stroke a line given a width (src/brush.ts). KanjiVG has the lines and
their order, and its lines are a pen's copy of the character: level strokes rise unevenly, straight ones bend, and
where strokes meet is not where a typeface has them meet (in 人 the right stroke leaves the left one half way down, in
Klee One a quarter). Klee One, a schoolbook face (SIL OFL), has the places and no strokes: a glyph is one outline.
Nothing of the glyph is drawn: it only says where each line goes.

How a drawing is laid on a glyph (fit): the box of the lines is put on the box of the ink; the whole drawing is bent
smoothly, a grid of shifts, to bring the lines onto ink; each stroke gets a small shift and stretch of its own; each
point slides across its stroke to the middle of the ink; an end off the ink is cut back (trim), and an end with ink
ahead that no stroke holds goes on along it (grow). What that leaves wrong is put right, one kind of fault at a time:
a line the ink tangled goes back to how it was drawn, each of its runs moved to its own ink (tame); two lines on the
same ink are parted (apart); a hook folded back is unfolded (unfold); a line is moved sideways to the middle of its
ink (settle); a short stroke the glyph writes another way (the last of 竹 on top, a dot in Klee One) is laid along
the ink no line has (orphans); the level leg of 辶's zigzag, a first leg and a hook are aimed along their ink (reaim);
a stroke the glyph draws further is drawn as far (reach). Then each line is made clean (clean): it is cut at its
corners, and each run between two corners becomes a straight line if it is nearly one, else one curve, or a few
joined with no corner where one curve does not follow it (乙).

Used by build_data.py; alone, it writes the lines of the characters given as JSON: uv run scripts/klee_lines.py 人大本 out.json
"""
import json, math, re, sys
from multiprocessing import Pool
from pathlib import Path
import numpy as np
from fontTools.ttLib import TTFont
from fontTools.pens.basePen import BasePen
from PIL import Image, ImageDraw
from scipy import ndimage, optimize
from shapely.geometry import Polygon
from shapely.ops import unary_union

BOX = 109.0  # KanjiVG's box, and the app's: the em square of the typeface is laid on it
PX = 4  # pixels a unit
PAD = 24.0  # the fields reach this far beyond the box: a line that lands outside it is still pulled back


class Flat(BasePen):
    def __init__(self, gs):
        super().__init__(gs)
        self.rings, self.cur = [], None

    def _moveTo(self, p):
        self.cur = [p]

    def _lineTo(self, p):
        self.cur.append(p)

    def _curveToOne(self, a, b, c):
        p0 = self.cur[-1]
        for i in range(1, 9):
            t = i / 8; u = 1 - t
            self.cur.append((u**3 * p0[0] + 3 * u * u * t * a[0] + 3 * u * t * t * b[0] + t**3 * c[0], u**3 * p0[1] + 3 * u * u * t * a[1] + 3 * u * t * t * b[1] + t**3 * c[1]))

    def _qCurveToOne(self, a, b):
        p0 = self.cur[-1]
        for i in range(1, 7):
            t = i / 6; u = 1 - t
            self.cur.append((u * u * p0[0] + 2 * u * t * a[0] + t * t * b[0], u * u * p0[1] + 2 * u * t * a[1] + t * t * b[1]))

    def _closePath(self):
        if self.cur and len(self.cur) > 2:
            self.rings.append(self.cur)
        self.cur = None

    _endPath = _closePath


class Font:
    def __init__(self, path):
        self.f = TTFont(path)
        self.gs = self.f.getGlyphSet()
        self.cmap = self.f.getBestCmap()
        self.upm = self.f["head"].unitsPerEm

    def glyph(self, ch):
        """The glyph as a shapely shape in the 109 box (the em square on the box, y down), or None."""
        name = self.cmap.get(ord(ch))
        if not name:
            return None
        pen = Flat(self.gs)
        self.gs[name].draw(pen)
        if not pen.rings:
            return None
        k = BOX / self.upm
        top = 0.88 * self.upm
        polys = []
        for r in pen.rings:
            pts = [(x * k, (top - y) * k) for x, y in r]
            p = Polygon(pts)
            if not p.is_valid:
                p = p.buffer(0)
            if p.area > 0:
                # signed area in font coordinates says outer or hole
                a = sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(r, r[1:] + r[:1]))
                polys.append((a, p))
        outer_sign = max(polys, key=lambda t: t[1].area)[0] > 0
        # from the largest ring in: an outer ring adds its ink, a hole takes it away (玉 inside 囗 is ink again)
        out = Polygon()
        for a, p in sorted(polys, key=lambda t: -t[1].area):
            out = out.union(p) if (a > 0) == outer_sign else out.difference(p)
        return out


def raster(shape):
    n = int((BOX + 2 * PAD) * PX)
    im = Image.new("L", (n, n), 0)
    dr = ImageDraw.Draw(im)
    for g in (shape.geoms if hasattr(shape, "geoms") else [shape]):
        dr.polygon([((x + PAD) * PX, (y + PAD) * PX) for x, y in g.exterior.coords], fill=255)
        for h in g.interiors:
            dr.polygon([((x + PAD) * PX, (y + PAD) * PX) for x, y in h.coords], fill=0)
    m = np.array(im) > 127
    return m, ndimage.distance_transform_edt(m) / PX


def at(field, pts):
    """field sampled at points (x, y) in units, bilinear; 0 outside."""
    return ndimage.map_coordinates(field, [(pts[:, 1] + PAD) * PX, (pts[:, 0] + PAD) * PX], order=1, mode="nearest")


# ---------- KanjiVG ----------
def sample_path(d, step=1.0):
    """Points along an SVG path of M m C c S s L l, about step apart."""
    pts, x, y, px2, py2 = [], 0.0, 0.0, None, None
    for cmd, args in re.findall(r"([MmCcSsLl])([^MmCcSsLl]*)", d):
        nums = [float(n) for n in re.findall(r"-?\d*\.?\d+(?:e-?\d+)?", args)]
        n = {"m": 2, "l": 2, "c": 6, "s": 4}[cmd.lower()]
        for i in range(0, len(nums) - n + 1, n):
            a = nums[i:i + n]
            if cmd.islower():
                a = [v + (x if j % 2 == 0 else y) for j, v in enumerate(a)]
            if cmd in "Mm":
                x, y = a; pts.append((x, y)); px2 = None
                if cmd == "m" and len(pts) == 1: pass
            elif cmd in "Ll":
                pts.append((a[0], a[1])); x, y = a; px2 = None
            else:
                if cmd in "Cc":
                    c1 = (a[0], a[1]); c2 = (a[2], a[3]); e = (a[4], a[5])
                else:
                    c1 = (2 * x - px2, 2 * y - py2) if px2 is not None else (x, y); c2 = (a[0], a[1]); e = (a[2], a[3])
                for k in range(1, 25):
                    t = k / 24; u = 1 - t
                    pts.append((u**3 * x + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t**3 * e[0], u**3 * y + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t**3 * e[1]))
                px2, py2 = c2; x, y = e
    return resample(np.array(pts), step)


def resample(p, step=1.0):
    d = np.hypot(*np.diff(p, axis=0).T)
    keep = np.concatenate([[True], d > 1e-9])
    p = p[keep]
    s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])
    n = max(2, int(round(s[-1] / step)) + 1)
    t = np.linspace(0, s[-1], n)
    return np.stack([np.interp(t, s, p[:, 0]), np.interp(t, s, p[:, 1])], axis=1)


# ---------- fitting ----------
def smooth(v, sigma):
    return ndimage.gaussian_filter1d(v, sigma, axis=0, mode="nearest") if len(v) > 3 else v


def fit(glyph, strokes):
    """Lay KanjiVG's strokes (arrays of points) on the glyph. Returns the strokes moved, and D."""
    mask, D = raster(glyph)
    cap = np.percentile(D[mask], 90) if mask.any() else 1.0   # about half a stroke's width
    out_d = ndimage.distance_transform_edt(~mask) / PX          # how far outside the ink a point is
    # how much on a stroke's middle a point is, 0 to 1; off the ink it falls with the distance, so a line there is pulled in
    S = np.minimum(D, cap) / cap - np.minimum(out_d, 12) / 12
    R = D - 0.5 * out_d                                        # the same for the ridge: highest on a stroke's middle
    allp = np.concatenate(strokes)
    # 1. the whole drawing: its box on the ink's box, then the best scale and shift each way
    ys, xs = np.nonzero(mask)
    gx0, gx1, gy0, gy1 = xs.min() / PX - PAD, xs.max() / PX - PAD, ys.min() / PX - PAD, ys.max() / PX - PAD
    kx0, ky0 = allp.min(axis=0); kx1, ky1 = allp.max(axis=0)
    half = cap
    sx = (gx1 - gx0 - 2 * half) / max(1e-6, kx1 - kx0); sy = (gy1 - gy0 - 2 * half) / max(1e-6, ky1 - ky0)
    if kx1 - kx0 < 12: sx = 1.0
    if ky1 - ky0 < 12: sy = 1.0
    init = np.array([sx, sy, (gx0 + gx1) / 2 - sx * (kx0 + kx1) / 2, (gy0 + gy1) / 2 - sy * (ky0 + ky1) / 2])
    move = lambda q, a: q * a[:2] + a[2:]
    w = np.concatenate([np.full(len(s), 1.0 / len(s)) for s in strokes])  # each stroke counts the same
    cost = lambda a: -float((at(S, move(allp, a)) * w).sum())
    # the scale stays near what the boxes say: without that every line ends up on the fattest ink, shrunk to a point
    best = optimize.minimize(cost, init, method="Powell", bounds=[(0.88 * sx, 1.14 * sx), (0.88 * sy, 1.14 * sy), (init[2] - 8, init[2] + 8), (init[3] - 8, init[3] + 8)], options={"xtol": 0.01, "ftol": 1e-4, "maxiter": 4000})
    a = best.x if best.fun < cost(init) else init
    cur = [move(s, a) for s in strokes]
    # 2. the whole drawing bent smoothly: a grid of shifts over the box, each point moved by the shifts around it. The
    # glyph draws a part larger or lower than KanjiVG does (the hook of 色, where 人 forks), and a smooth bend moves the
    # strokes of that part together, so no two strokes end on the same ink. From coarse to fine, on ink blurred less
    # and less
    lens = [len(s) for s in cur]
    P = np.concatenate(cur)
    for n, sigma, lam in ((3, 3.0, 0.02), (5, 1.6, 0.012), (8, 0.8, 0.008)):
        F = ndimage.gaussian_filter(S, sigma * PX)
        Fy, Fx = np.gradient(F); Fx *= PX; Fy *= PX
        g = np.clip(P / BOX * (n - 1), 0, n - 1 - 1e-9)
        i0 = np.floor(g).astype(int); f = g - i0
        idx = [(i0[:, 0] + a, i0[:, 1] + b2, (f[:, 0] if a else 1 - f[:, 0]) * (f[:, 1] if b2 else 1 - f[:, 1])) for a in (0, 1) for b2 in (0, 1)]
        def warp(U, idx=idx):
            return P + sum(U[ix, iy] * wt[:, None] for ix, iy, wt in idx)
        def loss(u, n=n, F=F, Fx=Fx, Fy=Fy, idx=idx, lam=lam):
            U = u.reshape(n, n, 2)
            q = warp(U)
            val = -float((at(F, q) * w).sum())
            gq = -np.stack([at(Fx, q), at(Fy, q)], axis=1) * w[:, None]
            G = np.zeros_like(U)
            for ix, iy, wt in idx:
                np.add.at(G, (ix, iy), gq * wt[:, None])
            dx = np.diff(U, axis=0); dy = np.diff(U, axis=1)
            val += lam * float((dx ** 2).sum() + (dy ** 2).sum())
            G[1:] += 2 * lam * dx; G[:-1] -= 2 * lam * dx; G[:, 1:] += 2 * lam * dy; G[:, :-1] -= 2 * lam * dy
            return val, G.ravel()
        r = optimize.minimize(loss, np.zeros(n * n * 2), jac=True, method="L-BFGS-B", bounds=[(-14, 14)] * (n * n * 2), options={"maxiter": 200})
        P = warp(r.x.reshape(n, n, 2))
    cur = [resample(q) for q in np.split(P, np.cumsum(lens)[:-1])]
    # 3. each stroke: a small shift and stretch of its own; the second time away from ink that other strokes hold
    for rnd in range(2):
        claimed = np.zeros_like(D)
        if rnd:
            for s in cur:
                claimed += paint(s, D, cap)
        new = []
        for i, s in enumerate(cur):
            F = S
            if rnd:
                mine = paint(s, D, cap)
                F = np.where(S > 0, S * (1 - 0.7 * np.clip(claimed - mine, 0, 1)), S)
            c = s.mean(axis=0)
            def cost1(b, s=s, c=c, F=F):
                q = (s - c) * (1 + b[2:]) + c + b[:2]
                return -float(at(F, q).mean()) + 0.006 * float(b[0] ** 2 + b[1] ** 2) + 4.0 * float(b[2] ** 2 + b[3] ** 2)
            r = optimize.minimize(cost1, np.zeros(4), method="Powell", bounds=[(-4, 4), (-4, 4), (-0.12, 0.12), (-0.12, 0.12)], options={"xtol": 0.02, "ftol": 1e-4})
            b = r.x if r.fun < cost1(np.zeros(4)) else np.zeros(4)
            new.append((s - c) * (1 + b[2:]) + c + b[:2])
        cur = new
    before = [c.copy() for c in cur]
    # 4. each point slides across its stroke to the ridge of the ink, and the slides are smoothed along the stroke
    for it in range(6):
        new = []
        for s in cur:
            if len(s) < 4:
                new.append(s); continue
            t = np.gradient(s, axis=0); t /= np.maximum(1e-9, np.hypot(t[:, 0], t[:, 1]))[:, None]
            nrm = np.stack([-t[:, 1], t[:, 0]], axis=1)
            offs = np.linspace(-3.5, 3.5, 29)
            vals = np.stack([at(R, s + nrm * o) - 0.02 * o * o for o in offs], axis=1)
            o = offs[vals.argmax(axis=1)]
            o = smooth(o, 3.0)
            new.append(resample(s + nrm * o[:, None]))
        cur = new
    return cur, mask, D, cap, before


def paint(s, D, cap):
    """A map that is 1 within about a stroke's half width of the line s."""
    n = D.shape[0]
    im = Image.new("L", (n, n), 0)
    ImageDraw.Draw(im).line([((x + PAD) * PX, (y + PAD) * PX) for x, y in s], fill=255, width=int(2 * cap * 1.1 * PX), joint="curve")
    return (np.array(im) > 127).astype(float)


def trim(cur, D):
    """An end that lies off the ink is cut back to the ink (KanjiVG's stroke was longer than the glyph's)."""
    out = []
    for s in cur:
        on = at(D, s) > 0
        if on.sum() >= 3:
            i = int(np.argmax(on)); j = len(on) - int(np.argmax(on[::-1]))
            s = s[i:j]
        out.append(s)
    return out


def grow(cur, mask, D, cap):
    """An end is drawn on along the ridge while there is ink ahead that no other stroke holds."""
    out = []
    for i, s in enumerate(cur):
        others = np.zeros_like(D)
        for j, o in enumerate(cur):
            if j != i:
                others += paint(o, D, cap)
        free = D * (others < 0.5)
        for end in (0, 1):
            q = s[::-1] if end else s
            head = q[0]; k = min(4, len(q) - 1)
            dirv = q[0] - q[k]; dirv /= max(1e-9, np.hypot(*dirv))
            added, way = [], dirv.copy()
            for _ in range(int(min(24, 0.4 * len(s)))):
                best, bv = None, 0.3 * cap
                for ang in np.linspace(-0.3, 0.3, 7):
                    c, sn = math.cos(ang), math.sin(ang)
                    d2 = np.array([dirv[0] * c - dirv[1] * sn, dirv[0] * sn + dirv[1] * c])
                    if d2 @ way < 0.75:   # not more than about 40° off the way the stroke was going
                        continue
                    p = head + d2
                    v = float(at(free, p[None])[0]) - 0.15 * abs(ang)
                    if v > bv:
                        best, bv, bd = p, v, d2
                if best is None:
                    break
                added.append(best); head = best; dirv = 0.6 * dirv + 0.4 * bd; dirv /= np.hypot(*dirv)
            if added:
                q = np.concatenate([np.array(added[::-1]), q])
            s = q[::-1] if end else q
        out.append(resample(s))
    return out


# ---------- clean lines ----------
HOOKED, SWEPT = "㇚㇆㇟㇁㇂㇃㇈㇉㇖㇙㇞㇡", "㇒㇓㇀㇇㇋"
TURN = math.radians(42)  # a corner: the line turns this much within a few units


def ends(s, kind, D, cap):
    """The line from edge to edge of its ink, then drawn back by what the brush adds: it starts with a cut through its
    first point and ends in a round of its own width, a thin one after a sweep or a hook."""
    if len(s) < 4:
        return s
    for end, back in ((0, 0.6 if kind in "㇔㇀" else 0.2), (1, 0.3 if kind in SWEPT + HOOKED else 0.6 if kind == "㇏" else 0.85)):
        q = s[::-1] if end else s
        k = min(2 if end and kind in HOOKED else 4, len(q) - 1)   # a hook may be no longer than that
        u = q[0] - q[k]; u /= max(1e-9, np.hypot(*u))
        steps = np.arange(0.25, (3.0 if end and kind in HOOKED else 1.6) * cap, 0.25)   # a hook is drawn out well past where KanjiVG stops
        on = at(D, q[0] + steps[:, None] * u) > 0.05
        out = float(steps[np.argmin(on)] - 0.25) if not on.all() else 0.0   # ink ahead of the end, to its edge
        move = out - back * cap
        if move > 0:
            q = np.concatenate([[q[0] + move * u], q])
        elif len(q) + move > 4:
            q = resample(q)[int(round(-move)):]
        s = q[::-1] if end else q
    return resample(s)


def turning(s, k):
    """How much the line turns at each of its points but the first k and the last k, over k points each way."""
    a = s[k:-k] - s[:-2 * k]; b = s[2 * k:] - s[k:-k]
    return np.abs(np.arctan2(a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0], (a * b).sum(axis=1)))


def corners(drawn):
    """Where a stroke as KanjiVG draws it turns sharply: indices into its points, a unit apart. KanjiVG's corners are
    sharp; on the ink a corner is round, and a line through its middle rounder still. None within a few units of an
    end: KanjiVG starts many strokes with a tick."""
    n, k = len(drawn), 4   # KanjiVG rounds a corner over a few units
    if n < 2 * k + 4:
        return []
    turn = turning(drawn, k)
    out = []
    for i in np.argsort(-turn):
        j = int(i) + k
        if turn[i] < TURN:
            break
        if j < 5 or n - 1 - j < 3 or any(abs(j - o) < 5 for o in out):
            continue
        out.append(j)
    return sorted(out)


def corners_on(s, where):
    """The corners of a line laid on the ink: for each place a corner of the drawing got to, the point of s nearest to
    it, then within three points of that the one where s turns most."""
    out, n, k = [], len(s), 3
    turn = turning(s, k) if n > 2 * k + 2 else None
    for p in where:
        j = int(np.argmin(np.hypot(*(s - p).T)))
        if turn is not None:
            lo, hi = max(k, j - 3), min(n - 1 - k, j + 3)
            if lo <= hi:
                j = lo + int(np.argmax(turn[lo - k:hi - k + 1]))
        if 4 <= j <= n - 3 and all(abs(j - o) >= 4 for o in out):
            out.append(j)
    return sorted(out)


def off(q, c):
    """How far the points q are from the line through the points c, at most."""
    d = np.hypot(q[:, None, 0] - c[None, :, 0], q[:, None, 1] - c[None, :, 1])
    return float(d.min(axis=1).max())


def run(q, first, last, leg=False, straight=None):
    """One run of a line, between two corners or ends, as a path piece from q[0]: a straight line if the run is nearly
    one, else one curve. At an end of the stroke (first, last) the ink has a tick, where the brush lands and where it
    stops, and the line through its middle follows it: there the last few units are not looked at, and the run goes
    on straight to where the stroke ends. A leg is a first run with a corner after it (㇕ ㇇ ㇆): straight if it at all can be."""
    n = len(q)
    c0, c1 = (int(min(3, n // 4)) if first else 0), (int(min(3, n // 4)) if last else 0)
    core = q[c0: n - c1]
    def on(k, end):   # k points a unit apart, straight on from an end of the core
        m = min(3, len(core) - 1)
        u = (core[0] - core[m]) if end == 0 else (core[-1] - core[-1 - m])
        u = u / max(1e-9, np.hypot(*u))
        p = (core[0] if end == 0 else core[-1]) + np.arange(1, k + 1)[:, None] * u
        return p[::-1] if end == 0 else p
    q = np.concatenate([on(c0, 0), core, on(c1, 1)])
    L = float(np.hypot(*np.diff(q, axis=0).T).sum())
    a, b = q[0].copy(), q[-1].copy()
    # the straight line through the core, by least squares
    # a corner of the ink is round, and the line through its middle cuts it: the two points next to a corner are left out
    inner = core[0 if first else 2: len(core) - (0 if last else 2)] if len(core) >= 8 else core
    m = inner.mean(axis=0); _, _, vt = np.linalg.svd(inner - m); u = vt[0]
    if u @ (b - a) < 0: u = -u
    dev = np.abs((inner - m) @ np.array([-u[1], u[0]]))
    if straight or (straight is None and dev.max() <= (1.6 if leg else max(0.8, 0.025 * L))):
        if first: a = m + ((a - m) @ u) * u
        if last: b = m + ((b - m) @ u) * u
        if first and last and abs(u[0]) < 0.035:   # an upright within two degrees is upright
            a[0] = b[0] = m[0]
        return a, b, "L", [b], float(dev.max()), (m, u)
    # one curve from a to b, by least squares: with one bend (a quadratic) if that follows the run, else a cubic
    t = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(q, axis=0).T))]) / L
    basis = lambda t: np.stack([(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3], axis=1)
    w = 2 * t * (1 - t)
    c = ((q - np.outer((1 - t) ** 2, a) - np.outer(t ** 2, b)) * w[:, None]).sum(axis=0) / max(1e-9, (w ** 2).sum())
    P = np.array([a, (a + 2 * c) / 3, (b + 2 * c) / 3, b])   # the quadratic, written as a cubic
    dev = off(q, basis(np.linspace(0, 1, 80)) @ P)
    if dev > max(0.7, 0.02 * L):
        B = basis(t)
        mid = np.linalg.lstsq(B[:, 1:3], q - np.outer(B[:, 0], a) - np.outer(B[:, 3], b), rcond=None)[0]
        P2 = np.array([a, mid[0], mid[1], b])
        dev2 = off(q, basis(np.linspace(0, 1, 80)) @ P2)
        if dev2 < dev: P, dev = P2, dev2
    if dev > max(0.7, 0.02 * L):
        pts, dev = curves(q)   # no one curve follows it (乙): a few, each going on as the one before ends
        return a, b, "C", pts, dev, None
    return P[0], P[3], "C", [P[1], P[2], P[3]], dev, None


def curves(q, ta=None, tb=None, deep=0, within=None):
    """The points q, a unit apart, as curves one after another from q[0] to q[-1], with no corner where two meet:
    the control points of each, three a curve, and how far the points are from them at most. One curve if it
    follows the points within 0.6 or 1.2% of its length, else two, cut where it is furthest off, and so on."""
    n = len(q)
    unit = lambda v: v / max(1e-9, float(np.hypot(*v)))
    k = min(4, n - 1)
    ta = unit(q[k] - q[0]) if ta is None else ta          # the way the line leaves q[0]
    tb = unit(q[-1 - k] - q[-1]) if tb is None else tb    # and the way back from q[-1]
    a, b = q[0], q[-1]
    t = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(q, axis=0).T))]); L = float(t[-1]); t = t / max(1e-9, L)
    B = np.stack([(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3], axis=1)
    A1, A2 = B[:, 1, None] * ta, B[:, 2, None] * tb
    R = q - np.outer(B[:, 0] + B[:, 1], a) - np.outer(B[:, 2] + B[:, 3], b)
    M = np.array([[(A1 * A1).sum(), (A1 * A2).sum()], [(A1 * A2).sum(), (A2 * A2).sum()]])
    v = np.array([(A1 * R).sum(), (A2 * R).sum()])
    al = np.linalg.solve(M, v) if abs(np.linalg.det(M)) > 1e-9 else np.array([L / 3, L / 3])
    al = np.where((al > 0.05 * L) & (al < L), al, L / 3)
    P = np.array([a, a + al[0] * ta, b + al[1] * tb, b])
    tt = np.linspace(0, 1, max(20, 2 * n))
    C = np.stack([(1 - tt) ** 3, 3 * tt * (1 - tt) ** 2, 3 * tt * tt * (1 - tt), tt ** 3], axis=1) @ P
    d = np.hypot(q[:, None, 0] - C[None, :, 0], q[:, None, 1] - C[None, :, 1]).min(axis=1)
    within = max(0.6, 0.012 * L) if within is None else within
    if d.max() <= within or n < 14 or deep >= 2:
        return [P[1], P[2], P[3]], float(d.max())
    m = int(np.clip(np.argmax(d), 5, n - 6))
    tm = unit(q[m + 3] - q[m - 3])
    p1, d1 = curves(q[:m + 1], ta, -tm, deep + 1, within)
    p2, d2 = curves(q[m:], tm, tb, deep + 1, within)
    return p1 + p2, max(d1, d2)


def clean(s, where):
    """The line s as an SVG path of straight lines and single curves, to a tenth of a unit. A run that one curve
    does not follow (the round turn of 乚) is cut where it turns most, twice at most. A corner is where the two
    runs, drawn on straight, cross: the line through the middle of the ink cuts a corner short."""
    s = s.copy()
    cs = [0, *corners_on(s, where), len(s) - 1]
    f = lambda p: f"{round(float(p[0]), 1):g},{round(float(p[1]), 1):g}"
    def cut(i0, i1, deep):
        r = run(s[i0:i1 + 1], i0 == 0, i1 == len(s) - 1, i0 == 0 and i1 < len(s) - 1)
        if r[4] > 0.9 and i1 - i0 >= 16 and deep < 2:
            k = 5
            a = s[i0 + k:i1 + 1 - k] - s[i0:i1 + 1 - 2 * k]; b = s[i0 + 2 * k:i1 + 1] - s[i0 + k:i1 + 1 - k]
            turn = np.abs(np.arctan2(a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0], (a * b).sum(axis=1)))[3:len(a) - 1]   # not at the tick where the brush lands
            if len(turn):
                m = i0 + k + 3 + int(np.argmax(turn))
                return cut(i0, m, deep + 1) + cut(m, i1, deep + 1)
        return [(i0, i1)]
    args = [a for i in range(len(cs) - 1) for a in cut(cs[i], cs[i + 1], 0)]
    one = lambda i0, i1, straight=None: run(s[i0:i1 + 1], i0 == 0, i1 == len(s) - 1, i0 == 0 and i1 < len(s) - 1, straight)
    runs = [one(*a) for a in args]
    orig = s.copy()
    def way(lo, hi):   # the straight line through the points lo..hi of the line as it was, if there are a few
        q = orig[max(0, lo):hi + 1]
        if len(q) < 4:
            return None
        m = q.mean(axis=0); _, _, vt = np.linalg.svd(q - m); u = vt[0]
        return m, (u if u @ (q[-1] - q[0]) > 0 else -u)
    for ((i0, c), (_, i1)), r1, r2 in zip(zip(args, args[1:]), runs, runs[1:]):
        # two straight runs: their two lines. Else how the line goes a little before and a little after the corner
        both = r1[2] == "L" and r2[2] == "L"
        l1 = r1[5] if both else way(max(i0, c - 10), c - 3)
        l2 = r2[5] if both else way(c + 3, min(i1, c + 10))
        if l1 is None or l2 is None:
            continue
        (m1, u1), (m2, u2) = l1, l2
        det = u1[0] * u2[1] - u1[1] * u2[0]
        if abs(det) > (0.26 if both else 0.77):   # 15 degrees; 50 where a run is a curve: a round turn is no corner
            t = ((m2[0] - m1[0]) * u2[1] - (m2[1] - m1[1]) * u2[0]) / det
            x = m1 + t * u1
            # further out than the line went, never back along a leg: the sharper the corner, the more of it was cut
            if np.hypot(*(x - s[c])) <= (9 if both else 5) and (x - s[c]) @ u1 >= -0.5 and (x - s[c]) @ u2 <= 0.5:
                s[c] = x
    runs = [one(*a, r[2] == "L") for a, r in zip(args, runs)]
    piece = lambda op, pts: "L" + f(pts[0]) if op == "L" else "".join("C" + " ".join(f(p) for p in pts[i:i + 3]) for i in range(0, len(pts), 3))
    return "M" + f(runs[0][0]) + "".join(piece(op, pts) for _, _, op, pts, _, _ in runs)


def apart(cur, was, where, D, cap):
    """Two lines that the ink took to the same place: over half of one lies along the other (the glyph writes 竹
    otherwise than KanjiVG, and a stroke with no ink of its own slides onto its neighbour's). Of the two, the one
    that went further from where the drawing, bent as a whole, had it is put back there."""
    dist = lambda a, b: np.hypot(a[:, None, 0] - b[None, :, 0], a[:, None, 1] - b[None, :, 1]).min(axis=1)
    moved = [float(dist(s, w).mean()) for s, w in zip(cur, was)]
    out = list(cur)
    for i, s in enumerate(cur):
        for j, o in enumerate(cur):
            if i != j and (dist(s, o) < 1.3).mean() > 0.5 and (moved[i], len(o)) >= (moved[j], len(s)):
                t = seat(was[i], i, out, D, cap)
                out[i] = was[i] + t; where[i] = where[i] + t
                break
    return out


def seat(w, i, lines, D, cap):
    """How to move the line w, in place of lines[i], as it is, by up to 10, to where most of it lies on ink that no other of
    the lines has."""
    others = np.zeros_like(D)
    for j, o in enumerate(lines):
        if j != i:
            others += paint(o, D, cap)
    free = np.minimum(D * (others < 0.5), cap)
    shifts = [np.array([x, y]) for x in np.arange(-10, 10.1, 0.5) for y in np.arange(-10, 10.1, 0.5)]
    return max(shifts, key=lambda t: float(at(free, w + t).mean()) - 0.01 * cap * float(np.hypot(*t)))


def settle(cur, D, cap, span=4.0):
    """Each line moved sideways, point by point and by up to 4, to the middle of the ink that no other line has: a
    curve the glyph draws wider than the drawing (乙, the hooked upright of 手) is followed. Where a point has no ink
    of its own to go by (a crossing), it moves as its neighbours do; how far the points move changes smoothly along
    the line, so its shape is kept. Kept only if more of the line is on its ink for it."""
    out = list(cur)
    offs = np.arange(-span, span + 0.01, 0.5)
    for i, s in enumerate(cur):
        n = len(s)
        if n < 12:
            continue
        others = np.zeros_like(D)
        for j, o in enumerate(out):
            if j != i:
                others += paint(o, D, cap)
        free = np.minimum(D * (others < 0.5), cap)
        q = s.copy()
        # a corner stays where it is, and a hook or a short leg as it is: only a run of some length moves, and next
        # to a corner less and less
        hold = np.ones(n)
        cs = [0, *corners(s), n - 1]
        for a, b in zip(cs, cs[1:]):
            if b - a < 16:
                hold[a:b + 1] = 0
        for c in cs[1:-1]:
            hold = np.minimum(hold, np.clip(np.abs(np.arange(n) - c) / 5, 0, 1))
        for _ in range(3):
            t = np.gradient(q, axis=0); t /= np.maximum(1e-9, np.hypot(t[:, 0], t[:, 1]))[:, None]
            t = smooth(t, 3) if n > 8 else t
            nrm = np.stack([-t[:, 1], t[:, 0]], axis=1)
            val = np.stack([at(free, q + o * nrm) for o in offs], axis=1) - 0.03 * cap * np.abs(offs)[None, :]
            move = offs[val.argmax(axis=1)]
            known = val.max(axis=1) > 0.5 * cap
            if known.sum() < 0.5 * n:
                break
            idx = np.arange(n)
            move = np.interp(idx, idx[known], move[known])
            move = np.convolve(np.pad(move, 6, mode="edge"), np.ones(13) / 13, mode="valid")
            q = q + (move * hold)[:, None] * nrm
        if float(at(free, q).mean()) > float(at(free, s).mean()) + 0.02 * cap:
            out[i] = resample(q)
    return out


def orphans(cur, was, kinds, D, cap):
    """A short stroke the glyph writes another way than the drawing (the last of 竹 on top: a dot down to the right
    in Klee One, a sweep down to the left in KanjiVG) lies mostly off the ink, and near it is ink that no line has, a
    blot the length of a stroke: the stroke is laid along that, from its upper end, and a sweep that now goes down
    to the right is a dot. Returns the lines and the kinds."""
    out, ks = list(cur), list(kinds)
    for i, (s, kind) in enumerate(zip(cur, kinds)):
        if not 5 <= len(s) <= 26 or kind not in "㇒㇔㇀":
            continue
        others = np.zeros_like(D)
        for j, o in enumerate(out):
            if j != i:
                others += paint(o, D, cap)
        # on ink of its own, most of it, and going the way it was drawn or bent no more than that: nothing to do
        way = lambda q: (q[-1] - q[0]) / max(1e-9, float(np.hypot(*(q[-1] - q[0]))))
        bent = float(np.hypot(*np.diff(s, axis=0).T).sum()) > 1.25 * float(np.hypot(*(s[-1] - s[0])))
        own = float((at(D * (others < 0.5), s) > 0.3 * cap).mean())
        if own > 0.6 and way(s) @ way(was[i]) > 0.64 and not (bent and kind != "㇔"):
            continue
        blots, n = ndimage.label((D > 0.45 * cap) & (others < 0.5))   # ink that no other line has, in pieces
        mid, near = s[len(s) // 2], []
        for b in range(1, n + 1):
            ys, xs = np.nonzero(blots == b)
            p = np.stack([xs / PX - PAD, ys / PX - PAD], axis=1)
            if len(p) < 4 * PX * PX:
                continue
            m = p.mean(axis=0); u = np.linalg.svd(p - m, full_matrices=False)[2][0]
            t = (p - m) @ u
            if np.hypot(*(m - mid)) < 9 and 0.4 * len(s) <= t.max() - t.min() + cap <= 1.6 * len(s) + 3:
                near.append((float(np.hypot(*(m - mid))), m, u, float(t.min()), float(t.max())))
        if not near:
            continue
        _, m, u, lo, hi = min(near, key=lambda sp: sp[0])
        a, b = m + (lo - 0.5 * cap) * u, m + (hi + 0.5 * cap) * u
        if (a[1], a[0]) > (b[1], b[0]) if abs(u[1]) > 0.3 else a[0] > b[0]:
            a, b = b, a
        if own >= 0.3 and abs(way(np.stack([a, b])) @ way(s)) > 0.82:   # the same stroke, much as it lay
            continue
        out[i] = resample(np.stack([a, b]))
        if kind == "㇒" and b[0] > a[0] and b[1] > a[1]:
            ks[i] = "㇔"
    return out, "".join(ks)


def reach(cur, kinds, D, cap):
    """A stroke the glyph draws on past where the drawing ends or before where it starts (与: its second stroke begins
    above the first), straight on along ink that no other line has, is drawn as far."""
    out = list(cur)
    for i, (s, kind) in enumerate(zip(cur, kinds)):
        if len(s) < 12:
            continue
        others = np.zeros_like(D)
        for j, o in enumerate(out):
            if j != i:
                others += paint(o, D, cap)
        free = D * (others < 0.5)
        for end in (0, 1):
            if end and kind in SWEPT + HOOKED + "㇔㇏":
                continue
            q = s[::-1] if end else s
            u = q[0] - q[6]; u /= max(1e-9, np.hypot(*u))
            steps = np.arange(1.0, 19.0)
            on = at(free, q[0] + steps[:, None] * u) > 0.35 * cap
            far = float(steps[np.argmin(on)] - 1) if not on.all() else float(steps[-1])
            if far >= 1.6 * cap + 3:
                q = np.concatenate([(q[0] + np.arange(1.0, far)[:, None] * u)[::-1], q])
                s = q[::-1] if end else q
        out[i] = resample(s) if len(s) != len(cur[i]) else s
    return out


def tame(cur, was, where, D, cap):
    """A line that the ink tangled, with two sharp turns or more that the stroke as drawn does not have (a stroke
    with little ink of its own among many, in 貨 or 糖), is put back as the drawing, bent as a whole, had it, and
    moved as it is, by up to 10, to where most of it lies on ink that no other line has."""
    out = list(cur)
    for i, (s, w) in enumerate(zip(cur, was)):
        if len(corners(s)) < len(corners(w)) + 2:
            continue
        # the corners are the drawing's, where it has them on this line
        cw = sorted({int(np.argmin(np.hypot(*(w - m).T))) for m in where[i]} - {0, len(w) - 1})
        cw = [c for c in cw if 3 <= c <= len(w) - 4]
        if not len(cw) or len(cw) != len(where[i]):
            t = seat(w, i, out, D, cap)
            out[i] = w + t; where[i] = where[i] + t
            continue
        # with corners: each run between them is moved by itself (the glyph may have one further off than the
        # others: the first of 与's second stroke), and a corner is where two runs, drawn on straight, cross
        others = np.zeros_like(D)
        for j, o in enumerate(out):
            if j != i:
                others += paint(o, D, cap)
        free = np.minimum(D * (others < 0.5), cap)
        shifts = [np.array([x, y]) for x in np.arange(-12.0, 12.1, 1.0) for y in np.arange(-12.0, 12.1, 1.0)]
        idx = [0, *cw, len(w) - 1]
        runs = []
        for a, b in zip(idx, idx[1:]):
            r = w[a:b + 1]
            core = r[2:-2] if len(r) > 8 else r
            runs.append(r + max(shifts, key=lambda t: float(at(free, core + t).mean()) - 0.01 * cap * float(np.hypot(*t))))
        line, marks = [runs[0]], []
        for r in runs[1:]:
            q = line[-1]
            k1, k2 = min(6, len(q) - 1), min(6, len(r) - 1)
            u1 = q[-1] - q[-1 - k1]; u1 /= max(1e-9, np.hypot(*u1))
            u2 = r[k2] - r[0]; u2 /= max(1e-9, np.hypot(*u2))
            det = u1[0] * u2[1] - u1[1] * u2[0]
            x = (q[-1] + r[0]) / 2
            if abs(det) > 0.3:
                x = q[-1] + ((r[0][0] - q[-1][0]) * u2[1] - (r[0][1] - q[-1][1]) * u2[0]) / det * u1
            q = q[(q - x) @ u1 < -1]; r = r[(r - x) @ u2 > 1]
            if len(q) < 2 or len(r) < 2:
                line = None; break
            line[-1] = q; line += [x[None], r]; marks.append(x)
        if line is None:
            t = seat(w, i, out, D, cap)
            out[i] = w + t; where[i] = where[i] + t
        else:
            out[i] = resample(np.concatenate(line)); where[i] = np.array(marks)
    return out


def rays(free, p, u, angles, cap, least, own=4):
    """From p, the way (u turned by one of the angles, in degrees) along which free ink goes on furthest, and how far.
    Of ways that go about as far, the one that keeps to the middle of the ink."""
    steps = np.arange(1.0, 26.0)
    best, far, top = None, 0.0, 0.0
    for ang in np.radians(angles):
        d = np.array([u[0] * math.cos(ang) - u[1] * math.sin(ang), u[0] * math.sin(ang) + u[1] * math.cos(ang)])
        ink = at(free, p + steps[:, None] * d)
        on = (ink > least * cap) | (steps < own)   # next to p all ink is the stroke's own
        reach = float(steps[np.argmin(on)] - 1) if not on.all() else float(steps[-1])
        score = float(np.minimum(ink[:int(reach)], cap).sum())
        if score > top:
            best, far, top = d, reach, score
    return best, far


def reaim(cur, where, kinds, D, cap):
    """The start of a stroke, and its hook, laid along the ink it has to itself (where is changed with them), where the glyph writes it otherwise than KanjiVG:
    the zigzag of 辶 starts in the glyph with a long level leg, in KanjiVG with a short one that points up. A short
    first leg, up to its corner, is aimed from the corner where free ink goes on furthest, if that is further than
    the leg went, or about as far when the leg as it is lies off the ink. A stroke with free ink going off sideways
    from its start, a good length of it, gets that as a first leg."""
    out = []
    for i, (s, w, kind) in enumerate(zip(cur, where, kinds)):
        if len(s) < 8:
            out.append(s); continue
        others = np.zeros_like(D)
        for j, o in enumerate(cur):
            if j != i:
                others += paint(o, D, cap)
        cs = corners_on(s, w)
        aimed = False
        zig = kind == "㇋"   # the zigzag of 辶: its first leg is level in the glyph, and often not in the line at all
        if cs and not zig and len(s) > cs[0] + 10:
            # the glyph may begin the run after the first corner earlier than the drawing does (与: its second stroke
            # comes down at the left end of its level run, in KanjiVG a third of the way along): the corner goes
            # back along that run's free ink, and the leg before it is laid anew from there
            c = cs[0]
            d2 = s[c + 8] - s[c]; d2 /= max(1e-9, np.hypot(*d2))
            free = D * (others < 0.5)
            steps = np.arange(1.0, 26.0)
            on = (at(free, s[c] - steps[:, None] * d2) > 0.35 * cap) | (steps < 4)
            back = float(steps[np.argmin(on)] - 1) if not on.all() else float(steps[-1])
            if back >= 5 + cap:
                p = s[c] - (back - 0.8 * cap) * d2
                u = s[0] - s[c]; u /= max(1e-9, np.hypot(*u))
                best, far = rays(free * (paint(s[c:], D, cap) < 0.5), p, u, np.arange(-60, 61, 5), cap, 0.35, 5)
                if best is not None and far >= max(8, 0.6 * c):
                    s = resample(np.concatenate([(p + np.arange(1.0, far + 1)[:, None] * best)[::-1], [p], s[c:]]))
                    where[i] = w = np.concatenate([[p], w[1:]])
                    cs = corners_on(s, w)
                    aimed = True
        if not aimed and cs and cs[0] <= 14 and not zig:
            c = cs[0]
            free = D * (others < 0.5) * (paint(s[c + 3:], D, cap) < 0.5 if len(s) > c + 5 else 1)   # nor its own ink after the corner
            u = s[0] - s[c]; u /= max(1e-9, np.hypot(*u))
            best, far = rays(free, s[c], u, np.arange(-70, 71, 5), cap, 0.35)
            lies = float((at(free, s[:max(1, c - 3)]) > 0.35 * cap).mean())   # how much of the leg as it is lies on free ink
            if best is not None and (far > c + 3 or (lies < 0.85 and far >= 0.7 * c)):
                s = resample(np.concatenate([(s[c] + np.arange(1.0, far + 1)[:, None] * best)[::-1], s[c:]]))
                aimed = True
        if zig and cs and cs[0] <= 24:
            # the level leg of the zigzag goes left from its first corner, whatever the line's leg lay on (often on
            # the slope after the corner, folded back)
            c = cs[0]
            nxt = cs[1] if len(cs) > 1 else len(s) - 1
            free = D * (others < 0.5) * (paint(s[min(nxt, c + 8):], D, cap) < 0.5)
            # the corner is looked for around where the line has it (the line's slope may lie beside the glyph's):
            # where a level run of free ink, the longest, ends on the right
            pick = None
            for dy in np.arange(-9.0, 3.1, 1.0):
                for dx in np.arange(-5.0, 6.1, 1.0):
                    p = s[c] + (dx, dy)
                    if at(free, p[None])[0] < 0.5 * cap or at(free, (p + (3, 0))[None])[0] > 0.3 * cap:
                        continue
                    best, far = rays(free, p, np.array([-1.0, 0.0]), np.arange(-20, 21, 5), cap, 0.3, 1)
                    if best is not None and far >= 10 and (pick is None or far > pick[2] + 1):
                        pick = (p, best, far)
            if pick is not None:
                p, best, far = pick
                # its far end to the middle of the ink there: the corner is on the slope's middle, not the leg's
                side = np.array([-best[1], best[0]]); e = p + (far - 2) * best
                e = e + side * max(np.arange(-2.5, 2.6, 0.5), key=lambda t: at(free, (e + t * side)[None])[0] - 0.01 * abs(t))
                leg = e - p; far = float(np.hypot(*leg)) + 2; best = leg / max(1e-9, np.hypot(*leg))
                # the corner is where the slope leaves the level leg: of the places along the leg's last third,
                # the one from which ink goes furthest down and left (the leg ends in a nub past it)
                down = np.array([-0.45, 0.89]); open_ = D * (others < 0.5)
                t = max(np.arange(0.0, min(8.0, far / 3), 0.5), key=lambda t: (rays(open_, p + t * best, down, np.arange(-25, 26, 5), cap, 0.4, 3)[1], -t))
                p = p + t * best; far -= t
                # the slope after it comes along: all of the move at the corner, none at the next one
                way, slope = rays(open_, p, down, np.arange(-25, 26, 5), cap, 0.4, 3)
                if way is not None and slope >= 8 and len(cs) > 1:
                    # the slope is the glyph's: straight from the corner to where its ink ends, the second corner,
                    # and what comes after is moved along, all of the move there and none at the third
                    q = p + (slope - 0.7 * cap) * way
                    third = cs[2] if len(cs) > 2 else len(s) - 1
                    rest = s[nxt:].copy()
                    rest += (q - s[nxt]) * np.clip(1 - np.arange(len(rest)) / max(1, third - nxt), 0, 1)[:, None]
                    rest = np.concatenate([p + np.arange(0.0, slope - 0.7 * cap)[:, None] * way, rest])
                    w = np.concatenate([[p], [q], w[2:]])
                else:
                    rest = s[c:].copy()
                    rest += (p - s[c]) * np.clip(1 - np.arange(len(rest)) / max(1, nxt - c), 0, 1)[:, None]
                    w = np.concatenate([[p], w[1:]])
                s = resample(np.concatenate([(p + np.arange(1.0, far + 1)[:, None] * best)[::-1], rest]))
                where[i] = w
                aimed = True
        if not aimed:
            free = D * (others < 0.5) * (paint(s[3:], D, cap) < 0.5)
            u = s[0] - s[4]; u /= max(1e-9, np.hypot(*u))
            best, far = rays(free, s[0], u, [a for a in range(-160, 161, 10) if abs(a) >= 30], cap, 0.3 if zig else 0.5, 8 if zig else 4)
            if best is not None and far >= (9 if zig else 10):
                s = resample(np.concatenate([(s[0] + np.arange(1.0, far + 1)[:, None] * best)[::-1], s]))
        # a hook, from its corner, goes where the glyph's hook goes, and as far: KanjiVG's is short and points its own way
        cs = corners_on(s, w)
        # a hook is there if the line turns at its last corner, near its end (a hook off the ink was cut away)
        ang = lambda a, b: math.degrees(math.acos(float(np.clip((a * b).sum() / max(1e-9, np.hypot(*a) * np.hypot(*b)), -1, 1))))
        hooked = bool(cs) and 3 <= len(s) - 1 - cs[-1] <= 16 and cs[-1] > 6 and ang(s[cs[-1]] - s[cs[-1] - 6], s[-1] - s[cs[-1]]) > 40
        if kind in HOOKED and kind != "㇚" and hooked:
            c = cs[-1]
            mine = paint(s[:c - 5], D, cap) < 0.5
            u = s[-1] - s[c]; u /= max(1e-9, np.hypot(*u))
            v = s[c] - s[c - 4]; v /= max(1e-9, np.hypot(*v))   # the way the stroke comes to the corner
            # the glyph's stroke may turn later than the line does: the corner is tried further on as well. Across
            # another stroke's ink too (the hook of 牙 is crossed), but the hook does not end on it
            pick = None
            for on in np.arange(0.0, 9.0):
                p = s[c] + on * v
                if on and at(D, p[None])[0] < 0.3 * cap:
                    break
                best, far = rays(D * mine, p, u, np.arange(-50, 51, 5), cap, 0.2, 5)
                while best is not None and far >= 5 and at(others, (p + far * best)[None])[0] >= 0.5:
                    far -= 1
                if best is not None and far >= 5 and (pick is None or far > pick[2] + 1):
                    pick = (p, best, far)
            if pick is not None:
                p, best, far = pick
                s = resample(np.concatenate([s[:c], [p], p + np.arange(1.0, far + 1)[:, None] * best]))
                where[i] = np.concatenate([w[:-1], [p]])   # the corner is there now
        # an upright: the glyph may hook it where KanjiVG does not (亦), or lower and longer (牙). From its foot, or a
        # little further on, the hook is the free ink that goes off back and sideways, if there is some
        if (kind in "㇑㇚" or (kind in HOOKED and not hooked)) and len(s) > 12:
            c = cs[-1] if hooked else len(s) - 1
            v = s[c] - s[max(0, c - 8)]; v /= max(1e-9, np.hypot(*v))
            mine = paint(np.concatenate([s[:c + 1], [s[c] + 17 * v]]), D, cap) < 0.5   # the upright itself, drawn on
            pick = None
            for on in np.arange(0.0, 17.0):
                p = s[c] + on * v
                if on and at(D, p[None])[0] < 0.3 * cap:
                    break
                best, far = rays(D * mine, p, v, [a for a in range(-160, 161, 5) if abs(a) >= (100 if kind in "㇑㇚" else 60)], cap, 0.2, 5)
                while best is not None and far >= 7 and at(others, (p + far * best)[None])[0] >= 0.5:
                    far -= 1
                if best is not None and far >= 7 and (pick is None or far > pick[2] + 1):
                    pick = (p, best, far)
            if pick is not None:
                p, best, far = pick
                had = bool(cs) and c == cs[-1]
                s = resample(np.concatenate([s[:c], [p], p + np.arange(1.0, far + 1)[:, None] * best]))
                where[i] = np.concatenate([w[:-1] if had else w.reshape(-1, 2), [p]])   # the corner is there now
        out.append(s)
    return out


def unfold(cur, was, where):
    """A hook that the ink took back onto its own stroke (the middle of an upright draws a small hook in: 刂) is put
    back as the drawing had it, from the corner on."""
    out = []
    for s, w, wh in zip(cur, was, where):
        cs = corners_on(s, wh)
        if cs:
            c = cs[-1]
            tail, body = s[c + 2:], s[:max(1, c - 2)]
            if len(tail) and (np.hypot(tail[:, None, 0] - body[None, :, 0], tail[:, None, 1] - body[None, :, 1]).min(axis=1) < 1.5).mean() > 0.5:
                cw = int(np.argmin(np.hypot(*(w - wh[-1]).T)))
                s = np.concatenate([s[:c], w[cw:] + (s[c] - w[cw])])
        out.append(s)
    return out


def one(font, ch, ds, ts):
    """The strokes of ch, which KanjiVG draws as the paths ds of the kinds ts, as clean lines where the typeface has
    them: d, the paths; w, the width of the ink along them (its upper quarter); b, the box of each; on, the least share of a line that is
    on ink. None if the typeface has no such glyph."""
    glyph = font.glyph(ch)
    if glyph is None:
        return None
    drawn = [sample_path(d) for d in ds]
    cur, mask, D, cap, was = fit(glyph, drawn)
    # was is drawn, moved and measured out anew: a corner is as far along the one as along the other
    where = [w[[round(c / (len(s) - 1) * (len(w) - 1)) for c in corners(s)]] for s, w in zip(drawn, was)]
    cur = grow(unfold(apart(trim(tame(cur, was, where, D, cap), D), trim(was, D), where, D, cap), was, where), mask, D, cap)
    # KanjiVG names some hooked uprights plain ones (示, 亦): an upright with a corner near its end is a hooked one
    ts = "".join("㇚" if k == "㇑" and len(c := corners(s)) and len(s) - c[-1] <= 16 else k for k, s in zip(ts, drawn))
    half = float(np.percentile(np.concatenate([at(D, s) for s in cur]), 75))   # ends and thin tips are under it
    cur, ts = orphans(settle(cur, D, cap), was, ts, D, cap)
    cur = reaim(cur, where, ts, D, cap)
    # an upright that got a hook is a hooked upright: its last few units turn back
    turned = lambda s: len(s) > 12 and float(np.degrees(turning(s, 3)[-8:].max())) > 60
    ts = "".join("㇚" if k == "㇑" and turned(s) else k for k, s in zip(ts, cur))
    cur = [ends(s, k, D, cap) for s, k in zip(reach(cur, ts, D, cap), ts)]
    d = [clean(s, w) for s, w in zip(cur, where)]
    after = [sample_path(p.replace(",", " "), 0.5) for p in d]
    return {"d": d, "t": ts, "w": round(2 * half, 1), "on": round(min(float((at(D, s) > 0).mean()) for s in after), 2),
            "b": [[round(float(v), 1) for v in (*s.min(axis=0), *s.max(axis=0))] for s in after]}


FONT = None


def _init(path):
    global FONT
    FONT = Font(path)


def _work(args):
    ch, (ds, ts) = args
    return ch, one(FONT, ch, ds, ts)


def lay_all(font_path, drawings):
    """Every drawing {character: (its KanjiVG paths, their kinds)} laid on the typeface; a character it has no glyph for is left out."""
    with Pool(initializer=_init, initargs=(font_path,)) as pool:
        got = dict(pool.imap_unordered(_work, sorted(drawings.items()), chunksize=8))
    return {ch: got[ch] for ch in sorted(got) if got[ch]}


if __name__ == "__main__":
    import gzip
    import xml.etree.ElementTree as ET
    raw = Path(__file__).resolve().parent.parent / "data" / "raw"
    want, ds = set(sys.argv[1]), {}
    KVG = "{http://kanjivg.tagaini.net}"
    for k in ET.parse(gzip.open(raw / "kanjivg-20260714.xml.gz")).getroot().iter("kanji"):
        ch = chr(int(k.get("id").split("_")[1].split("-")[0], 16))
        if ch in want and "-" not in k.get("id"):
            ps = sorted(k.iter("path"), key=lambda p: int(p.get("id").rsplit("-s", 1)[1]))
            ds[ch] = ([p.get("d") for p in ps], "".join((p.get(KVG + "type") or "㇐")[0] for p in ps))
    Path(sys.argv[2]).write_text(json.dumps(lay_all(raw / "fonts" / "KleeOne.ttf", ds), ensure_ascii=False))
