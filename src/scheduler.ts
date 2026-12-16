import { COMP, KANJI, POS, type Tree, type Word } from './data'
import { Q_MIN, SPACING, challenge, difficulty, lnCard, lnNew, usefulness } from './difficulty'
import { BEGINNER, lam, levelOf, logPhi, mu, pKnown, pOf, temp } from './levels'
import { held, missedFor, type Kind, type Store } from './srs'
import { eligibleWords, wordPredictor } from './words'

/** One selection per question. Keep the chosen spelling and prediction until grading. */
type Question =
  | { kind: 'new' | 'review'; el: string }
  | { kind: 'words'; el: string; word: Word; predicted: number }

/** Fixed noise per kanji, the same every visit, so the upcoming list does not jump around. */
const gumbel = (el: string, seed: number) => {
  let h = 2166136261 ^ seed
  for (const c of el) h = Math.imul(h ^ c.codePointAt(0)!, 16777619)
  const u = ((h >>> 0) + 0.5) / 2 ** 32
  return -Math.log(-Math.log(u))
}

const walk = (t: Tree, out: Set<string>) => { out.add(t.el); t.kids.forEach(k => walk(k, out)) }

/** The use of reading an item: a kanji's share of the kanji in text; for a part, that of the most written kanji it is in. */
const use = (el: string) => KANJI[el]?.freq ?? Math.max(0, ...(COMP[el]?.usedIn ?? []).map(c => KANJI[c]?.freq ?? 0))

/** What to ask now: a card (seen: true) or the next new item. `of` narrows the choice, the weights unchanged:
 * no new items (fresh: false), or only the cards `card` lets through. */
export function next(s: Store, now: number, tau = s.tau ?? 0, of: { fresh?: boolean; card?: (id: string) => boolean } = {}): { el: string; seen: boolean } | undefined {
  const { els, w } = of.fresh === false ? { els: [], w: -Infinity } : fresh(s, tau, 1)
  let best = '', top = -Infinity
  for (const c of Object.values(s.cards)) {
    // the noise changes with every answer, or the same card would be favoured for good
    const q = 1 - held(c, now, s.care)
    if (q < Q_MIN || (of.card && !of.card(c.id))) continue
    const v = lnCard(use(c.id), q) - SPACING * Math.log(1 + missedFor(c) / Math.max(1, now - c.m.t)) + tau * gumbel(c.id, (s.seed ?? 0) + c.reps + 1)
    if (v > top) { top = v; best = c.id }
  }
  if (best && (top > w || !els.length)) return { el: best, seen: true }
  return els.length ? { el: els[0], seen: false } : undefined
}

/** The next few items to learn: a kanji, preceded by the parts it needs that are likely new. */
export const upcoming = (s: Store, tau: number, n = 9): string[] => fresh(s, tau, n).els

/** The same, with the weight of the first kanji among them (−∞ when there is nothing left to learn). */
function fresh(s: Store, tau: number, n: number): { els: string[]; w: number } {
  const m = mu(s), t = temp(s), l = lam(s)
  const seen = new Set(Object.keys(s.cards))
  const shapes = new Set<string>()
  seen.forEach(id => KANJI[id] ? walk(KANJI[id].tree, shapes) : shapes.add(id))
  const known = (el: string) => shapes.has(el) || pKnown(el, m, t, l) >= 0.5
  const out: string[] = []
  // Adding a prerequisite changes eligibility but never changes the remaining scores.
  const ranked: { el: string; score: number }[] = []
  for (const [el, k] of Object.entries(KANJI)) {
    if (seen.has(el)) continue
    const z = (m - levelOf(el, l)) / t
    const fit = m <= 0 ? 0 : challenge(logPhi(z), logPhi(-z))
    const score = lnNew(k.freq) + fit + tau * gumbel(el, s.seed ?? 0)
    if (n === 1) {
      if (!ranked.length || score > ranked[0].score) ranked[0] = { el, score }
    } else ranked.push({ el, score })
  }
  if (n > 1) ranked.sort((a, b) => b.score - a.score)
  for (const { el: best } of ranked) {
    if (out.length >= n) break
    if (seen.has(best)) continue
    const parts = new Set<string>()
    walk(KANJI[best].tree, parts)
    // a part that is not a kanji gets its own card only for beginners, and only if it recurs: 卜 (上 外 占 …)
    const need = [...parts].filter(el => el !== best && POS.has(el) && !seen.has(el) && !known(el) && (KANJI[el] || (m <= BEGINNER && (COMP[el]?.usedIn.length ?? 0) >= 2)))
      .sort((a, b) => POS.get(a)! - POS.get(b)!)
    for (const el of [...need, best]) { out.push(el); seen.add(el) }
    walk(KANJI[best].tree, shapes)
  }
  return { els: out.slice(0, n), w: ranked[0]?.score ?? -Infinity }
}

export function reviewWord(s: Store, id: string) {
  const predict = wordPredictor(s)
  const since = s.log.at(-difficulty.restReviews)?.t ?? -Infinity
  let best: { word: Word; predicted: number } | undefined
  let top = -Infinity, oldest = Infinity
  for (const word of eligibleWords(s, id)) {
    // A word outside the rest window always wins over a recent one.
    // If all are recent, return the least recently practised.
    const last = s.vocabulary?.[word.w]?.last
    const recent = last !== undefined && last >= since ? last : -Infinity
    if (recent > oldest) continue
    const predicted = predict(word)
    const score = usefulness(word.f) + challenge(Math.log(predicted), Math.log1p(-predicted))
    if (recent < oldest || score > top) {
      best = { word, predicted }
      top = score
      oldest = recent
    }
  }
  return best
}

/** The kinds of question, each asked unless turned off on the learn screen (Store.off). */
export const KINDS: Kind[] = ['new', 'review', 'words']
export const asks = (s: Store, k: Kind) => !s.off?.includes(k)

/** What to ask now and how, among the kinds left on: the item of the largest weight (next) of those.
 * Without words every card is asked by itself, whatever its memory; without review only the cards that have a word
 * to be asked by come up. */
export function ask(s: Store, now: number): Question | undefined {
  const review = asks(s, 'review'), words = asks(s, 'words')
  const eligible = (id: string) => review || (words && !eligibleWords(s, id).next().done)
  const fresh = asks(s, 'new')
  // An old beginner backlog can outrank almost every advanced question. Leave those
  // cards available in review-only practice and when new material runs out.
  const due = (id: string) => {
    if (fresh && s.placement && s.cards[id].m.t < s.placement.at && pOf(s, id) > difficulty.skipBeforeReset) return false
    return eligible(id)
  }
  let hit = next(s, now, s.tau ?? 0, { fresh, card: due })
  // Out of unseen items and nothing due. Keep practising the least recently asked eligible card.
  if (!hit && (review || words)) {
    const oldest = Object.values(s.cards).sort((a, b) => a.m.t - b.m.t).find(c => eligible(c.id))
    if (oldest) hit = { el: oldest.id, seen: true }
  }
  if (!hit) return
  const { el } = hit
  if (!hit.seen) return { el, kind: 'new' }
  if (words) {
    const pick = reviewWord(s, el)
    if (pick) return { el, kind: 'words', ...pick }
  }
  return { el, kind: 'review' }
}
