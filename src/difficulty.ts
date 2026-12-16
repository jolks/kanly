/** Shared by new kanji and typed vocabulary. Higher target = easier questions.
 * At target 0.5 the score is frequency^frequencyPower × (4p(1-p))^focus.
 * A higher focus favours questions closer to the target. No probability cut-off. */
export const difficulty = {
  target: 0.5,
  focus: 2,
  frequencyPower: 0.5,
  priorAttempts: 3,
}

/** Log score relative to a question at the target. Taking both logs directly
 * keeps even the far tails of the kanji model distinguishable. */
export function challenge(logP: number, logMiss: number) {
  const { target, focus } = difficulty
  return 2 * focus * (target * (logP - Math.log(target)) + (1 - target) * (logMiss - Math.log1p(-target)))
}

export const usefulness = (perMillion: number) => difficulty.frequencyPower * Math.log(perMillion + 1e-3)
