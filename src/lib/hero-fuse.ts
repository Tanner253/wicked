/** The homepage poster's fuse, in the poster's own units: from the stick's cap (0) up to where it was lit (1). */
type P = readonly [number, number]
const ROPE: readonly [P, P, P, P] = [
  [504, 466],
  [600, 270],
  [330, 90],
  [560, -190],
]

const between = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
const at = (n: number) => Math.round(n * 10) / 10

/** The rope that is left when a share `left` of the round is, and the point where it burns. */
export function ropeAt(left: number): { path: string; tip: P } {
  const t = Math.min(1, Math.max(0, left))
  const [a, b, c, d] = ROPE
  // De Casteljau: the first part of the curve is a curve of its own.
  const ab = between(a, b, t)
  const bc = between(b, c, t)
  const cd = between(c, d, t)
  const abc = between(ab, bc, t)
  const bcd = between(bc, cd, t)
  const tip = between(abc, bcd, t)
  const s = (p: P) => `${at(p[0])} ${at(p[1])}`
  return { path: `M${s(a)}C${s(ab)} ${s(abc)} ${s(tip)}`, tip: [at(tip[0]), at(tip[1])] }
}
