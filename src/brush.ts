/** A stroke as a schoolbook face (Klee One) shows it: one width along nearly all of it, and what the brush did only at
 * its two ends. The line through its middle is written by hand on Klee One's glyph (scripts/hand), with its
 * kind (㇐ ㇑ ㇒ ㇏ ㇔ ㇚ …) and the width Klee One gives that kanji. Where the brush lands the
 * stroke is cut slanted, which says where it starts; where it stops (㇐ ㇑) the end is full and round; where it is lifted
 * the end thins, never to a hair: a hook (㇚ ㇆ ㇟) from its turn, a sweep (㇒ ㇀ ㇇) over its last part, of one length
 * for a long stroke and a short one; the right sweep (㇏) fills a little before it ends; a dot (㇔) grows as it is
 * pressed. Nothing is wider where it lands or stops: a width that changed all along made a caricature of 大 and 予. */


const HOOKED = '㇚㇆㇟㇁㇂㇃㇈㇉㇖㇙㇞㇡', SWEPT = '㇒㇓㇀㇇', SLANTED = '㇒㇓㇏㇔'
const STEP = 1.2
/** The start is cut at most this far from square, towards the line from upper left to lower right, and its two corners
 * are rounded with this share of half the width. */
const CUT = 32 * Math.PI / 180, CORNER = 0.4
/** A sweep thins over this much of it at most, in units, and to this share of its width. */
const THIN = 0.55
const LEVEL = 0.84, UPRIGHT = 0.96
/** The corner's shape takes the outer edge over this many half-widths either side of the corner. */
const REACH = 2
/** Shares of the width and of half the width at hooks, legs and corners, named where they are used. */
const K = [1.05, 0.24, 0.55, 0.026, 1.27, 0.99, 1.16, 0.72, 1.11, 0.7, 0.15, 0.8, 1, 0.14, 0.11, 0.54, 0.23, 0.01, 1.16, 0.35, 0.95, 0, 0.24, 1.57, 0.97, 0.03, 0.1, 1.62]
/** The corners, each a closed curve through eight points given in the directions of the two legs that meet there
 * (along the leg that arrives, along the leg that leaves), in half-widths: the shoulder, then the heel of a hook. */
const C = [-1.44, 1.03, -0.3, 0.99, 0.38, 0.78, -0.46, 0.96, 0.34, 1.24, 1.27, 1.07, -1.08, 1.05, -0.22, 0.98, 0.32, 0.76, -0.41, 0.83, 0, 1.12, 1.18, 1.17, -1, 1, 0, 1, 0.5, 0.87, -0.5, 0.87, 0, 1, 1, 1]
const ease = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t) }
const mix = (a: number, b: number, x: number) => a + (b - a) * ease(x)
const line = (a: number, b: number, x: number) => a + (b - a) * Math.max(0, Math.min(1, x))

type P = [x: number, y: number, at: number]
type XY = [number, number]

/** Where the last run of a stroke starts: back from the tip for as long as the stroke points the way the tip does. */
function lastRun(p: P[]): number {
  const n = p.length - 1, k = 2
  const dir = (i: number) => { const j = Math.max(k, Math.min(n, i)); return Math.atan2(p[j][1] - p[j - k][1], p[j][0] - p[j - k][0]) }
  const tip = dir(n)
  let i = n
  for (; i > k; i--) {
    let d = Math.abs(dir(i) - tip)
    if (d > Math.PI) d = 2 * Math.PI - d
    if (d > 1.3) break
  }
  return p[i][2]
}

// The shares below are Klee One's own, measured across its ink along the strokes of 大 人 本 化 予 中 万 道, and are
// by the distance from the stroke's start and from its tip, in units: a long sweep and a short one thin alike.
/** The tip of a lifted stroke, e units from its end: it closes over its last two units, never to a hair. */
const tip = (e: number, at2: number) => e < 2 ? line(0.53, at2, e / 2) : 9
/** A run lifted after a turn (a hook, the leg of ㇇), s units into it and e from its tip: it sets off no heavier than
 * the leg before it, fills, and thins over its last twenty units. */
const leg = (s: number, e: number, full = K[0]) => Math.min(1 + K[1] * s, full, K[2] + K[3] * e)
/** A value read off a table of [place, value] pairs in rising order of place, straight between each two. */
const read = (table: number[][], x: number) => {
  if (x <= table[0][0]) return table[0][1]
  for (let i = 1; i < table.length; i++) if (x <= table[i][0]) { const [a, va] = table[i - 1], [b, vb] = table[i]; return va + (vb - va) * (x - a) / (b - a) }
  return table[table.length - 1][1]
}
/** The width of a lifted sweep (㇒) by the distance from its tip, as a share of the glyph's width: it thins all the
 * way, fast over its last four units. The same in a long sweep and a short one (大 人 化 万 本). */
const TAIL = [[0, 0.19], [1, 0.38], [2, 0.44], [3, 0.54], [4, 0.54], [8, 0.61], [16, 0.72], [24, 0.78], [32, 0.87], [54, 0.97], [96, 1.06]]
/** The width of the right sweep (㇏) by the distance from its end: it fills over its last forty units. */
const FILL = [[0, 0.97], [4, 1.15], [8, 1.09], [16, 1.05], [24, 0.94], [32, 0.9], [40, 0.8]]
/** Where a short sweep that will be stopped lands, by the distance from its start. */
const HEAD = [[0, 1.59], [2, 1.29], [4, 1.08], [6, 1.18], [8, 1.04]]
/** A dot by the distance from its start: it fills fast, then slowly. */
const DOT = [[0, 0.6], [2, 0.82], [4, 0.98], [8, 0.98], [12, 1.06]]
/** A sweep (㇒). Lifted: the tail above, and a little more where the brush lands, over ten units, unless it sets off
 * from inside another stroke. Stopped on another stroke (the right half of 化, the right dot of 道): heavy where it
 * lands, then thinner in a straight line to where it stops, at three quarters of the width; lighter all along if
 * it also sets off from inside a stroke. */
const sweep = (s: number, e: number, stop: boolean, joined: boolean) =>
  stop ? (joined ? line(K[6], K[7], s / (s + e)) : s < 8 ? read(HEAD, s) : line(K[8], K[9], (s - 8) / Math.max(1, s + e - 8)))
    : read(TAIL, e) + (joined ? K[21] - K[26] * Math.max(0, 1 - s / (10 * K[27])) : K[10] * Math.max(0, 1 - s / 10))

/** How wide the stroke is at each point along it, as a share of its width. stop: it ends on another stroke, where the
 * brush was stopped, not lifted, so it does not thin. joined: it sets off from inside another stroke. */
function widths(kind: string, p: P[], len: number, stop: boolean, joined: boolean): (at: number) => number {
  // a dot is pressed a little more just before it is lifted; one that runs into another stroke is not
  if (kind === '㇔') return at => stop ? Math.min(0.9, read(DOT, at)) : read(DOT, at) + 0.06 * Math.max(0, Math.min(1, 1 - (len - at - 4) / 8))
  if (HOOKED.includes(kind)) {
    // a hook is its last run, a few units at least; a stroke with no turn in it has none
    const hook = Math.max(Math.min(lastRun(p), len - 4.5), len - 30)
    // the hook to the left of an upright (㇚ ㇆) sets off fuller than the hook up from a level stroke (㇟)
    const full = '㇚㇆'.includes(kind) ? K[4] : K[0]
    return hook < len * 0.2 ? () => 1 : at => at < hook ? 1 : leg(at - hook, len - at, full)
  }
  if (kind === '㇀') { const from = len * 0.25; return at => line(1.08, THIN, (at - from) / (len - from)) }
  if (SWEPT.includes(kind)) {
    // after a turn (㇇) it is the last run that is lifted
    const run = lastRun(p)
    if (run > len * 0.15) return at => at < run ? 1 : stop ? 1 : leg(at - run, len - at, K[5])
    return at => sweep(at, len - at, stop, joined)
  }
  // the right sweep starts lighter (from inside another stroke) or with a head (the foot of 辶), and fills to its end
  if (kind === '㇏') return at => joined ? Math.max(K[11] + 0.003 * at, read(FILL, len - at)) : Math.max(K[12], read(FILL, len - at)) + K[13] * Math.max(0, 1 - at / 14)
  // the turning stroke of 辶 lands heavy and thins to its first turn
  if (kind === '㇋') return at => 1 + K[22] * Math.max(0, 1 - at / (10 * K[23]))
  return () => 1
}

// a disc is a curve through sixteen points: WebKit draws half-circle arcs this small with bumps
const ROUND = Array.from({ length: 16 }, (_, i) => [Math.cos(Math.PI - i * Math.PI / 8), Math.sin(Math.PI - i * Math.PI / 8)])
const made = new Map<string, string>()
let ruler: SVGPathElement | undefined
// to a hundredth: at a tenth the edge of a slanted stroke shows steps
const f = (x: number) => x.toFixed(2)

/** A closed outline through the points given, as one smooth curve: between each two points a curve that leaves and
 * arrives along the line through their neighbours, its bend points a third of the way in, so that it never overshoots
 * where the points lie close. Wound one way whichever way the points were given: outlines that overlap (the legs of a
 * stroke with a corner) fill as one shape only if all are wound the same way. */
function smooth(pts: XY[], sharp?: Set<XY>): string {
  let q = pts.filter(([x, y], i) => { const [a, b] = pts[(i + pts.length - 1) % pts.length]; return Math.hypot(x - a, y - b) > 0.02 })
  let area = 0
  q.forEach(([x, y], i) => { const [x2, y2] = q[(i + 1) % q.length]; area += x * y2 - x2 * y })
  if (area < 0) q = q.reverse()
  const k = q.length, at = (i: number) => q[(i + k) % k]
  const dir = (a: XY, b: XY): XY => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l] }
  const leave = q.map((c, i) => sharp?.has(c) ? dir(c, at(i + 1)) : dir(at(i - 1), at(i + 1)))
  const arrive = q.map((c, i) => sharp?.has(c) ? dir(at(i - 1), c) : dir(at(i - 1), at(i + 1)))
  let out = 'M' + f(q[0][0]) + ',' + f(q[0][1])
  for (let i = 0; i < k; i++) {
    const [x, y] = q[i], [x2, y2] = at(i + 1), h = Math.hypot(x2 - x, y2 - y) / 3, [ux, uy] = leave[i], [vx, vy] = arrive[(i + 1) % k]
    out += 'C' + f(x + ux * h) + ',' + f(y + uy * h) + ' ' + f(x2 - vx * h) + ',' + f(y2 - vy * h) + ' ' + f(x2) + ',' + f(y2)
  }
  return out + 'Z'
}
/** Where two lines of points cross: the last piece of a and the first of b that do, and the point. */
function cross(a: XY[], b: XY[]): [number, number, XY] | undefined {
  for (let i = a.length - 2; i >= 0; i--) for (let j = 0; j + 1 < b.length; j++) {
    const [x1, y1] = a[i], [x2, y2] = a[i + 1], [x3, y3] = b[j], [x4, y4] = b[j + 1]
    const d = (x2 - x1) * (y4 - y3) - (y2 - y1) * (x4 - x3)
    if (Math.abs(d) < 1e-9) continue
    const t = ((x3 - x1) * (y4 - y3) - (y3 - y1) * (x4 - x3)) / d, u = ((x3 - x1) * (y2 - y1) - (y3 - y1) * (x2 - x1)) / d
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return [i, j, [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t]]
  }
}
const disc = (x: number, y: number, r: number) => smooth(ROUND.map(([c, s]) => [x + c * r, y + s * r]))

/** The stroke's outline as a filled path. A stroke with no sharp corner is one closed curve: its left edge, the shape
 * of its end, its right edge back, the shape of its start. The two edges lie half the width from the middle line, to
 * either side, at each point along it; the shape of an end is laid along the middle line too, so that it bends as the
 * stroke does and its edges run on from the stroke's with no step. A stroke with sharp corners (㇕ ㇆ ㇋) is one such
 * curve for each leg, round where it meets the corner, and a disc on each corner. An end inside another stroke is
 * round. */
export function outline(d: string, kind: string, width: number, mark = ' '): string {
  // where the brush turns back on itself (the corners of 糸, the foot of 食) it is pressed anew, and the line says
  // where: it stops at the corner and starts again (M) behind it. What follows is a stroke of its own, with a head:
  // level after the turn of 糸, rising and lifted in the foot of 食
  const runs = d.split(/(?=M)/).filter(q => q.trim())
  if (runs.length > 1) {
    const ends = '|+HV'.includes(mark), first = ends ? mark : mark === '^' ? '+' : mark === 'v' ? 'V' : mark === 'h' ? 'H' : '|'
    return runs.map((q, i) => one(q, i === 0 ? kind : kind === '㇙' ? '㇀' : '㇐', width, i === 0 ? first : i + 1 < runs.length || ends ? 'A' : 'a')).join('')
  }
  return one(d, kind, width, mark)
}
function one(d: string, kind: string, width: number, mark: string): string {
  const anew = mark === 'a' || mark === 'A'
  const stop = mark === '|' || mark === '+' || mark === 'H' || mark === 'V' || mark === 'A', shown = mark === 'v' || mark === 'V', joined = mark === '^' || mark === '+' || shown, met = mark === 'h' || mark === 'H'
  const key = kind + width + mark + d
  const had = made.get(key)
  if (had) return had
  ruler ??= document.createElementNS('http://www.w3.org/2000/svg', 'path')
  ruler.setAttribute('d', d)
  const len = ruler.getTotalLength()
  const pt = (at: number): XY => { const q = ruler!.getPointAtLength(Math.max(0, Math.min(len, at))); return [q.x, q.y] }
  const m = Math.max(3, Math.ceil(len / STEP))
  const p: P[] = Array.from({ length: m + 1 }, (_, i) => { const at = len * i / m; return [...pt(at), at] })
  const w = widths(kind, p, len, stop, joined)
  // a level stroke is thinner than an upright one, as in Klee One (measured on 300 kanji: 0.86 and 0.96 of the
  // glyph's stroke width): the width follows the way the stroke goes at each point. The widths of a slanted stroke
  // (a sweep, a dot) are measured as shares of the glyph's width outright
  const lean = p.map((q, i) => { const a = p[Math.max(0, i - 1)], b = p[Math.min(m, i + 1)]; if (SLANTED.includes(kind)) return 1; const s = Math.abs(b[1] - a[1]) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1), lv = kind === '㇟' ? K[24] : LEVEL; return (lv + (UPRIGHT - lv) * s) * (kind === '㇆' ? 1 + K[25] * s : 1) })
  const r = p.map((q, i) => Math.max(0.15, width * lean[i] * w(q[2]) / 2))
  // where along the line each sharp corner is
  const turns = corners(d), cut = [0]
  for (const [cx, cy] of turns) {
    const far = (at: number) => { const [x, y] = pt(at); return Math.hypot(x - cx, y - cy) }
    let c = 0
    p.forEach((q, i) => { if (far(q[2]) < far(p[c][2])) c = i })
    let at = p[c][2]
    for (let a = p[c][2] - STEP; a <= p[c][2] + STEP; a += 0.02) if (far(a) < far(at)) at = a
    cut.push(Math.max(0, Math.min(len, at)))
    // after a sharp corner the stroke is no wider than before it, and widens from there by a quarter of the way gone:
    // a leg that sets off heavier than the leg before it would stand out of the corner as a bump
    const before = r[Math.max(0, c - 2)]
    for (let i = Math.max(0, c - 1); i <= m; i++) r[i] = Math.min(r[i], before + Math.max(0, p[i][2] - at) * 0.25)
    // where a level stroke turns back on itself (予) the leg sets off heavier, over twelve units
    const [, , ux, uy, vx, vy] = turns[cut.length - 2]
    if (shoulder(turns[cut.length - 2])) for (let i = c; i <= m; i++) if (p[i][2] > at) r[i] *= 1 + K[14] * Math.max(0, -(ux * vx + uy * vy)) / 0.7 * Math.max(0, 1 - (p[i][2] - at) / 12)
  }
  cut.push(len)
  /** Half the width at a place along the line. */
  const wide = (at: number) => { const x = Math.max(0, Math.min(m, at / len * m)), i = Math.min(m - 1, Math.floor(x)); return r[i] + (r[i + 1] - r[i]) * (x - i) }
  let out = ''
  const legs: { k: number, left: XY[], right: XY[], start: XY[], end: XY[], Rs: number, Re: number }[] = []
  for (let k = 0; k + 1 < cut.length; k++) {
    const a = cut[k], b = cut[k + 1], L = b - a
    if (L < 0.1) continue
    // half the width in this leg: by the leg's own points, not the next leg's, which may be wider
    const lo = a > 0 ? Math.ceil(a / len * m + 1e-6) * len / m : 0, hi = b < len ? Math.floor(b / len * m - 1e-6) * len / m : len
    const R = (at: number) => wide(lo <= hi ? Math.max(lo, Math.min(hi, at)) : at)
    /** The way the stroke goes at a place in this leg, by the leg alone: at a corner, the way of the leg itself. */
    const way = (at: number): XY => { const [x, y] = pt(Math.max(a, at - 0.3)), [x2, y2] = pt(Math.min(b, at + 0.3)), l = Math.hypot(x2 - x, y2 - y) || 1; return [(x2 - x) / l, (y2 - y) / l] }
    const upright = (at: number) => Math.abs(way(at)[1]) > Math.abs(way(at)[0])
    // each end that is not inside another stroke, nor a corner, has the shape Klee One gives an end of its kind
    const S = k > 0 ? '' : anew ? 'S-anew' : len <= 6 || (joined && !shown) ? '' : shown ? 'S-from' : kind === '㇔' ? 'S-dot' : kind === '㇏' ? 'S-na' : kind === '㇀' ? '' : '㇒㇓'.includes(kind) ? (stop ? 'S-flick' : 'S-sweep') : upright(0) ? (met ? 'S-box' : 'S-up') : 'S-level'
    const E = k + 2 < cut.length || stop || len <= 6 ? '' : kind === '㇔' ? 'E-dot' : kind === '㇏' ? 'E-na' : HOOKED.includes(kind) ? 'E-hook' : SWEPT.includes(kind) ? 'E-sweep' : upright(len) ? 'E-up' : 'E-level'
    // where the shapes join the leg, s0 and s1, and half the width there: a shape reaches so many half-widths in.
    // In a leg too short for both they are squeezed along it
    const rs = S ? SHAPES[S][0][0] : 0, re = E ? -SHAPES[E][0][0] : 0
    let s0 = a, s1 = b, Rs = R(a), Re = R(b), sq = 1
    const fit = () => { for (let i = 0; i < 3; i++) { s0 = a + rs * Rs * sq; Rs = R(s0); s1 = b - re * Re * sq; Re = R(s1) } }
    fit()
    if (rs * Rs + re * Re > L - 0.5) { sq = Math.max(0.1, (L - 0.5) / (rs * Rs + re * Re)); fit() }
    /** A point of an end's shape, x along the line from where the leg ends (on, straight, beyond it), y across. */
    const lay = (from: number, x: number, y: number, rad: number): XY => {
      const at = from + x * rad * sq, on = Math.max(a, Math.min(b, at)), [tx, ty] = way(on), [bx, by] = pt(on)
      return [bx + tx * (at - on) - ty * y * rad, by + ty * (at - on) + tx * y * rad]
    }
    const round = (from: number, rad: number, back: boolean, far: number) => Array.from({ length: 7 }, (_, i): XY => { const t = (back ? 1 : -1) * (Math.PI / 2 - (i + 1) * Math.PI / 8); return lay(from, (back ? -1 : 1) * Math.cos(t) * far / sq, Math.sin(t), rad) })
    // at a shoulder (below) a leg goes less far past the corner: the shoulder is the corner's shape, not the legs' ends
    const cnt = Math.max(1, Math.ceil((s1 - s0) / STEP)), left: XY[] = [], right: XY[] = []
    for (let i = 0; i <= cnt; i++) {
      const at = s0 + (s1 - s0) * i / cnt, rad = R(at)
      left.push(lay(at, 0, -1, rad)); right.push(lay(at, 0, 1, rad))
    }
    // inside a turn tighter than half the width an edge would go back on itself: those points are left out
    const fore = (e: XY[]) => e.filter((q, i) => { if (i === 0 || i === cnt) return true; const [tx, ty] = way(s0 + (s1 - s0) * i / cnt); return (e[i + 1][0] - q[0]) * tx + (e[i + 1][1] - q[1]) * ty > 0 && (q[0] - e[i - 1][0]) * tx + (q[1] - e[i - 1][1]) * ty > 0 })
    const end = E ? shape(E).slice(1, -1).map(([x, y]) => lay(b, x, y, Re)) : k + 2 < cut.length ? [] : round(b, Re, false, 1)
    const start = S ? shape(S).slice(1, -1).reverse().map(([x, y]) => lay(a, x, y, Rs)) : k > 0 ? [] : round(a, Rs, true, 1)
    legs.push({ k, left: fore(left), right: fore(right), start, end, Rs, Re })
  }
  // the legs are joined into one outline. At a corner the edge inside the turn is the two legs' edges up to where they
  // cross, a sharp point; the edge outside it is the corner's shape, laid by the two legs: three points by the leg that
  // arrives (along it from the corner, and out of the turn, in its half-widths), three by the leg that leaves
  if (legs.length) {
    const sharp = new Set<XY>(), accL: XY[] = [], accR: XY[] = []
    let curL = legs[0].left, curR = legs[0].right
    for (let n = 1; n < legs.length; n++) {
      const turn = turns[legs[n].k - 1], [x, y, ux, uy, vx, vy] = turn, side = Math.sign(ux * vy - uy * vx) || 1
      const o = shoulder(turn) ? 0 : HOOKED.includes(kind) && n === legs.length - 1 ? 12 : 24
      const ri = legs[n - 1].Re, ro = legs[n].Rs, nux = side * uy, nuy = -side * ux, nvx = side * vy, nvy = -side * vx
      const pts: XY[] = [0, 1, 2, 3, 4, 5].map(i => { const a = C[o + 2 * i], b = C[o + 2 * i + 1]; return i < 3 ? [x + (a * ux + b * nux) * ri, y + (a * uy + b * nuy) * ri] : [x + (a * vx + b * nvx) * ro, y + (a * vy + b * nvy) * ro] })
      let [outA, inA] = side > 0 ? [curL, curR] : [curR, curL], [outB, inB] = side > 0 ? [legs[n].left, legs[n].right] : [legs[n].right, legs[n].left]
      outA = outA.filter(q => (q[0] - x) * ux + (q[1] - y) * uy < -REACH * ri)
      outB = outB.filter(q => (q[0] - x) * vx + (q[1] - y) * vy > REACH * ro)
      const c = cross(inA, inB)
      let mid: XY[] = []
      if (c) { inA = inA.slice(0, c[0] + 1); inB = inB.slice(c[1] + 1); sharp.add(c[2]); mid = [c[2]] }
      if (side > 0) { accL.push(...outA, ...pts); accR.push(...inA, ...mid); curL = outB; curR = inB }
      else { accR.push(...outA, ...pts); accL.push(...inA, ...mid); curR = outB; curL = inB }
    }
    accL.push(...curL); accR.push(...curR)
    out += smooth([...accL, ...legs[legs.length - 1].end, ...accR.reverse(), ...legs[0].start], sharp)
  }
  made.set(key, out)
  return out
}

/** A corner where a stroke going level, left to right, turns down (㇕ ㇆ ㇇, the first turn of ㇋). */
const shoulder = ([, , ux, uy, , vy]: number[]) => ux > 0.7 && vy > 0.5 && Math.abs(uy) < 0.5

/** The shape of each kind of free end, as Klee One has it: measured on the ends of the strokes of 大 人 本 化 予 中 万 道,
 * where the ends of one kind lie on one another whatever the kanji. Written in the stroke's own frame: the end of the
 * line (where the middle of the stroke leaves the ink) at the origin, x the way the stroke goes, y across it to the
 * right of that way, both in half-widths of the stroke where the shape joins it. A shape runs from the stroke's left
 * edge (y -1) round the end to its right edge (y 1): its first point, then curves (two bend points and an end). */
const SHAPES: Record<string, number[][]> = {
  // a level stroke lands with a beak up at the left, the face under it running down and forward
  'S-level': [[3, -1], [2.92, -1, 1.74, -1, 0.76, -1.18], [-0.16, -1.45, -0.17, -1.42, -0.26, -1.32], [-0.38, -1.18, -0.24, -0.82, -0.08, -0.43], [0.08, -0.02, 0.42, 0.42, 0.76, 0.68], [1.05, 0.9, 1.48, 1, 2.24, 1], [2.5, 1, 2.38, 1, 3, 1]],
  // a stroke that starts where the brush is pressed anew after a corner (糸 食)
  'S-anew': [[3, -1], [2.92, -1, 1.74, -1, 0.76, -1.18], [-0.16, -1.45, -0.17, -1.42, -0.26, -1.32], [-0.38, -1.18, -0.24, -0.82, -0.08, -0.43], [0.08, -0.02, 0.42, 0.42, 0.76, 0.68], [1.05, 0.9, 1.48, 1, 2.24, 1], [2.5, 1, 2.38, 1, 3, 1]],
  // an upright lands with a slanted top and a beak to its left
  'S-up': [[2.25, -1], [2.29, -1, 1.13, -1.05, 0.92, -0.98], [0.61, -0.9, 0.46, -0.8, 0.25, -0.38], [-0.03, 0.3, -0.04, 0.84, 0, 1.15], [0.07, 1.47, 0.24, 1.38, 0.44, 1.32], [1, 1.13, 1.29, 1, 2.25, 1]],
  // a stroke that sets off from under another with its head showing (the sweep under the bar of 首)
  'S-from': [[2.25, -1], [1.61, -1, 1.31, -1.19, 1.14, -1.08], [0.57, -0.74, 0.72, -0.64, 0.31, -0.38], [-0.25, 0.1, -0.18, 0.8, 0, 1.07], [0.05, 1.15, 0.12, 1.16, 0.26, 1.1], [0.7, 0.95, 0.95, 1, 2.25, 1]],
  // the left side of a box (中 口 日), where the stroke across its top sets off from this one's head: the head stands
  // out further up and to the left
  'S-box': [[2.25, -1], [2.01, -1, 0.95, -1.09, 0.74, -1], [0.51, -0.94, 0.44, -0.68, 0.25, -0.24], [-0.01, 0.38, -0.2, 0.94, -0.14, 1.25], [-0.09, 1.47, 0.02, 1.56, 0.6, 1.34], [0.84, 1.29, 1.33, 1, 2.25, 1]],
  // a sweep lands with a beak out to its left and its top falling away to the right
  'S-sweep': [[2.6, -1], [1.84, -1, 1.04, -1.08, 0.96, -1.06], [0.77, -1.04, 0.54, -0.92, 0.35, -0.58], [-0.01, 0.12, 0, 0.16, -0.12, 0.62], [-0.24, 1.27, -0.03, 1.31, 0.07, 1.3], [0.68, 1.2, 1.36, 1, 2.6, 1]],
  // a short sweep that will be stopped (the right half of 化, the right dot of 道) lands square, with a wing out to
  // its left and its right corner drawn in (read off Klee One's outline of the right dot of 道, point by point)
  'S-flick': [[2.6, -1], [1.2, -1, 2.16, -1.01, 1.08, -1.01], [0.46, -1.02, 0.38, -0.83, 0.27, -0.62], [0.17, -0.35, 0.01, 0, 0.03, 0.78], [0.01, 1.46, 0.3, 1.56, 0.38, 1.54], [0.6, 1.52, 0.74, 1.34, 1.3, 1.2], [1.66, 1.06, 2.44, 1, 2.6, 1]],
  'S-dot': [[2, -1], [1.9, -0.9, 0.6, -0.69, 0.49, -0.54], [0.31, -0.4, 0.26, -0.16, 0.26, 0.26], [0.29, 0.76, 0.38, 1, 0.78, 1.1], [0.84, 1.12, 1.14, 1.1, 2, 1]],
  'S-na': [[1.6, -1], [0.48, -1, 0.22, -0.86, 0.08, 0.22], [0.1, 0.7, 0.18, 0.87, 0.8, 1.02], [1.38, 1.04, 1.38, 1.05, 1.6, 1]],
  // a level stroke is pressed before it stops: it swells on top, then its end falls away to a nose at the bottom
  'E-level': [[-3.6, -1], [-3.6, -1, -2.26, -1.38, -1.91, -1.34], [-1.46, -1.3, -0.74, -0.85, -0.41, -0.45], [-0.13, -0.17, 0.04, 0.13, 0, 0.54], [-0.08, 0.91, -0.54, 1.02, -0.92, 1], [-1.92, 1, -2.42, 1, -3.6, 1]],
  // an upright stops with its nose at the right and a swelling at the left
  'E-up': [[-2.8, -1], [-2.14, -1, -2.24, -0.96, -0.6, -0.96], [-0.33, -0.94, 0.03, -0.74, -0.01, -0.36], [-0.09, 0.16, -0.25, 0.38, -0.54, 0.74], [-1.12, 1.42, -1.52, 1.23, -2.02, 1.15], [-2.03, 1.15, -2.79, 1, -2.8, 1]],
  // a lifted tip is round and lies to one side: the edge to the left of the way the stroke goes runs on straight
  // to it, the other comes in to meet it
  'E-sweep': [[-2.2, -1], [-2.1, -0.97, -1, -0.85, -0.58, -0.6], [-0.1, -0.32, -0.04, 0.02, -0.23, 0.28], [-0.44, 0.54, -0.66, 0.85, -2.2, 1]],
  'E-hook': [[-2.2, -1], [-1.6, -0.97, -0.98, -0.83, -0.58, -0.6], [-0.3, -0.44, -0.12, -0.18, -0.25, 0.12], [-0.38, 0.52, -1.34, 0.85, -2.2, 1]],
  // the right sweep ends in a slanted face: a round nose at the top, a tight corner at the bottom
  'E-na': [[-2, -1], [-2.02, -1, -0.68, -0.96, -0.23, -0.96], [0.37, -0.96, 0.4, -0.72, 0.38, -0.62], [0.32, -0.22, -0.1, 0.36, -0.34, 0.7], [-0.58, 0.99, -0.64, 0.98, -1.14, 1], [-1.82, 1.02, -1.6, 1, -2, 1]],
  'E-dot': [[-2, -1], [-1.38, -1, -1.14, -1, -0.72, -0.9], [-0.41, -0.82, 0, -0.6, -0.02, 0.12], [0, 0.92, -0.23, 1.03, -0.32, 1.07], [-0.8, 1.23, -1.46, 1, -2, 1]],
}
const shapes = new Map<string, XY[]>()
/** A shape as points close enough to read as its curves. */
function shape(name: string): XY[] {
  let pts = shapes.get(name)
  if (pts) return pts
  const [[x0, y0], ...curves] = SHAPES[name]
  pts = [[x0, y0]]
  let ax = x0, ay = y0
  for (const [bx, by, cx, cy, dx, dy] of curves) {
    for (let k = 1; k <= 10; k++) { const t = k / 10, u = 1 - t; pts.push([u * u * u * ax + 3 * u * u * t * bx + 3 * u * t * t * cx + t * t * t * dx, u * u * u * ay + 3 * u * u * t * by + 3 * u * t * t * cy + t * t * t * dy]) }
    ax = dx; ay = dy
  }
  shapes.set(name, pts)
  return pts
}

/** The sharp corners of a path of M, L and C with absolute points: where it turns by
 * more than 50°, and the way it was going there. */
function corners(d: string): [x: number, y: number, ux: number, uy: number, vx: number, vy: number][] {
  const out: [number, number, number, number, number, number][] = []
  let at: XY | undefined, from: XY | undefined  // the point reached, and the one the path came to it from
  for (const [, op, args] of d.matchAll(/([MLC])([^MLC]*)/g)) {
    const v = args.trim().split(/[ ,]+/).map(Number), q: XY[] = []
    for (let i = 0; i + 1 < v.length; i += 2) q.push([v[i], v[i + 1]])
    if (op === 'M') { at = q[0]; from = undefined; continue }
    if (!at) return []
    for (let i = 0; i < q.length; i += op === 'C' ? 3 : 1) {
      const to = q[i], end = op === 'C' ? q[i + 2] : q[i], back = op === 'C' ? q[i + 1] : at
      if (from) {
        const ax = at[0] - from[0], ay = at[1] - from[1], bx = to[0] - at[0], by = to[1] - at[1], la = Math.hypot(ax, ay) || 1, lb = Math.hypot(bx, by) || 1
        if ((ax * bx + ay * by) / la / lb < 0.64) out.push([at[0], at[1], ax / la, ay / la, bx / lb, by / lb])
      }
      from = back; at = end
    }
  }
  return out
}
