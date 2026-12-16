/** Shared by new kanji and typed vocabulary. Higher target = easier questions.
 * At target 0.5 the score is frequency^frequencyPower × (4p(1-p))^focus.
 * A higher focus favours questions closer to the target. No probability cut-off. */
export const difficulty = {
  target: 0.5,
  focus: 2,
  frequencyPower: 0.5,
  priorAttempts: 3,
  restReviews: 6,     // let other words appear before repeating a spelling
  skipBeforeReset: 0.9, // defer older cards above this probability in mixed practice
}

/** Log score relative to a question at the target. Taking both logs directly
 * keeps even the far tails of the kanji model distinguishable. */
export function challenge(logP: number, logMiss: number) {
  const { target, focus } = difficulty
  return 2 * focus * (target * (logP - Math.log(target)) + (1 - target) * (logMiss - Math.log1p(-target)))
}

export const usefulness = (perMillion: number) => difficulty.frequencyPower * Math.log(perMillion + 1e-3)

export const BREADTH: { label: string; tau: number }[] = [
  { label: 'closest fit first', tau: 0 },
  { label: 'a little more varied', tau: 0.25 },
  { label: 'varied', tau: 0.5 },
  { label: 'very varied', tau: 1 },
]

/** The recall lost at which a card's turn comes, and how sharply it is put off before that. */
export const Q_ASK = 0.07
export const DELTA = 0.01
/** A card is not asked at all until this much of its recall is lost. Being put off is a factor, e^(−q̂/δ) at the
 * least, and a card written a thousand times more often than anything new still won with it: someone who knew every
 * kanji shown was asked 俺 again and again, each right answer at full recall changing nothing. When the queue is empty,
 * ask() in scheduler.ts switches to extra practice. */
export const Q_MIN = 0.01
/** A card missed again and again is asked at longer and longer waits: its weight is divided by (1 + missed for / time
 * since it was asked)^SPACING, so the next wait is of the order of the time it has been missed for, and the waits grow
 * about as 1, 2, 4, 8 … with no steps set. Asked every minute, a reading missed was right 40% of the time, then 32%,
 * then 20%: the minute's drill taught nothing, and took the place of every new kanji. */
export const SPACING = 2

/** At the target difficulty, the same base weight as a due review. */
export const lnNew = (f: number) => usefulness(f * 1e6)
/** ln of the weight of a card of use f whose recall has fallen by q. */
export const lnCard = (f: number, q: number, delta = DELTA, at = Q_ASK) => lnNew(f) - Math.max(0, at - q) / delta + Math.log(1 + Math.max(0, q - at))
