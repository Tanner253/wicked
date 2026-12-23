import { INK, type Prints } from './prints'

/**
 * The shapes force is printed in: stars, slivers, smoke, flames, a sole, a
 * crack. Each is cut once, about one unit across, and laid down as often as it
 * is needed. Nothing here swells smoothly: a bang is three or four drawings,
 * each held for a moment, as if somebody had pulled a new sheet.
 */

type G = CanvasRenderingContext2D

/** Always the same number for the same place in the same drawing. */
export const pick = (seed: number, n: number) => {
  const v = Math.sin(seed * 91.7 + n * 12.9898) * 43758.5453
  return v - Math.floor(v)
}

/** Lays a shape down with its middle at (x, y), `r` times as large as it was cut. */
export function lay(g: G, shape: Path2D, x: number, y: number, r: number, ink: string | CanvasPattern, turn = 0, flat = 1, rule: CanvasFillRule = 'nonzero') {
  g.save()
  g.translate(x, y)
  if (flat !== 1) g.scale(1, flat)
  if (turn) g.rotate(turn)
  g.scale(r, r)
  g.fillStyle = ink
  g.fill(shape, rule)
  g.restore()
}

/** The same with an edge of bare paper round it, `rim` units wide, so it reads over anything. */
export function cut(g: G, shape: Path2D, x: number, y: number, r: number, ink: string, rim = 3, turn = 0) {
  g.save()
  g.translate(x, y)
  if (turn) g.rotate(turn)
  g.scale(r, r)
  g.strokeStyle = INK.paper
  g.lineWidth = (rim * 2) / r
  g.lineJoin = 'round'
  g.stroke(shape)
  g.fillStyle = ink
  g.fill(shape)
  g.restore()
}

// ---------------------------------------------------------------------- dots

const tones = new Map<string, CanvasPattern>()
let toned = 0

/** Halftone to fill a shape with. `cover` is how much of the paper the ink takes, `r` how much the shape itself is blown up. */
export function tone(g: G, prints: Prints, ink: string, cover: number, pitch = 7, r = 1): CanvasPattern {
  if (toned !== prints.scale) {
    tones.clear()
    toned = prints.scale
  }
  const key = `${ink}|${cover}|${pitch}`
  let made = tones.get(key)
  const px = Math.max(8, Math.round(pitch * prints.scale * 1.5))
  if (!made) {
    const c = document.createElement('canvas')
    c.width = c.height = px
    const d = c.getContext('2d')!
    d.fillStyle = ink
    const dot = px * Math.sqrt(cover / (2 * Math.PI))
    d.beginPath()
    for (const [x, y] of [[0, 0], [px, 0], [0, px], [px, px], [px / 2, px / 2]]) {
      d.moveTo(x + dot, y)
      d.arc(x, y, dot, 0, 7)
    }
    d.fill()
    made = g.createPattern(c, 'repeat')!
    tones.set(key, made)
  }
  const k = pitch / px / r
  made.setTransform({ a: k, d: k })
  return made
}

// --------------------------------------------------------------------- stars

type P = readonly [x: number, y: number]
const poly = (path: Path2D, ...at: P[]) => {
  at.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)))
  path.closePath()
}

/** A star as on the poster: a few long spikes, short ones between them, no two alike. */
export function star(seed: number, n: number, inner = 0.34, from = 0, sweep = Math.PI * 2): Path2D {
  const path = new Path2D()
  const at: P[] = []
  const step = sweep / n
  for (let i = 0; i < n; i++) {
    const long = i % 3 === 0 ? 0.84 + pick(seed, i) * 0.16 : i % 3 === 1 ? 0.44 + pick(seed, i) * 0.18 : 0.56 + pick(seed, i) * 0.22
    const a = from + (i + (pick(seed, i + 30) - 0.5) * 0.5) * step
    const b = from + (i + 0.5 + (pick(seed, i + 60) - 0.5) * 0.24) * step
    const dip = inner * (0.8 + pick(seed, i + 90) * 0.42)
    at.push([Math.cos(a) * long, Math.sin(a) * long], [Math.cos(b) * dip, Math.sin(b) * dip])
  }
  poly(path, ...at)
  return path
}

/** Thin cuts of paper that have left the star: a point towards the middle, broad and slanted at the far end. */
export function slivers(seed: number, n: number, near: number, far: number, fat = 0.03, from = 0, sweep = Math.PI * 2): Path2D {
  const path = new Path2D()
  for (let i = 0; i < n; i++) {
    const a = from + ((i + 0.5 + (pick(seed, i) - 0.5) * 0.8) / n) * sweep
    const r0 = near * (0.92 + pick(seed, i + 20) * 0.3)
    const r1 = r0 + (far - near) * (0.45 + pick(seed, i + 40) * 0.75)
    const half = fat * (0.6 + pick(seed, i + 60) * 0.8)
    poly(path, [Math.cos(a) * r0, Math.sin(a) * r0], [Math.cos(a - half) * r1, Math.sin(a - half) * r1], [Math.cos(a + half) * r1 * 0.93, Math.sin(a + half) * r1 * 0.93])
  }
  return path
}

const many = <V,>(n: number, make: (i: number) => V): V[] => Array.from({ length: n }, (_, i) => make(i))

const STARS = many(7, i => star(i * 1.7 + 0.4, 11 + (i % 3)))
/** The star with its middle burnt out: only for the third drawing. */
const HOLLOW = many(4, i => {
  const p = star(i * 2.3 + 5, 12, 0.42)
  p.addPath(star(i * 1.1 + 9, 9, 0.3), { a: 0.62, d: 0.62 })
  return p
})
const LOOSE = many(4, i => slivers(i * 3.1 + 1, 10, 0.84, 1.3, 0.032))
/** Only the left half: what comes back off a wall. */
const HALF = many(3, i => star(i * 1.9 + 2, 7, 0.36, Math.PI * 0.62, Math.PI * 0.88))
const HALFLOOSE = many(3, i => slivers(i * 2.7 + 4, 7, 0.88, 1.3, 0.036, Math.PI * 0.62, Math.PI * 0.76))

/** Which drawing of a bang it is by now. Fourteen or so a second. */
const BEATS = [0.04, 0.1, 0.165, 0.235] as const
export const BANG_S = 0.3
const beatOf = (age: number) => {
  let i = 0
  while (i < BEATS.length && age >= BEATS[i]) i++
  return i
}

/** A star of paper, pulled afresh for every drawing: small and solid, wide open, burnt out, gone but for the slivers. */
export function bang(g: G, prints: Prints, x: number, y: number, r: number, age: number, seed: number, inks: readonly [string, string], still: boolean) {
  const beat = still ? 1 : beatOf(age)
  const s = Math.floor(seed)
  const turn = seed
  if (beat === 0) {
    cut(g, STARS[s % 7], x, y, r * 0.66, inks[0], 3, turn)
    lay(g, STARS[(s + 1) % 7], x, y, r * 0.34, inks[1], turn)
  } else if (beat === 1) {
    lay(g, STARS[(s + 2) % 7], x, y, r * 1.34, INK.violet, turn + 0.3)
    lay(g, STARS[(s + 2) % 7], x, y, r * 1.34, tone(g, prints, INK.paper, 0.32, 5.5, r * 1.34), turn + 0.3)
    cut(g, STARS[(s + 3) % 7], x, y, r * 1.08, inks[0], 2, turn)
    lay(g, STARS[(s + 4) % 7], x, y, r * 0.5, inks[1], turn)
    lay(g, LOOSE[s % 4], x, y, r * 1.06, inks[0], turn)
  } else if (beat === 2) {
    lay(g, HOLLOW[s % 4], x, y, r * 1.04, inks[0], turn, 1, 'evenodd')
    lay(g, LOOSE[(s + 1) % 4], x, y, r * 1.34, inks[0], turn)
  } else if (beat === 3) {
    // What it was printed with is the last of it to go.
    lay(g, DOTS[s % 2], x, y, r * 0.86, inks[0], turn)
    lay(g, LOOSE[(s + 1) % 4], x, y, r * 1.5, inks[0], turn)
  } else lay(g, SPECKS[s % 2], x, y, r * 1.04, inks[0], turn)
}

/** Off a wall: half a star, everything thrown one way. `side` is where the wall is. */
export function half(g: G, prints: Prints, x: number, y: number, r: number, age: number, seed: number, side: number, inks: readonly [string, string]) {
  const beat = beatOf(age)
  const s = Math.floor(seed)
  g.save()
  g.translate(x, y)
  g.scale(side, 1)
  if (beat < 3) {
    const k = [0.6, 1.12, 0.98][beat]
    lay(g, HALF[(s + beat) % 3], 0, 0, r * k * 1.3, INK.violet, 0.12)
    lay(g, HALF[(s + beat) % 3], 0, 0, r * k * 1.3, tone(g, prints, INK.paper, 0.3, 5.5, r * k * 1.3), 0.12)
    cut(g, HALF[(s + beat + 1) % 3], 0, 0, r * k, inks[0], 2)
    if (beat < 2) lay(g, HALF[s % 3], 0, 0, r * k * 0.5, inks[1])
  }
  if (beat > 0) lay(g, HALFLOOSE[(s + (beat > 2 ? 1 : 0)) % 3], 0, 0, r * [0, 1.1, 1.36, 1.62, 1.8][beat], beat > 3 ? inks[1] : inks[0])
  g.restore()
}

/** Straight down at the ground: it goes out sideways, and a little of it comes up. */
const LOW = many(3, i => slivers(i * 4.3 + 2, 7, 0.3, 1.1, 0.09, Math.PI * 1.04, Math.PI * 0.92))
export function flat(g: G, prints: Prints, x: number, y: number, r: number, age: number, seed: number) {
  const beat = beatOf(age * 0.86)
  const s = Math.floor(seed)
  const k = [0.55, 1.1, 1.3, 1.5, 1.66][beat]
  if (beat < 2) {
    lay(g, STARS[(s + beat) % 7], x, y, r * k * 1.24, INK.violet, 0.2, 0.4)
    lay(g, STARS[(s + beat) % 7], x, y, r * k * 1.24, tone(g, prints, INK.paper, 0.32, 5.5, r * k * 1.24), 0.2, 0.4)
    lay(g, STARS[(s + beat + 2) % 7], x, y, r * k, INK.cream, 0, 0.36)
    lay(g, STARS[(s + beat + 3) % 7], x, y, r * k * 0.5, INK.red, 0, 0.4)
  } else if (beat === 2) lay(g, HOLLOW[s % 4], x, y, r * k, INK.cream, 0, 0.3, 'evenodd')
  lay(g, LOW[(s + beat) % 3], x, y, r * k, beat > 3 ? INK.red : INK.cream, 0, beat === 0 ? 0.8 : 0.55)
}

// ------------------------------------------------- each big moment in its own shape

/** A cut stone seen from the front: its facets, light and dark. */
const GEM: readonly { at: P[]; dark: boolean }[] = (() => {
  const [a, b, c, d]: P[] = [[-0.52, -0.62], [0, -0.62], [0.52, -0.62], [1, -0.16]]
  const [e, f, h, k]: P[] = [[0.42, -0.16], [-0.42, -0.16], [-1, -0.16], [0, 1]]
  return [
    { at: [h, a, f], dark: false }, { at: [a, b, f], dark: true }, { at: [b, e, f], dark: false }, { at: [b, c, e], dark: true }, { at: [c, d, e], dark: false },
    { at: [h, f, k], dark: true }, { at: [f, e, k], dark: false }, { at: [e, d, k], dark: true },
  ]
})()
const GEMS = GEM.map(({ at, dark }) => {
  const p = new Path2D()
  poly(p, ...at)
  return { p, dark, x: (at[0][0] + at[1][0] + at[2][0]) / 3, y: (at[0][1] + at[1][1] + at[2][1]) / 3 }
})
const GLINT = (() => {
  const p = new Path2D()
  for (const [a, long] of [[0, 1], [Math.PI / 2, 0.86], [Math.PI, 1], [-Math.PI / 2, 1.1]] as const) {
    const at = (r: number, off: number): P => [Math.cos(a + off) * r, Math.sin(a + off) * r]
    poly(p, at(0.05, -1.4), at(long, 0), at(0.05, 1.4))
  }
  return p
})()

/** Diamond hands: a stone the size of a door, and then its facets one by one. */
export function gem(g: G, x: number, y: number, r: number, age: number) {
  const beat = age < 0.05 ? 0 : age < 0.13 ? 1 : age < 0.21 ? 2 : age < 0.3 ? 3 : 4
  const open = [0, 0, 1.2, 1.62, 1.95][beat]
  const k = r * [0.62, 1, 0.86, 0.6, 0.32][beat]
  if (beat === 1) lay(g, GLINT, x, y, r * 2.5, INK.cream)
  else if (beat === 2) lay(g, GLINT, x, y, r * 1.7, INK.violet, 0.4)
  for (const f of GEMS) {
    const [fx, fy] = [x + f.x * r * open, y + f.y * r * open]
    g.save()
    g.translate(fx, fy)
    if (beat > 1) g.rotate((f.x - f.y) * (open - 1) * 1.3)
    g.scale(k, k)
    g.translate(beat > 1 ? -f.x : 0, beat > 1 ? -f.y : 0)
    g.strokeStyle = INK.paper
    g.lineWidth = 5 / k
    g.lineJoin = 'miter'
    g.stroke(f.p)
    g.fillStyle = f.dark ? INK.violet : INK.cream
    g.fill(f.p)
    g.restore()
  }
}

/** The dead cat: it goes up like a spring because it was dropped like one. Flat loops, pressed together, then drawn out. */
export function coil(g: G, x: number, y: number, r: number, age: number) {
  const beat = age < 0.05 ? 0 : age < 0.12 ? 1 : age < 0.2 ? 2 : age < 0.28 ? 3 : 4
  const gap = [0.1, 0.44, 0.62, 0.7, 0.74][beat] * r
  const fat = [12, 10, 7, 4.4, 2][beat]
  // From the top down, each loop cut out against the one above it.
  for (let i = beat > 3 ? 2 : 4; i >= 0; i--) {
    const w = r * (1 - i * 0.13) * (beat === 0 ? 1.2 : 1)
    const cy = y - i * gap
    for (const [ink, more, off] of [[INK.paper, 6, 1.5], [INK.violet, 0, 3], [INK.cream, 0, 0]] as const) {
      g.strokeStyle = ink
      g.lineWidth = fat + more
      g.beginPath()
      // Open at the back, so it reads as a spring and not as plates.
      g.ellipse(x, cy + off, w, w * 0.2, i % 2 ? -0.09 : 0.09, 0, beat > 1 ? Math.PI * 1.35 : Math.PI * 1.8)
      g.stroke()
    }
  }
}

/** A god candle: nothing sideways about it. Two stands of spikes going up with it, and out of the picture. */
export function crown(g: G, prints: Prints, x: number, y: number, r: number, gap: number, age: number, seed: number) {
  const beat = age < 0.05 ? 0 : age < 0.12 ? 1 : age < 0.2 ? 2 : age < 0.29 ? 3 : 4
  const [low, high] = [[0, 0.34], [0, 1], [0.24, 1.32], [0.7, 1.62], [1.3, 1.9]][beat]
  for (const [ink, wide, out, tall] of [[INK.violet, 1.5, 1.16, 1.12], [INK.mint, 1, 1, 0.94], [INK.cream, 0.62, 0.9, 0.62]] as const) {
    const path = new Path2D()
    for (const side of [-1, 1])
      for (let i = 0; i < 4; i++) {
        const n = i + (side + 1) * 4 + beat * 11
        const foot = gap + (i + 0.4 + pick(seed, n) * 0.5) * r * 0.13 * out
        const up = tall * (1 - i * 0.13) * (0.66 + pick(seed, n + 50) * 0.42)
        const half = r * 0.05 * wide * (1 - beat * 0.15)
        const lean = side * i * r * 0.05
        // Pointed below as well, and each a step higher than the one inside it: they stand on nothing.
        const base = y - low * r * up - i * r * 0.035
        const belly = base - Math.min(0.14, (high - low) * 0.3) * r * up
        poly(path, [x + side * (foot - r * 0.03 * i) + lean * low, base], [x + side * foot + lean * low - half, belly], [x + side * foot + lean * high, y - high * r * up], [x + side * foot + lean * low + half, belly])
      }
    g.fillStyle = ink
    g.fill(path)
    if (ink === INK.violet) {
      g.fillStyle = tone(g, prints, INK.paper, 0.3, 5.5)
      g.fill(path)
    }
  }
}

/** The fuse goes tight: a line with a hum either side of it. (x, y) is what it holds, (ax, ay) where it caught. */
export function twang(g: G, x: number, y: number, ax: number, ay: number, age: number) {
  const beat = age < 0.05 ? 0 : age < 0.11 ? 1 : age < 0.17 ? 2 : age < 0.24 ? 3 : 4
  const bow = [0, 26, -18, 10, 0][beat]
  const long = Math.hypot(ax - x, ay - y) || 1
  const [nx, ny] = [-(ay - y) / long, (ax - x) / long]
  const [mx, my] = [(x + ax) / 2 + nx * bow, (y + ay) / 2 + ny * bow]
  if (beat < 4)
    for (const [ink, fat] of [[INK.paper, 11], [INK.cream, 6.4], [INK.red, 2]] as const) {
      g.strokeStyle = ink
      g.lineWidth = fat
      g.beginPath()
      g.moveTo(ax, ay)
      g.quadraticCurveTo(mx, my, x, y)
      g.stroke()
    }
  // Crescents, fat in the middle: the hum.
  g.save()
  g.translate((x + ax) / 2, (y + ay) / 2)
  g.rotate(Math.atan2(ay - y, ax - x))
  for (let i = 0; i < 2; i++) {
    const at = 24 + i * 20 + beat * 8
    const reach = Math.min(70, long * (0.27 - i * 0.08))
    const fat = Math.max(0, 11 - i * 3 - beat * 1.8)
    g.fillStyle = (i + beat) % 2 ? INK.red : INK.cream
    g.beginPath()
    for (const side of [-1, 1]) {
      g.moveTo(-reach, side * at * 0.82)
      g.quadraticCurveTo(0, side * (at + fat * 1.6), reach, side * at * 0.82)
      g.quadraticCurveTo(0, side * (at - fat * 0.4), -reach, side * at * 0.82)
    }
    g.fill()
  }
  g.restore()
}

/** As many strokes as there are moves in the streak, struck one after the other round whoever made them. */
const TALLY = (() => {
  const p = new Path2D()
  poly(p, [0.62, -0.012], [0.78, -0.075], [1.02, -0.05], [1.2, 0], [1.02, 0.05], [0.78, 0.075])
  return p
})()
export function tally(g: G, x: number, y: number, r: number, n: number, age: number, still: boolean) {
  const struck = still ? n : Math.min(n, Math.ceil(age / 0.022))
  const left = Math.max(0, (age - 0.34) / 0.1)
  if (left > 1) return
  for (let i = 0; i < struck; i++) {
    const fresh = !still && age - i * 0.022 < 0.035
    const a = -Math.PI / 2 + (i / n) * Math.PI * 2
    cut(g, TALLY, x, y, r * (fresh ? 1.3 : 1 + left * 0.5), left > 0.4 ? INK.violet : fresh ? INK.cream : INK.amber, 2.4, a)
  }
}

// --------------------------------------------------------------- dust and smoke

const lobes = (seed: number, n: number, out: number, r: number, middle: number) => {
  const p = new Path2D()
  for (let i = 0; i < n; i++) {
    const a = ((i + pick(seed, i) * 0.5) / n) * Math.PI * 2 + seed
    const k = r * (0.76 + pick(seed, i + 30) * 0.48)
    const at = out * (0.88 + pick(seed, i + 60) * 0.24)
    const [x, y] = [Math.cos(a) * at, Math.sin(a) * at]
    p.moveTo(x + k, y)
    p.arc(x, y, k, 0, Math.PI * 2)
  }
  if (middle) {
    p.moveTo(middle, 0)
    p.arc(0, 0, middle, 0, Math.PI * 2)
  }
  return p
}
const dots = (seed: number, r: number) => {
  const p = new Path2D()
  for (const [n, out, k] of [[13, 0.98, 1], [9, 0.66, 0.8], [5, 0.34, 0.55]] as const)
    for (let i = 0; i < n; i++) {
      const a = ((i + pick(seed, i + n) * 0.3) / n) * Math.PI * 2 + out * 5
      const [x, y] = [Math.cos(a) * out, Math.sin(a) * out]
      p.moveTo(x + r * k, y)
      p.arc(x, y, r * k, 0, Math.PI * 2)
    }
  return p
}
const BALLS = many(3, i => lobes(i * 1.3 + 0.7, 7, 0.6, 0.42, 0.62))
const BROKEN = many(3, i => lobes(i * 1.9 + 2.2, 8, 0.78, 0.3, 0))
const DOTS = many(2, i => dots(i * 2.1 + 0.3, 0.125))
const SPECKS = many(2, i => dots(i * 1.7 + 1.3, 0.07))

/** One ball of smoke, in five drawings: small, full, open in the middle, and then only the dots it was printed with. */
export function puff(g: G, x: number, y: number, r: number, u: number, seed: number, ink: string, shade: string) {
  const s = Math.floor(seed)
  if (u < 0.5) {
    const k = r * (u < 0.1 ? 0.6 : u < 0.3 ? 1 : 1.12)
    const shape = u < 0.36 ? BALLS[s % 3] : BROKEN[s % 3]
    cut(g, shape, x, y, k, shade, 2.4, seed)
    // Printed a second time a little up and to the left: what is left showing is its dark side.
    lay(g, shape, x - r * 0.12, y - r * 0.14, k * 0.86, ink, seed)
  } else lay(g, u < 0.74 ? DOTS[s % 2] : SPECKS[s % 2], x, y, r * (u < 0.62 ? 1.16 : u < 0.74 ? 1.26 : u < 0.88 ? 1.36 : 1.46), ink, seed)
}

/** Dust off the road: a low bank of it with a flat foot, running one way. (0, 0) is the end by the shoe. */
const BANKS = many(4, i => {
  const p = new Path2D()
  const tops = [[0.16, 0.2], [0.42, 0.34], [0.72, 0.27], [0.98, 0.15]] as const
  p.moveTo(0, 0)
  for (const [j, [x, k]] of tops.entries()) {
    const r = k * (0.8 + pick(i * 1.3 + 1, j) * 0.45)
    p.arc(x, -r * 0.55, r, Math.PI * 0.82, Math.PI * 2.12)
  }
  p.lineTo(1.16, 0)
  p.closePath()
  return p
})
const CRUMBS = many(2, i => {
  const p = new Path2D()
  for (let j = 0; j < 8; j++) {
    const k = 0.075 * (0.5 + pick(i + 3, j) * 0.9)
    const [x, y] = [0.2 + j * 0.135, -0.1 - pick(i + 7, j) * 0.34]
    p.moveTo(x + k, y)
    p.arc(x, y, k, 0, Math.PI * 2)
  }
  return p
})
export function bank(g: G, x: number, y: number, r: number, dir: number, u: number, seed: number, ink: string) {
  const s = Math.floor(seed)
  g.save()
  g.translate(x + dir * r * (u < 0.2 ? 0 : u < 0.45 ? 0.24 : 0.42), y)
  g.scale(dir * r, r * (u < 0.2 ? 0.8 : u < 0.45 ? 1 : 0.86))
  if (u < 0.62) {
    g.strokeStyle = INK.paper
    g.lineWidth = 4.4 / r
    g.lineJoin = 'round'
    g.stroke(BANKS[(s + (u < 0.45 ? 0 : 1)) % 4])
    g.fillStyle = ink
    g.fill(BANKS[(s + (u < 0.45 ? 0 : 1)) % 4])
  } else {
    g.fillStyle = ink
    if (u > 0.82) g.scale(1.1, 0.8)
    g.fill(CRUMBS[s % 2])
  }
  g.restore()
}

// ------------------------------------------------------------ left on the wall

/** The sole of a good shoe, toe up, about 30 units long. */
const SOLE = new Path2D('M-4.6-3.6C-6.2-9-6.4-19-3.4-22.6C-1.6-24.4 1.8-24.4 3.6-22.4C6.6-18.6 6-9 4.4-3.6Z M-4.2 .2L4 .2C4.8 3.6 4.4 6.8 2.6 8C1 8.8-1.2 8.8-2.8 8C-4.6 6.8-5 3.6-4.2 .2Z')
const TREAD = new Path2D('M-5-19.4L5-18.2L5-16.8L-5-18Z M-6-15.6L6-14.4L6-13L-6-14.2Z M-6-11.8L6-10.6L6-9.2L-6-10.4Z M-5.4-8L5-6.8L5-5.4L-5.2-6.6Z M-4.4 3L4.4 3.8L4.4 5.2L-4.4 4.4Z')
export function boot(g: G, x: number, y: number, turn: number, k: number) {
  cut(g, SOLE, x, y, k, INK.cream, 1.6, turn)
  lay(g, TREAD, x, y, k, INK.paper, turn)
}

/** Cracks running into a wall from (0, 0), and the bite taken out of its edge. They run along +x. */
export function crack(seed: number, r: number): Path2D {
  const path = new Path2D()
  const run = (x: number, y: number, a: number, long: number, fat: number, deep: number) => {
    const n = 4
    const [up, down]: P[][] = [[], []]
    let [cx, cy] = [x, y]
    for (let i = 0; i <= n; i++) {
      const half = fat * (1 - i / n)
      const bend = a + (i % 2 ? 0.42 : -0.42) * (0.6 + pick(seed, i + long) * 0.7)
      up.push([cx - Math.sin(a) * half, cy + Math.cos(a) * half])
      down.unshift([cx + Math.sin(a) * half, cy - Math.cos(a) * half])
      if (deep && i === 2) run(cx, cy, a + (pick(seed, long) > 0.5 ? 0.8 : -0.8), long * 0.5, fat * 0.55, 0)
      cx += (Math.cos(bend) * long) / n
      cy += (Math.sin(bend) * long) / n
    }
    poly(path, ...up, ...down)
  }
  for (let i = 0; i < 4; i++) run(2, 0, -1.15 + i * 0.76 + (pick(seed, i) - 0.5) * 0.3, r * (0.8 + pick(seed, i + 9) * 0.5), r * 0.085, 1)
  poly(path, [-6, -r * 0.3], [r * 0.12, -r * 0.2], [r * 0.09, -r * 0.08], [r * 0.24, 0], [r * 0.1, r * 0.07], [r * 0.14, r * 0.2], [-6, r * 0.27])
  return path
}

// ------------------------------------------------------------------- the spark

/** Four drawings of one flame, a hundred units high, its foot at (0, 0). Red, then what burns inside it. */
const FLAMES = [
  ['M-4 2C-26 1-35-17-29-34C-26-43-20-46-22-59C-13-54-9-47-9-39C-4-54-8-73 7-99C6-82 19-74 22-57C25-61 27-68 26-75C35-60 37-40 31-22C26-7 14 2-4 2Z', 'M-1 0C-14-1-18-14-13-25C-11-20-8-19-6-20C-7-35 0-42 4-56C5-43 14-37 14-22C17-24 19-28 19-33C23-16 14 0-1 0Z'],
  ['M-2 2C-24 2-33-14-30-30C-28-41-33-47-38-55C-25-53-16-44-14-33C-12-50-1-59-6-86C7-75 15-60 13-47C18-51 23-60 21-70C34-55 37-34 31-20C25-6 14 2-2 2ZM-3-106C4-100 5-93 0-88C-6-93-6-100-3-106Z', 'M0 0C-13 0-18-12-13-23C-11-17-8-16-6-18C-9-31 1-38-1-52C8-43 11-33 9-26C13-28 16-32 15-38C23-20 15 0 0 0Z'],
  ['M0 2C-24 3-37-12-33-30C-30-42-22-50-27-71C-14-63-8-52-8-41C-2-50 2-59 11-89C14-70 25-62 24-45C30-49 35-54 35-64C43-44 41-24 33-12C25-1 14 2 0 2Z', 'M0 0C-14 0-20-10-16-21C-14-27-12-30-14-39C-6-34-4-27-4-21C0-28 4-34 5-48C9-38 15-32 14-21C18-23 20-26 21-31C24-16 16 0 0 0Z'],
  ['M-2 2C-22 1-34-14-31-32C-27-44-18-50-21-66C-11-59-7-50-7-41C0-56 4-79 28-97C18-79 25-66 26-51C29-56 31-60 30-67C39-46 37-26 31-14C24-2 12 2-2 2ZM36-104C38-98 36-93 31-91C29-96 31-101 36-104Z', 'M0 0C-13 0-19-12-14-24C-12-19-9-17-6-19C-5-32 1-42 10-53C7-41 15-35 14-23C18-26 19-30 19-35C24-17 15 0 0 0Z'],
].map(([red, hot]) => [new Path2D(red), new Path2D(hot)] as const)

/** What it spits, as on the poster: wedges and two or three bolts, standing round it. */
const SPIT = many(3, i => {
  const p = slivers(i * 2.9 + 6, 7, 0.64, 0.88, 0.07, Math.PI * 0.86, Math.PI * 1.28)
  for (const a of [Math.PI * (1.08 + i * 0.11), Math.PI * (1.78 - i * 0.14)]) {
    const [c, s] = [Math.cos(a), Math.sin(a)]
    const at = (r: number, off: number): P => [c * r - s * off, s * r + c * off]
    poly(p, at(0.7, 0), at(0.86, -0.07), at(0.85, 0.005), at(1.1, -0.03), at(0.92, 0.07), at(0.93, 0))
  }
  return p
})

export interface Blaze {
  /** How high it stands. */
  tall: number
  /** 0 to 1: how angry. It gets a third ink and more to spit with. */
  rage: number
  lean: number
  /** Which drawing. */
  beat: number
  still: boolean
}

/** The spark. It never has a face; the way it leans is enough. */
export function blaze(g: G, prints: Prints, x: number, y: number, { tall, rage, lean, beat, still }: Blaze) {
  const k = tall / 100
  const [red, hot] = FLAMES[beat % 4]
  const side = still || pick(beat, 3) < 0.72 ? 1 : -1
  if (!still && pick(beat, 1) > 0.16 - rage) lay(g, SPIT[beat % 3], x, y - tall * 0.36, tall * (0.92 + pick(beat, 5) * 0.2), INK.cream, (pick(beat, 7) - 0.5) * 0.5 + lean * 0.5)
  g.save()
  g.translate(x, y + 2)
  g.rotate(lean)
  g.scale(k * side, k * (still ? 1 : 0.94 + pick(beat, 2) * 0.12))
  g.lineJoin = 'round'
  g.strokeStyle = INK.paper
  g.lineWidth = 6 / k
  g.stroke(red)
  g.fillStyle = INK.red
  g.fill(red)
  g.fillStyle = tone(g, prints, INK.paper, 0.34, 4, k)
  g.fill(red)
  // Everything but its dark side.
  g.save()
  g.translate(-3.4 * side, 0.5)
  g.scale(0.9, 0.95)
  g.fillStyle = INK.red
  g.fill(red)
  g.restore()
  if (rage > 0.3) {
    g.save()
    g.translate(0, -1)
    g.scale(1.32, 1.3)
    g.fillStyle = INK.amber
    g.fill(hot)
    g.restore()
  }
  g.fillStyle = INK.cream
  g.fill(hot)
  g.restore()
}
