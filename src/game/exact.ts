/**
 * Sines and powers that come out the same everywhere, to the last bit. The
 * browser's own may differ from one engine to the next, and a run has to play
 * out on the server just as it did on the phone it was played on. Only
 * additions and multiplications here: those are the same on every machine.
 */

const TAU = Math.PI * 2
const LN2 = 0.6931471805599453

export function sin(x: number): number {
  let a = x - TAU * Math.round(x / TAU)
  if (a > Math.PI / 2) a = Math.PI - a
  else if (a < -Math.PI / 2) a = -Math.PI - a
  const q = a * a
  let sum = 1
  for (let n = 19; n >= 3; n -= 2) sum = 1 - (sum * q) / (n * (n - 1))
  return a * sum
}
export const cos = (x: number): number => sin(x + Math.PI / 2)

export function exp(x: number): number {
  if (x < -700) return 0
  const n = Math.round(x / LN2)
  const r = x - n * LN2
  let sum = 1
  for (let k = 13; k >= 1; k--) sum = 1 + (sum * r) / k
  const by = n < 0 ? 0.5 : 2
  for (let k = n < 0 ? -n : n; k > 0; k--) sum *= by
  return sum
}

/** How many doublings make n. For powers of two. */
export function doublings(n: number): number {
  let k = 0
  for (let m = n; m > 1; m /= 2) k++
  return k
}
