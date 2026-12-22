/**
 * Live rounds sit on the wall clock: with 15-minute rounds they end at :00,
 * :15, :30 and :45 UTC, so anyone can tell when the next payout is due
 * without asking the server. Round 1 is the first round of the live token.
 */

export const roundMs = (roundMinutes: number) => roundMinutes * 60_000

/** Start of round 1: the round boundary at or before `now`. */
export function firstRoundStart(now: number, roundMinutes: number): number {
  const ms = roundMs(roundMinutes)
  return Math.floor(now / ms) * ms
}

/** The round counting down at `now` (1-based). */
export function roundAt(now: number, start: number, roundMinutes: number): number {
  return Math.max(1, Math.floor((now - start) / roundMs(roundMinutes)) + 1)
}

/** When round `n` ends and pays. */
export function roundEnd(n: number, start: number, roundMinutes: number): number {
  return start + n * roundMs(roundMinutes)
}

/** The newest round that has ended by `now`, or 0 if none has. */
export function lastEndedRound(now: number, start: number, roundMinutes: number): number {
  return Math.max(0, Math.floor((now - start) / roundMs(roundMinutes)))
}
