/** The pot as it was when the last slip showed. */
export interface PotMark {
  round: number
  sol: number
  at: number
}

const MIN_SOL = 0.0001
const EVERY_MS = 4_000

/**
 * What came into the pot since the last slip, when that is worth a new one.
 * Amounts that come in too soon or are too small wait for the next. A payout,
 * a new round and the first look only set the mark.
 */
export function potStep(before: PotMark | null, now: PotMark): { came: number | null; mark: PotMark } {
  if (!before || before.round !== now.round || now.sol < before.sol) return { came: null, mark: now }
  const came = now.sol - before.sol
  return came < MIN_SOL || now.at - before.at < EVERY_MS ? { came: null, mark: before } : { came, mark: now }
}
