import type { Inks } from './backdrop'
import { bar, box, disc, hash, mix, moon, poly, ramp, shape, stars, type G } from './skybits'
import type { PhaseId } from './types'

/**
 * The thirteen places a run goes through. Each is a sky, three rows of cut paper
 * that slide at their own speeds, one or two things that never stop, and a few
 * that happen now and then. Lengths are in units, x to the right, y down, and
 * 0 is the foot of a row, or the running line for whatever stands in the air.
 *
 * The rows get darker towards the viewer and are nearly black where the road
 * runs, so the road, the runner and what lies in the way stand off them.
 */

/** What is drawn afresh on every frame. Little of it, and in few pieces. */
export interface Air {
  g: G
  ink: Inks
  font: string
  /** Seconds. It stands still with reduced motion. */
  t: number
  still: boolean
  /** The screen, in units: its width, and how much of it is above the running line. */
  w: number
  sky: number
  /** How much taller things are drawn on a tall screen. */
  tall: number
  /** How far into the place, in units of road. */
  gone: number
  /** Puts down one of the loose pieces of the place, leaning to a side by `lean`. */
  loose(n: number, x: number, y: number, lean?: number, turn?: number): void
}

export interface Row {
  /** How fast it slides, next to the road, and how much it rises and falls with it. */
  speed: number
  lift: number
  /** Where its foot is, below the running line. */
  base: number
  /** One piece: how wide, how far up, and how far down past the foot. */
  w: number
  h: number
  foot: number
  /** How many different pieces there are. */
  n: number
  /** From this far above its foot it is solid ground, all the way across. Nothing behind that has to be drawn. */
  solid?: number
  /** Only this much of the width is drawn on, in the middle. */
  slim?: number
  paint(g: G, n: number, ink: Inks, tall: number, font: string): void
  /** What stands in front of the name of the place: one of the pieces, but this much lower. */
  low?: readonly [n: number, tall: number]
  /** Or it just stands this much deeper there. */
  sunk?: number
  /** Climbs or falls towards the right, for each unit across the screen. */
  trend?: number
  /** Moves a whole piece: across, down, and round its foot. */
  pose?(a: Air, i: number, x: number): readonly [x: number, y: number, turn: number]
  /** Behind a piece, and on top of it. */
  under?(a: Air, i: number, n: number, x: number): void
  live?(a: Air, i: number, n: number, x: number): void
}

/** Something that happens now and then. `u` is seconds since it began, `n` which time this is. */
export type Happening = (a: Air, u: number, n: number) => void

export interface Place {
  /** The sky, a step at a time: it is a lot to draw at once. */
  sky(g: G, w: number, sky: number, ink: Inks, tall: number): Generator<void, void>
  /** Between the sky and the first row, between the name and the second row, and under the road. */
  behind?(a: Air): void
  among?(a: Air): void
  below?(a: Air): void
  /** Pieces that move on their own, drawn once: hung by the middle of the top edge. */
  loose?: { w: number; h: number; n: number; paint(g: G, n: number, ink: Inks): void }
  /** Always starts with the same view. */
  fixed?: boolean
  far: Row
  mid: Row
  near: Row
  far_?: readonly Happening[]
  mid_?: readonly Happening[]
  /** Our stick, the size of a building: how far past the right edge it starts, its size, its lean, how deep its foot is, and from where on it is under water. */
  stick: { at: number; tall: number; turn: number; y: number; cut?: number; dress?: (g: G, h: number, ink: Inks) => void; pose?: Row['pose'] }
  sign: Sign
}

/** How the name of the place is put up. */
export interface Sign {
  /** Where the letters stand, above the running line. */
  y: number
  /** Posts under it, or ropes from above, or nothing. */
  by: 'posts' | 'ropes' | 'none'
  /** Each letter: down, and round. */
  each?(i: number): readonly [y: number, turn: number]
  /** On top of the letters, such as snow. */
  top?: string
  /** Behind the first row instead of in front of it. */
  far?: boolean
  /** In front of the second row. */
  front?: boolean
}

const TAU = Math.PI * 2
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v))
/** Time in steps, as a cartoon is drawn. */
const step = (t: number, fps = 12) => Math.floor(t * fps) / fps
const out = (u: number) => 1 - (1 - clamp(u)) ** 3

// -------------------------------------------------------------------- building

interface House {
  body: string
  side: string
  lit: string
  dark: string
}

const house = (ink: Inks, body: string): House => ({ body, side: mix(body, ink.near, 0.55), lit: ink.lit, dark: mix(body, ink.near, 0.4) })

/** A candle the size of a block of flats: its wick, a dark side, and rows of windows, a few of them lit. */
function tower(g: G, c: House, x: number, w: number, top: number, seed: number, share = 0.16, pane = 9, wick = 26 + hash(seed) * 34) {
  const face = w * 0.76
  box(g, c.body, x + w * 0.42, -top - wick, Math.max(3, w * 0.07), wick + 4)
  box(g, c.body, x, -top, w, top + 4)
  box(g, c.side, x + face, -top, w - face, top + 4)
  const cols = across(w, pane)
  for (const lit of [false, true]) {
    g.fillStyle = lit ? c.lit : c.dark
    for (let row = 0; row * pane * 2.3 < top - pane * 2.4; row++)
      for (let col = 0; col < cols; col++) {
        const at = hash(seed * 7.3 + row * 3.1 + col * 11.7)
        if (lit ? at < share : at > 0.42) window_(g, x, w, top, pane, row, col)
      }
  }
}
const across = (w: number, pane: number) => Math.max(1, Math.floor((w * 0.76 - pane * 0.6) / (pane * 1.75)))
const window_ = (g: G, x: number, w: number, top: number, pane: number, row: number, col: number) =>
  g.fillRect(x + (w * 0.76 - ((across(w, pane) - 1) * pane * 1.75 + pane)) / 2 + col * pane * 1.75, -top + pane + row * pane * 2.3, pane, pane * 1.25)

/** The dark mist of dots where the road runs: whatever is behind it goes quiet. */
const mist = (g: G, ink: Inks, w: number, up: number, foot: number) => {
  ramp(g, ink.near, 0, -up, w, up, 10)
  box(g, ink.near, 0, -2, w, foot + 4)
}

/** The nearest row starts as solid ground. What is under the road shows a little of what it is made of. */
const ground = (g: G, ink: Inks, w: number, foot: number) => box(g, ink.near, 0, 0, w, foot + 4)
const deep = (ink: Inks) => mix(ink.near, ink.mid, 0.55)

const FOOT = 300

// ------------------------------------------------------------- now and then

/** Somebody’s paper hands, going south. */
const flock: Happening = ({ g, ink, w, sky, t }, u, n) => {
  if (u > 6.5) return
  const y0 = -sky * (0.56 + hash(n) * 0.16)
  g.fillStyle = ink.moon
  g.beginPath()
  const wings: number[] = []
  for (let i = 0; i < 8; i++) {
    const row = Math.ceil(i / 2) * (i % 2 ? 1 : -1)
    const x = -160 + (u / 6) * (w + 420) - Math.abs(row) * 34 - hash(i + n) * 14
    // They come in low, clear of the score.
    const y = y0 + clamp(1 - x / (w * 0.45)) * 84 + row * 21 - Math.sin(u * 0.9) * 46 + Math.sin(step(t, 8) * 5 + i * 1.9) * 3
    g.moveTo(x + 24, y)
    g.lineTo(x - 12, y - 9)
    g.lineTo(x - 5, y)
    g.closePath()
    wings.push(x, y)
  }
  g.fill()
  g.fillStyle = ink.line
  g.beginPath()
  for (let i = 0; i < wings.length; i += 2) {
    g.moveTo(wings[i] + 24, wings[i + 1])
    g.lineTo(wings[i] - 9, wings[i + 1] + 7)
    g.lineTo(wings[i] - 5, wings[i + 1])
    g.closePath()
  }
  g.fill()
}

/** Goes up. Is not seen again. */
const rocket: Happening = ({ g, ink, w, sky, t }, u, n) => {
  if (u > 5.4) return
  const x0 = w * (0.3 + hash(n) * 0.22)
  const rise = u < 0.7 ? 0 : (u - 0.7) ** 2 * 62 + (u - 0.7) * 34
  const y = -sky * 0.3 - rise
  const x = x0 + rise * 0.16
  // The trail comes apart from the bottom.
  g.fillStyle = ink.band
  g.beginPath()
  for (let i = 0; i < 24; i++) {
    const back = i * 17
    if (back > rise + 26) break
    const r = Math.min(13, 4 + i * 0.75) * clamp(1.5 - (u - 2) * 0.35 - i * 0.02)
    if (r < 0.6) continue
    const [px, py] = [x - back * 0.16 + Math.sin(i * 2.4 + n) * i * 0.5, y + 44 + back]
    g.moveTo(px + r, py)
    g.arc(px, py, r, 0, 7)
  }
  g.fill()
  if (y < -sky - 90) return
  g.save()
  g.translate(x, y)
  g.rotate(0.16)
  if (u > 0.5) poly(g, ink.lit, -7, 34, 0, 52 + (Math.floor(t * 12) % 2) * 14, 7, 34)
  poly(g, ink.word, -20, 38, -10, 8, 10, 8, 20, 38)
  poly(g, ink.moon, -10, 34, -10, -16, 0, -40, 10, -16, 10, 34)
  poly(g, ink.word, 3, 34, 3, -30, 10, -16, 10, 34)
  g.restore()
}

/** The one that went up in the bull run. It does come back, in the end. */
const comet: Happening = ({ g, ink, w, sky, t }, u) => {
  if (u > 3.4) return
  const [x, y] = [w * 0.12 + u * w * 0.17, -sky * 1.1 + u ** 1.5 * sky * 0.2]
  g.fillStyle = ink.word
  g.beginPath()
  for (let i = 1; i < 16; i++) {
    const r = 11 - i * 0.62
    const [px, py] = [x - i * 17 + Math.sin(i * 2.4) * i * 0.6, y - i * 13 - 14]
    g.moveTo(px + r, py)
    g.arc(px, py, r, 0, 7)
  }
  g.fill()
  g.save()
  g.translate(x, y)
  g.rotate(2.2 + Math.sin(step(t, 12) * 7) * 0.1)
  poly(g, ink.near, -20, 38, -10, 8, 10, 8, 20, 38)
  poly(g, ink.near, -10, 34, -10, -16, 0, -40, 10, -16, 10, 34)
  g.restore()
}

/** Candles on their way to work, on wheels. `y` is the rail at a place across the screen. */
function train(a: Air, u: number, n: number, y: (x: number) => number, cars = 7, fast = 330) {
  const { g, ink, w } = a
  const head = -40 + u * fast
  if (head - cars * 62 > w) return
  for (let i = 0; i < cars; i++) {
    const x = head - i * 58
    if (x < -70 || x > w + 40) continue
    const [y0, y1] = [y(x), y(x + 46)]
    g.save()
    g.translate(x, y0)
    g.rotate(Math.atan2(y1 - y0, 46))
    const tall = 26 + hash(i * 3.1 + n) * 20
    box(g, ink.word, 21, -tall - 16, 4, 14)
    box(g, ink.word, 0, -tall - 5, 46, tall)
    box(g, ink.lit, 6, -tall + 3, 34, 7)
    box(g, ink.near, 0, -6, 48, 4)
    g.restore()
  }
}

// ------------------------------------------------------------------ GM: the exchange opens

const BOARDS: readonly (readonly [x: number, y: number, w: number, rows: number])[][] = [
  [[34, -262, 330, 6]],
  [[30, -206, 170, 4], [232, -286, 178, 6]],
  [[196, -246, 214, 5]],
  [[30, -152, 150, 3], [250, -178, 160, 4]],
]
const SHOUTS = ['GM', 'WEN', 'SER', 'SOON', 'GN', 'FEW'] as const

const temple = (g: G, body: string, dark: string, x: number, w: number, h: number) => {
  poly(g, body, x - 8, -h, x + w / 2, -h - w * 0.2, x + w + 8, -h)
  box(g, body, x - 4, -h, w + 8, 12)
  box(g, dark, x + 6, -h + 12, w - 12, h)
  const n = Math.max(3, Math.round(w / 24))
  for (let i = 0; i < n; i++) box(g, body, x + 4 + (i * (w - 20)) / (n - 1), -h + 12, 12, h)
  box(g, body, x - 14, -14, w + 28, 16)
}

const open: Place = {
  *sky(g, w, sky, ink) {
    yield* moon(g, ink.moon, w * 0.74, -170, Math.min(w, sky) * 0.36)
    ramp(g, ink.band, 0, -300, w, 250, 11, true, 0.7)
    yield
    box(g, ink.band, 0, -51, w, 260)
  },
  far: {
    speed: 0.09, lift: 0.05, base: -20, w: 520, h: 270, foot: 140, n: 3,
    paint(g, n, ink, tall) {
      const c = house(ink, ink.far)
      const h = 110 * tall
      if (n === 0) {
        temple(g, c.body, c.dark, 60, 190, h)
        tower(g, c, 284, 54, 150 * tall, 3, 0.1, 6)
        tower(g, c, 346, 74, 104 * tall, 4, 0.1, 6)
        tower(g, c, 440, 46, 172 * tall, 5, 0.1, 6)
      } else if (n === 1) {
        // A dome with a flag that has given up.
        box(g, c.body, 90, -h * 0.8, 170, h)
        disc(g, c.body, 175, -h * 0.8, 74, 66, Math.PI, TAU)
        box(g, c.body, 163, -h * 0.8 - 92, 24, 34)
        box(g, c.body, 173, -h * 0.8 - 136, 4, 50)
        poly(g, c.body, 177, -h * 0.8 - 136, 206, -h * 0.8 - 124, 200, -h * 0.8 - 106, 177, -h * 0.8 - 112)
        for (let i = 0; i < 7; i++) box(g, c.dark, 100 + i * 23, -h * 0.66, 10, h)
        tower(g, c, 20, 50, 140 * tall, 8, 0.1, 6)
        tower(g, c, 300, 62, 178 * tall, 9, 0.1, 6)
        temple(g, c.body, c.dark, 392, 110, h * 0.72)
      } else {
        tower(g, c, 16, 60, 118 * tall, 12, 0.1, 6)
        tower(g, c, 90, 44, 190 * tall, 13, 0.1, 6)
        // The clock says it is about to open.
        box(g, c.body, 168, -190 * tall, 56, 190 * tall)
        poly(g, c.body, 160, -190 * tall, 196, -190 * tall - 48, 232, -190 * tall)
        disc(g, c.dark, 196, -190 * tall + 34, 21)
        bar(g, ink.lit, 3, [196, -190 * tall + 34, 196, -190 * tall + 48])
        bar(g, ink.lit, 3, [196, -190 * tall + 34, 186, -190 * tall + 24])
        temple(g, c.body, c.dark, 262, 226, h * 0.9)
      }
      box(g, c.body, 0, -20, 522, 162)
    },
  },
  mid: {
    speed: 0.26, lift: 0.13, base: 6, w: 440, h: 330, foot: 170, n: 3, solid: 2, low: [3, 1],
    paint(g, n, ink) {
      const [body, dark] = [ink.mid, mix(ink.mid, ink.near, 0.6)]
      if (n === 2) {
        // The bell. It has been rung.
        box(g, body, 44, -196, 12, 200)
        box(g, body, 132, -196, 12, 200)
        poly(g, body, 26, -196, 94, -238, 162, -196)
        poly(g, ink.word, 72, -136, 80, -176, 108, -176, 116, -136)
        box(g, ink.word, 66, -138, 56, 7)
        disc(g, ink.word, 94, -127, 7)
      }
      for (const [x, y, w, rows] of BOARDS[n]) {
        const h = rows * 26 + 16
        for (const px of [x + 22, x + w - 34]) {
          box(g, body, px, y + h, 12, -y - h)
          box(g, dark, px + 8, y + h, 4, -y - h)
        }
        bar(g, body, 5, [x + 28, y + h + 60, x + w - 28, y + h + 6], false)
        box(g, body, x - 6, y - 6, w + 12, h + 12)
        box(g, dark, x, y, w, h)
        for (let i = 0; i < 4; i++) box(g, body, x + 20 + (i * (w - 48)) / 3, y - 18, 8, 14)
      }
      mist(g, ink, 442, 118, 170)
    },
    live(a, i, n) {
      const { g, ink, t, still, font } = a
      const [up, down] = [mix(ink.near, '#30d158', 0.27), mix(ink.near, '#ec4a57', 0.36)]
      BOARDS[n].forEach(([x, y, w, rows], b) => {
        const seed = i * 13.7 + b * 5.1
        // Once in a while the whole board says one thing.
        const cycle = t / 9 + hash(seed)
        const since = (cycle % 1) * 9
        const loud = !still && since < 2.6
        const h = rows * 26 + 16
        if (loud && since > 0.16) {
          g.fillStyle = ink.line
          g.font = `800 ${Math.min(h * 0.72, w * 0.36)}px ${font}`
          g.textAlign = 'center'
          g.textBaseline = 'middle'
          g.fillText(SHOUTS[Math.floor(cycle + seed) % SHOUTS.length], x + w / 2, y + h * 0.54)
          return
        }
        for (let row = 0; row < rows; row++) {
          const beat = t * 0.55 + hash(seed + row * 3.3)
          const now = Math.floor(beat)
          const flap = (beat - now) / 0.55
          const [r1, r2, r3] = [hash(seed + row), hash(seed + row * 2.1 + now), hash(seed + row * 1.3 + now * 0.7)]
          const tall = loud || flap < 0.07 ? 3 : 14
          const ry = y + 10 + row * 26 + (14 - tall) / 2 + 2
          box(g, ink.word, x + 10, ry, 26 + r1 * 34, tall)
          const goes = r2 > 0.46
          const ax = x + w * 0.46
          if (tall > 3) poly(g, goes ? up : down, ax, goes ? ry + 13 : ry + 1, ax + 8, goes ? ry + 1 : ry + 13, ax + 16, goes ? ry + 13 : ry + 1)
          box(g, goes ? up : down, x + w * 0.6, ry, 14 + r3 * (w * 0.4 - 30), tall)
        }
      })
    },
  },
  near: {
    speed: 0.52, lift: 0.26, base: 62, w: 420, h: 100, foot: FOOT, n: 3, solid: 0,
    paint(g, n, ink) {
      ground(g, ink, 422, FOOT)
      // Desks, screens, and phones that were put down in a hurry.
      for (let i = 0; i < 3; i++) {
        const x = 20 + i * 136 + hash(n * 3 + i) * 16
        if (hash(n * 5.3 + i) > 0.72) continue
        box(g, ink.near, x, -30, 104, 34)
        box(g, ink.near, x + 10, -76, 40, 32)
        box(g, ink.near, x + 26, -46, 8, 20)
        if (hash(n + i * 2.2) > 0.4) box(g, ink.near, x + 56, -68, 34, 27)
        box(g, ink.near, x + 70, -44, 6, 18)
        box(g, deep(ink), x + 14, -72, 32, 24)
      }
      const c = deep(ink)
      for (let i = 0; i < 4; i++) poly(g, c, i * 106 + 8, 74, i * 106 + 92, 74, i * 106 + 70, 150, i * 106 - 16, 150)
      for (let i = 0; i < 4; i++) poly(g, c, i * 106 + 40, 164, i * 106 + 124, 164, i * 106 + 94, 270, i * 106 + 6, 270)
    },
  },
  far_: [rocket, flock],
  stick: { at: 260, tall: 330, turn: 0, y: 20 },
  sign: { y: -178, by: 'posts' },
}

// ------------------------------------------------------------------ 3 AM: the city is up

const RAIL = -86
/** The big towers of one block: where, how wide, how high, and which. */
const blocks = (n: number, tall: number) =>
  ([[14, 92, 238], [128, 70, 150], [216, 108, 196], [342, 84, 270]] as const).flatMap(([x, w, h], i) =>
    (n === 1 && i === 2) || (n === 3 && i === 1) ? [] : [[x + hash(n + i) * 10, w, (h * (0.72 + hash(n * 4 + i) * 0.4) - 26) * tall * 0.94, n * 17 + i, 18 + hash(n + i * 2) * 50] as const],
  )

const night: Place = {
  *sky(g, w, sky, ink) {
    g.save()
    g.translate(0, -sky)
    stars(g, ink.moon, w, sky * 0.62, Math.round(20 + w / 34))
    g.restore()
    yield* moon(g, ink.moon, w * 0.7, -sky * 0.62, Math.min(w, sky) * 0.25)
    ramp(g, ink.band, 0, -330, w, 270, 11, true, 0.8)
    yield
    box(g, ink.band, 0, -61, w, 260)
  },
  far: {
    speed: 0.1, lift: 0.05, base: -14, w: 420, h: 330, foot: 150, n: 4,
    paint(g, n, ink, tall) {
      const c = house(ink, ink.far)
      let x = 4
      for (let i = 0; x < 390; i++) {
        const w = Math.min(420 - x - 4, 26 + hash(n * 9 + i) * 34)
        tower(g, c, x, w, (76 + hash(n * 7 + i * 1.7) * 150) * tall, n * 31 + i, 0.2, 5, 14 + hash(i + n) * 22)
        x += w + 3 + hash(i * 3 + n) * 9
      }
      // The line runs all the way through town.
      const rail = mix(ink.far, ink.near, 0.5)
      box(g, rail, 0, RAIL, 422, 9)
      for (let i = 0; i < 6; i++) {
        box(g, rail, i * 70, RAIL, 12, 90)
        disc(g, rail, i * 70 + 41, RAIL + 36, 0.1)
      }
      box(g, ink.far, 0, -26, 422, 176)
    },
  },
  mid: {
    speed: 0.27, lift: 0.13, base: 8, w: 470, h: 390, foot: 170, n: 4, solid: 2, low: [0, 0.58],
    paint(g, n, ink, tall) {
      const c = house(ink, ink.mid)
      for (const [x, w, top, seed, wick] of blocks(n, tall)) tower(g, c, x, w, top, seed, 0.13, 10, wick)
      if (n === 1) {
        // A water tank, for the plants on the balconies.
        box(g, c.body, 236, -128, 70, 130)
        for (const lx of [240, 268, 296]) box(g, c.body, lx, -168, 5, 44)
        box(g, c.body, 232, -216, 76, 52)
        poly(g, c.body, 226, -216, 270, -240, 314, -216)
        box(g, c.side, 286, -216, 22, 52)
      }
      mist(g, ink, 472, 130, 170)
    },
    // Somebody goes to bed. Somebody gets up to look at the chart.
    live({ g, ink, t, tall }, i, n) {
      blocks(n, tall).forEach(([x, w, top], k) => {
        const beat = t * 0.19 + hash(i * 2.3 + k)
        const at = Math.floor(beat)
        g.fillStyle = beat % 1 < 0.5 ? ink.lit : ink.mid
        window_(g, x, w, top, 10, 1 + Math.floor(hash(at * 1.7 + i + k) * 3), Math.floor(hash(at + k + i) * across(w, 10)))
      })
    },
  },
  near: {
    speed: 0.54, lift: 0.26, base: 60, w: 430, h: 110, foot: FOOT, n: 3, solid: 0,
    paint(g, n, ink) {
      ground(g, ink, 432, FOOT)
      const c = ink.near
      const d = deep(ink)
      for (let i = 0; i < 2; i++) {
        const x = 10 + i * 216
        const kind = Math.floor(hash(n * 3.7 + i * 1.9) * 4)
        box(g, c, x, -22, 190, 26)
        if (kind === 0) {
          box(g, c, x + 20, -58, 26, 40)
          box(g, c, x + 14, -64, 38, 8)
          bar(g, c, 3, [x + 110, -20, x + 110, -92])
          for (const y of [-90, -80, -70]) bar(g, c, 3, [x + 92, y, x + 128, y])
        } else if (kind === 1) {
          box(g, c, x + 60, -48, 70, 30)
          disc(g, d, x + 95, -34, 11)
          bar(g, d, 3, [x + 86, -34, x + 104, -34])
        } else if (kind === 2) {
          // Somebody's washing. It has been out since Tuesday.
          bar(g, c, 3, [x + 12, -18, x + 12, -84])
          bar(g, c, 3, [x + 172, -18, x + 172, -84])
          bar(g, c, 2, [x + 12, -80, x + 92, -66, x + 172, -80])
          poly(g, c, x + 40, -74, x + 72, -71, x + 72, -38, x + 40, -40)
          poly(g, c, x + 98, -72, x + 124, -74, x + 126, -30, x + 114, -30, x + 112, -56, x + 108, -30, x + 98, -30)
        } else poly(g, c, x + 30, -18, x + 30, -50, x + 90, -74, x + 90, -18)
        // The floors below, long since dark.
        for (let row = 0; row < 7; row++) for (let col = 0; col < 7; col++) if (hash(n * 11 + i * 5 + row * 2.3 + col * 7.9) > 0.45) box(g, d, x + 14 + col * 25, 40 + row * 34, 13, 18)
      }
    },
  },
  far_: [
    (a, u, n) => train(a, u, n, () => RAIL - 14, 8, 300),
    flock,
    (a, u, n) => train(a, u, n, () => RAIL - 14, 5, 360),
  ],
  stick: { at: 330, tall: 380, turn: 0, y: 30, dress: (g, h, ink) => {
    // Rooms to let, inside.
    for (let row = 0; row < 11; row++) for (let col = 0; col < 3; col++) if (hash(row * 3.7 + col * 1.9) > 0.45) box(g, ink.lit, -24 + col * 15, -h * 0.7 + row * h * 0.052 + (row > 6 ? h * 0.07 : 0), 7, 10)
  } },
  sign: { y: -186, by: 'posts' },
}

// ------------------------------------------------------------- WEEKEND: the beach

const SEA = -78
const palm = (g: G, ink: string, x: number, h: number, lean: number) => {
  bar(g, ink, 9, [x, 6, x + lean * 0.2, -h * 0.6, x + lean, -h])
  for (const [dx, dy, bend] of [[-62, -4, -34], [-50, 26, -26], [58, -8, -34], [54, 22, -24], [-22, -34, -30], [26, -36, -28], [8, 40, -4]]) {
    g.fillStyle = ink
    g.beginPath()
    g.moveTo(x + lean, -h)
    g.quadraticCurveTo(x + lean + dx * 0.5, -h + dy + bend, x + lean + dx, -h + dy + 14)
    g.quadraticCurveTo(x + lean + dx * 0.45, -h + dy + bend + 17, x + lean, -h + 4)
    g.fill()
  }
}
const hut = (g: G, c: House, x: number, w: number, h: number, striped: boolean) => {
  box(g, c.body, x, -h, w, h + 4)
  if (striped) for (let i = 0; i < w - 6; i += 16) box(g, c.dark, x + i, -h, 8, h)
  poly(g, c.body, x - 8, -h, x + w / 2, -h - w * 0.52, x + w + 8, -h)
  box(g, c.side, x + w - 10, -h, 10, h)
  box(g, c.side, x + w * 0.3, -h * 0.66, w * 0.36, h * 0.66)
  disc(g, c.side, x + w / 2, -h - w * 0.16, 6)
}
const parasol = (g: G, ink: string, x: number, h: number) => {
  bar(g, ink, 4, [x, 4, x, -h - 12])
  poly(g, ink, x - 9, -h * 0.34, x - 4, -h, x + 4, -h, x + 9, -h * 0.34)
}
const lounger = (g: G, ink: string, x: number, y: number) => {
  bar(g, ink, 5, [x, y - 34, x + 26, y - 14, x + 78, y - 12], false)
  bar(g, ink, 4, [x + 22, y - 14, x + 16, y])
  bar(g, ink, 4, [x + 70, y - 12, x + 74, y])
}

const weekend: Place = {
  *sky(g, w, sky, ink, tall) {
    ramp(g, ink.band, 0, -sky * 0.8, w, sky * 0.8 + SEA, 13, true, 0.62)
    yield
    // Going down, and in no hurry.
    yield* moon(g, ink.moon, w * 0.66, SEA - 40 * tall, Math.min(w, sky) * 0.38)
    const water = mix(ink.paper, ink.far, 0.55)
    box(g, water, 0, SEA, w, 300)
    box(g, ink.band, 0, SEA, w, 2)
    for (let i = 0; i < 26; i++) box(g, mix(water, ink.band, 0.5), hash(i) * w, SEA + 8 + hash(i + 0.5) * 60, 20 + hash(i + 0.2) * 46, 2)
  },
  // The moon on the water, in strokes.
  behind({ g, ink, w, sky, t, still }) {
    const r = Math.min(w, sky) * 0.38
    const s = still ? 0 : Math.floor(t * 2.5)
    g.fillStyle = ink.moon
    g.beginPath()
    for (let i = 0; i < 8; i++) {
      const wide = r * (1.5 - i * 0.16) * (0.55 + hash(i * 3.1 + s) * 0.45)
      g.rect(w * 0.66 - wide / 2 + (hash(i + s * 1.7) - 0.5) * 26, SEA + 7 + i * 9, wide, 3.4 - i * 0.2)
    }
    g.fill()
  },
  far: {
    speed: 0.09, lift: 0.04, base: 0, w: 560, h: 250, foot: 60, n: 3,
    paint(g, n, ink, tall) {
      const c = house(ink, ink.far)
      const boat = (x: number, h: number) => {
        poly(g, c.body, x - 30, SEA, x + 32, SEA, x + 24, SEA + 12, x - 24, SEA + 12)
        bar(g, c.body, 3, [x, SEA, x, SEA - h])
        poly(g, c.body, x + 4, SEA - h + 6, x + 4, SEA - 8, x + 26, SEA - 8)
        poly(g, c.dark, x - 4, SEA - h * 0.8, x - 4, SEA - 8, x - 20, SEA - 8)
      }
      if (n === 0) {
        // The headland, and a light that nobody needs tonight.
        poly(g, c.body, 40, SEA + 8, 90, SEA - 34, 170, SEA - 52, 240, SEA - 44, 330, SEA - 20, 390, SEA + 8)
        poly(g, c.body, 156, SEA - 46, 163, SEA - 96 * tall - 40, 187, SEA - 96 * tall - 40, 194, SEA - 46)
        poly(g, c.dark, 160, SEA - 74, 163, SEA - 98, 187, SEA - 98, 190, SEA - 74)
        box(g, c.body, 158, SEA - 96 * tall - 46, 34, 7)
        box(g, ink.lit, 166, SEA - 96 * tall - 62, 18, 16)
        poly(g, c.body, 160, SEA - 96 * tall - 62, 175, SEA - 96 * tall - 78, 190, SEA - 96 * tall - 62)
        boat(480, 66)
      } else if (n === 1) {
        boat(120, 84)
        boat(330, 58)
        boat(420, 72)
      } else {
        poly(g, c.body, 210, SEA + 8, 250, SEA - 26, 330, SEA - 40, 420, SEA - 30, 500, SEA + 8)
        for (let i = 0; i < 5; i++) hut(g, { ...c, side: c.dark }, 270 + i * 34, 24, 26 + hash(i) * 12, false)
        for (let i = 0; i < 5; i++) box(g, c.body, 270 + i * 34, SEA - 58 - hash(i) * 12, 24, 40)
        boat(80, 62)
      }
    },
  },
  mid: {
    speed: 0.27, lift: 0.13, base: 14, w: 480, h: 290, foot: 170, n: 4, solid: 2, low: [2, 1],
    paint(g, n, ink, tall, font) {
      const c = house(ink, ink.mid)
      // Dunes under everything.
      g.fillStyle = ink.mid
      g.beginPath()
      g.moveTo(0, 170)
      g.lineTo(0, -46)
      g.bezierCurveTo(120, -46, 150, -72, 250, -66)
      g.bezierCurveTo(350, -60, 370, -46, 482, -46)
      g.lineTo(482, 170)
      g.fill()
      g.save()
      g.translate(0, -58)
      if (n === 0) {
        for (let i = 0; i < 4; i++) hut(g, c, 60 + i * 84, 58, 70 + (i % 2) * 8, i % 2 === 0)
        palm(g, c.body, 440, 150 * tall, -26)
      } else if (n === 1) {
        // The kiosk. Back on Monday.
        box(g, c.body, 120, -96, 190, 100)
        for (let i = 0; i < 6; i++) box(g, c.dark, 134, -78 + i * 11, 124, 5)
        box(g, c.side, 280, -96, 30, 100)
        for (let i = 0; i < 9; i++) disc(g, i % 2 ? c.side : c.body, 118 + i * 24, -96, 13, 15, 0, Math.PI)
        box(g, c.body, 106, -112, 220, 17)
        box(g, c.body, 146, -150, 138, 34)
        g.font = `800 25px ${font}`
        g.textAlign = 'center'
        g.fillStyle = ink.word
        g.fillText('CLOSED', 215, -124)
        palm(g, c.body, 52, 190 * tall, 30)
        parasol(g, c.body, 376, 84)
        lounger(g, c.body, 392, 2)
      } else if (n === 2) {
        parasol(g, c.body, 70, 88)
        lounger(g, c.body, 88, 2)
        parasol(g, c.body, 206, 88)
        lounger(g, c.body, 224, 2)
        // The lifeguard has the weekend off as well.
        for (const [a, b] of [[338, 352], [420, 406]]) bar(g, c.body, 6, [a, 4, b, -118])
        for (const y of [-30, -62, -92]) bar(g, c.body, 4, [340, y, 418, y])
        box(g, c.body, 340, -160, 78, 46)
        poly(g, c.body, 326, -160, 379, -190, 432, -160)
      } else {
        palm(g, c.body, 90, 170 * tall, 34)
        palm(g, c.body, 150, 126 * tall, -30)
        for (let i = 0; i < 2; i++) hut(g, c, 250 + i * 88, 62, 78, i === 0)
        // Boards nobody is riding.
        for (const x of [432, 450]) disc(g, c.body, x, -44, 7, 50)
      }
      g.restore()
      mist(g, ink, 482, 104, 170)
    },
  },
  near: {
    speed: 0.52, lift: 0.26, base: 64, w: 430, h: 96, foot: FOOT, n: 3, solid: 0,
    paint(g, n, ink) {
      ground(g, ink, 432, FOOT)
      g.fillStyle = ink.near
      g.beginPath()
      g.moveTo(0, 6)
      g.lineTo(0, -10)
      g.bezierCurveTo(90, -10, 120, -40 - n * 5, 210, -36)
      g.bezierCurveTo(300, -32, 330, -10, 432, -10)
      g.lineTo(432, 6)
      g.fill()
      for (let i = 0; i < 7; i++) {
        const x = 120 + hash(n * 7 + i) * 190
        for (const d of [-9, -2, 6]) bar(g, ink.near, 2.6, [x, -26, x + d * 0.4, -46, x + d * 1.6, -58 - hash(i + d) * 12])
      }
      if (n === 1) {
        // A castle, with a flag on it.
        for (const [x, h] of [[330, 26], [346, 40], [366, 26]]) box(g, ink.near, x, -h - 6, 16, h + 10)
        bar(g, ink.near, 2.6, [354, -40, 354, -68])
        poly(g, ink.near, 354, -68, 372, -61, 354, -54)
      } else if (n === 2) for (let i = 0; i < 4; i++) bar(g, ink.near, 5, [30 + i * 26, 0, 32 + i * 26, -44])
      if (n === 2) bar(g, ink.near, 3, [16, -32, 124, -28])
      for (let i = 0; i < 6; i++) {
        const [x, y] = [hash(n + i * 1.3) * 300, 50 + i * 40]
        bar(g, deep(ink), 4, [x, y, x + 62, y - 13, x + 124, y])
      }
    },
  },
  far_: [
    // Out for a sail, and in the wrong direction.
    ({ g, ink, w, t }, u) => {
      const x = w + 60 - u * 58
      const tip = Math.sin(step(t, 6) * 1.6) * 0.05
      g.save()
      g.translate(x, SEA + 14)
      g.rotate(tip)
      poly(g, ink.near, -38, -4, 40, -4, 28, 12, -28, 12)
      poly(g, ink.far, 5, -104, 5, -9, 42, -9)
      poly(g, ink.word, -2, -96, -2, -9, -34, -9)
      bar(g, ink.near, 3, [1, -4, 1, -108])
      g.restore()
    },
    flock,
  ],
  stick: { at: 220, tall: 330, turn: 1.12, y: 60 },
  sign: { y: -178, by: 'posts' },
}

// ------------------------------------------------------------ CRAB MARKET: sideways

const FINGER = new Path2D('M-10 8C-42-10-66-60-38-132C-36-92-14-66 18-48C26-26 14 4-10 8Z')
const claw = (g: G, body: string, dark: string, x: number, k: number, turn: number, open_: number) => {
  g.save()
  g.translate(x, 0)
  g.rotate(turn)
  g.scale(k, Math.abs(k))
  // The thumb is the part that moves.
  g.fillStyle = body
  g.beginPath()
  g.moveTo(-34, 6)
  g.bezierCurveTo(-60, -50, -50, -96, -34, -124)
  g.bezierCurveTo(-30, -150, -6, -160, 14, -158)
  g.bezierCurveTo(26, -190, 24, -226, 4, -262)
  g.bezierCurveTo(64, -236, 86, -178, 62, -138)
  g.bezierCurveTo(64, -90, 48, -40, 38, 6)
  g.fill()
  g.fillStyle = dark
  g.beginPath()
  g.moveTo(38, 6)
  g.bezierCurveTo(48, -40, 64, -90, 62, -138)
  g.bezierCurveTo(72, -154, 74, -176, 66, -198)
  g.bezierCurveTo(56, -150, 36, -120, 30, -84)
  g.bezierCurveTo(26, -50, 22, -20, 14, 6)
  g.fill()
  for (const y of [-34, -62]) bar(g, dark, 5, [-42, y, -10, y - 10, 30, y + 2])
  g.translate(-22, -134)
  g.rotate(-open_)
  shape(g, body, FINGER)
  g.restore()
}
const shell = (g: G, body: string, dark: string, x: number, y: number, rx: number, ry: number) => {
  disc(g, body, x, y, rx, ry, Math.PI, TAU)
  for (let i = -3; i <= 3; i++) {
    const a = -Math.PI / 2 + i * 0.36
    const [px, py] = [x + Math.cos(a) * rx, y + Math.sin(a) * ry]
    poly(g, body, px - 12, py + 7, px + Math.cos(a) * 17, py + Math.sin(a) * 17, px + 12, py + 7)
  }
  for (const u of [0.72, 0.42]) {
    g.strokeStyle = dark
    g.lineWidth = 6
    g.beginPath()
    g.ellipse(x, y, rx * u, ry * u, 0, Math.PI * 1.06, Math.PI * 1.94)
    g.stroke()
  }
}

const crab: Place = {
  *sky(g, w, sky, ink) {
    yield* moon(g, ink.moon, w * 0.72, -sky * 0.62, Math.min(w, sky) * 0.25, { phase: 0.35 })
    // Everything lies flat. That is the trouble with it.
    for (let i = 0; i < 5; i++) {
      ramp(g, ink.band, 0, -sky * 0.52 + i * sky * 0.1, w, sky * 0.075, 10, true, 0.3 + i * 0.12)
      yield
    }
    box(g, ink.band, 0, -52, w, 260)
  },
  far: {
    speed: 0.08, lift: 0.05, base: -10, w: 620, h: 230, foot: 150, n: 3,
    paint(g, n, ink, tall) {
      const dark = mix(ink.far, ink.near, 0.35)
      const at = [[[150, 130, 96], [430, 170, 150]], [[210, 180, 172], [500, 92, 74]], [[120, 96, 76], [330, 120, 118], [530, 80, 92]]][n]
      for (const [x, rx, ry] of at) {
        // Legs folded at the sides, like a row of pylons.
        for (const side of [-1, 1]) for (let i = 0; i < 3; i++) bar(g, ink.far, 13 - i * 2, [x + side * rx * 0.72, -ry * 0.2, x + side * (rx + 8 + i * 13), -ry * (0.62 - i * 0.17) * tall, x + side * (rx + 22 + i * 15), 0])
        shell(g, ink.far, dark, x, 4, rx, ry * tall)
      }
      box(g, ink.far, 0, -16, 622, 166)
    },
  },
  mid: {
    speed: 0.25, lift: 0.13, base: 10, w: 520, h: 330, foot: 170, n: 3, solid: 2, low: [0, 0.62],
    paint(g, n, ink, tall) {
      const c = ink.mid
      // Rock pools, and what the tide left.
      const rocks = [[[60, 70, 58], [300, 90, 40]], [[400, 110, 70]], [[220, 74, 86], [440, 60, 44]]][n]
      for (const [x, rx, ry] of rocks) poly(g, c, x - rx, 6, x - rx * 0.8, -ry * 0.7, x - rx * 0.3, -ry, x + rx * 0.25, -ry * 0.86, x + rx * 0.74, -ry * 0.94, x + rx, 6)
      if (n === 1) {
        // An arch of rock.
        g.fillStyle = c
        g.beginPath()
        g.moveTo(40, 6)
        g.bezierCurveTo(52, -120 * tall, 120, -170 * tall, 190, -150 * tall)
        g.bezierCurveTo(250, -130 * tall, 262, -60, 274, 6)
        g.lineTo(222, 6)
        g.bezierCurveTo(214, -60, 196, -98 * tall, 156, -98 * tall)
        g.bezierCurveTo(116, -98 * tall, 104, -50, 100, 6)
        g.fill()
      }
      if (n === 2) for (let i = 0; i < 5; i++) bar(g, c, 7, [60 + i * 17, 0, 40 + i * 22, -50, 64 + i * 17, -90 - hash(i) * 50])
      mist(g, ink, 522, 112, 170)
    },
    // Claws the size of hills. They open. They close. Net change: none.
    under({ g, ink, t, tall }, i, n) {
      const dark = mix(ink.mid, ink.near, 0.5)
      const beat = step(t, 12) * 0.9 + hash(i) * 6
      const snap = 0.12 + 0.46 * clamp(Math.sin(beat) * 2.2 + 0.4)
      const side = Math.sin(step(t, 8) * 0.8 + i) * 16
      if (n === 0) claw(g, ink.mid, dark, 200 + side, 0.94 * tall, 0.1, snap)
      if (n !== 1) claw(g, ink.mid, dark, 372 + side, -0.78 * tall, -0.14, 0.6 - snap)
      else claw(g, ink.mid, dark, 340 + side, 1.06 * tall, 0.16, snap)
    },
  },
  near: {
    speed: 0.52, lift: 0.26, base: 64, w: 440, h: 90, foot: FOOT, n: 3, solid: 0,
    paint(g, n, ink) {
      ground(g, ink, 442, FOOT)
      for (let i = 0; i < 4; i++) {
        const [x, r] = [40 + i * 104 + hash(n * 3 + i) * 30, 26 + hash(n + i * 2.1) * 34]
        poly(g, ink.near, x - r, 4, x - r * 0.7, -r * 0.66, x - r * 0.1, -r, x + r * 0.6, -r * 0.7, x + r, 4)
        if (hash(n + i * 5.7) > 0.5) for (const d of [-12, 0, 12]) bar(g, ink.near, 5, [x + d, -r * 0.6, x + d * 1.7, -r - 12, x + d, -r - 28])
      }
      for (let i = 0; i < 5; i++) {
        const [x, y, r] = [50 + hash(n * 2 + i) * 330, 58 + i * 48, 34 + hash(i + n) * 44]
        disc(g, deep(ink), x, y, r, r * 0.24)
        box(g, ink.near, x - r * 0.5, y - 3, r * 0.7, 3)
      }
    },
  },
  far_: [
    // One of them goes for a walk. To the right. Then to the left.
    ({ g, ink, w, t, tall }, u, n) => {
      const x = w * (0.2 + 0.3 * hash(n)) + Math.sin(u * 0.66) * w * 0.3
      const k = 0.92 * tall
      const s = Math.floor(t * 9)
      const lift = (i: number) => ((s + i) % 3 === 0 ? 9 : 0)
      const rise = Math.min(1, u / 0.7, (EVENT_S - u) / 0.7)
      if (rise <= 0) return
      g.save()
      g.translate(x, -28 + (1 - rise) * 190 * k - (s % 2) * 3)
      g.scale(k, k)
      const c = ink.word
      for (const side of [-1, 1]) for (let i = 0; i < 3; i++) bar(g, c, 9 - i, [side * 54, -44, side * (92 + i * 13), -74 + i * 16 - lift(i), side * (100 + i * 22), 4 - lift(i + (side > 0 ? 1 : 0))])
      disc(g, c, 0, -52, 78, 44)
      for (const side of [-1, 1]) {
        bar(g, c, 12, [side * 52, -74, side * 92, -92, side * 84, -122])
        disc(g, c, side * 84, -140, 19, 25)
        poly(g, ink.band, side * 84, -140, side * 74, -172, side * 96, -172)
        bar(g, c, 5, [side * 18, -88, side * 20, -108])
      }
      ramp(g, ink.far, -78, -52, 156, 44, 7, true, 0.5)
      g.restore()
    },
    flock,
  ],
  stick: { at: 240, tall: 330, turn: -0.2, y: 24 },
  sign: { y: -176, by: 'posts', each: i => [i % 2 ? 7 : 0, 0] },
}

// ------------------------------------------------------------- BULL RUN: the herd

const BULL = new Path2D('M8 66C2 40 30 26 66 30C96 32 118 28 138 12C158-2 190 2 204 22C214 30 226 34 240 44C254 54 268 72 268 84C264 94 250 94 240 88C228 86 218 88 210 96C200 112 186 122 168 122C136 118 104 112 74 116C48 124 24 118 14 100C8 90 8 78 8 66Z')
const HORN = new Path2D('M222 38C232 30 246 26 252 8C262 24 256 44 236 50Z')
/** Hind and front legs, two of each: thigh and shin, for four drawings of a gallop. */
const GALLOP: readonly (readonly [number, number])[][] = [
  [[0.9, 1.25], [0.6, 1.1], [-0.95, -0.7], [-0.65, -0.35]],
  [[0.35, 1.3], [0.05, 0.9], [-0.35, 0.35], [-0.1, 0.8]],
  [[-0.55, 0.1], [-0.8, -0.2], [0.5, 1.25], [0.75, 1.5]],
  [[-0.1, 0.45], [-0.35, 0.2], [-0.05, 1.2], [-0.5, 0.5]],
]
const bull = (g: G, ink: string, rim: string, x: number, y: number, k: number, frame: number) => {
  g.save()
  g.translate(x, y - [8, 14, 6, 0][frame] * k)
  g.scale(k, k)
  g.translate(-130, -178)
  GALLOP[frame].forEach(([a, b], i) => {
    const [hx, hy] = i < 2 ? [36 + i * 10, 96] : [170 + (i - 2) * 12, 104]
    const [kx, ky] = [hx - Math.sin(a) * 40, hy + Math.cos(a) * 40]
    bar(g, ink, i < 2 ? 22 : 18, [hx, hy, kx, ky])
    bar(g, ink, 10, [kx, ky, kx - Math.sin(b) * 40, ky + Math.cos(b) * 40])
  })
  // The moon is on their backs.
  g.translate(2, -7)
  shape(g, rim, BULL)
  g.translate(-2, 7)
  shape(g, ink, BULL)
  shape(g, rim, HORN)
  bar(g, ink, 6, [12, 52, -22, 40 + frame * 6, -40, 58 - frame * 9])
  g.restore()
}

const bullRun: Place = {
  *sky(g, w, sky, ink) {
    // Closer than it has ever been.
    yield* moon(g, ink.moon, w * 0.64, -sky * 0.56, Math.min(w, sky) * 0.44)
    ramp(g, ink.band, 0, -300, w, 230, 11, true, 0.8)
    yield
    box(g, ink.band, 0, -71, w, 280)
  },
  far: {
    speed: 0.1, lift: 0.05, base: 20, w: 300, h: 300, foot: 330, n: 4, trend: -0.17,
    paint(g, n, ink, tall) {
      const c = house(ink, ink.far)
      let x = 6
      for (let i = 0; x < 268; i++) {
        const w = 34 + hash(n * 9 + i) * 26
        tower(g, c, x, w, (110 + i * 22 + hash(n * 5 + i) * 60) * tall, n * 23 + i, 0.08, 6, 20 + hash(i + n) * 24)
        x += w + 8
      }
      box(g, ink.far, 0, -30, 302, 362)
    },
  },
  // Everybody is running the same way. It must be right.
  among({ g, ink, w, t, gone, tall }) {
    for (const [body, rim, many, gap, k, y, fast] of [[mix(ink.far, ink.band, 0.5), ink.word, 3, 350, 0.66, -168, 30], [ink.mid, ink.moon, 3, 470, 1.06, -92, 48]] as const) {
      const span = Math.max(w + 420, many * gap)
      const n = Math.ceil(span / gap)
      for (let i = 0; i < n; i++) {
        const x = ((i * gap + hash(i * 3.1 + k) * 110 + t * fast - gone * 0.03) % span + span) % span - 200
        if (x > w + 160) continue
        bull(g, body, rim, x, (y - hash(i + k) * 18) * (0.5 + tall * 0.5), k * (0.6 + tall * 0.4), Math.floor(t * 11 + i * 1.7) % 4)
      }
    }
  },
  mid: {
    speed: 0.27, lift: 0.13, base: 10, w: 460, h: 260, foot: 170, n: 3, solid: 2, low: [0, 0.6],
    paint(g, n, ink, tall) {
      const c = house(ink, mix(ink.mid, ink.near, 0.3))
      // What they kick up.
      for (let i = 0; i < 9; i++) {
        const [x, r] = [24 + i * 52, 26 + hash(n * 5 + i) * 26]
        disc(g, c.body, x, -44 - hash(n + i * 1.3) * 16, r, r * 0.8)
      }
      if (n === 0) {
        tower(g, c, 60, 66, 190 * tall, 2, 0.08, 9)
        box(g, c.body, 300, -170, 116, 80)
        for (const x of [320, 388]) box(g, c.body, x, -96, 10, 100)
        poly(g, ink.word, 358, -160, 390, -128, 370, -128, 370, -100, 346, -100, 346, -128, 326, -128)
      } else if (n === 1) {
        // Still building. They have sold every floor.
        box(g, c.body, 210, -230 * tall, 11, 232 * tall)
        box(g, c.body, 130, -230 * tall, 210, 9)
        poly(g, c.body, 210, -230 * tall, 221, -230 * tall, 216, -262 * tall)
        bar(g, c.body, 3, [216, -258 * tall, 330, -228 * tall])
        bar(g, c.body, 3, [216, -258 * tall, 136, -228 * tall])
        bar(g, c.body, 2.5, [312, -226 * tall, 312, -160 * tall])
        box(g, c.body, 298, -162 * tall, 28, 34)
      } else tower(g, c, 340, 74, 160 * tall, 7, 0.08, 9)
      mist(g, ink, 462, 96, 170)
    },
  },
  near: {
    speed: 0.54, lift: 0.26, base: 62, w: 420, h: 90, foot: FOOT, n: 2, solid: 0,
    paint(g, n, ink) {
      ground(g, ink, 422, FOOT)
      // The fence did what it could.
      for (let i = 0; i < 6; i++) {
        const lean = (hash(n * 3 + i) - 0.4) * 26
        bar(g, ink.near, 8, [30 + i * 70, 4, 30 + i * 70 + lean, -48], false)
      }
      bar(g, ink.near, 6, [0, -30, 130, -34 + n * 12, 250, -22], false)
      bar(g, ink.near, 6, [300, -18, 422, -30], false)
      for (let i = 0; i < 4; i++) for (let row = 0; row < 3; row++) poly(g, deep(ink), 20 + i * 106 + row * 30, 90 + row * 74, 46 + i * 106 + row * 30, 62 + row * 74, 72 + i * 106 + row * 30, 90 + row * 74, 72 + i * 106 + row * 30, 104 + row * 74, 46 + i * 106 + row * 30, 78 + row * 74, 20 + i * 106 + row * 30, 104 + row * 74)
    },
  },
  far_: [rocket, rocket, flock],
  // On its pad. Not for long.
  stick: { at: 60, tall: 300, turn: 0.1, y: 0, pose: ({ still }, _i, x) => {
    const go = still ? 0 : clamp((560 - x) / 900) * 5.2
    return [go ** 2 * 6, -(go ** 2) * 62, 0]
  } },
  sign: { y: -196, by: 'posts', each: i => [-i * 4, -0.035] },
}

// ----------------------------------------------------------- FLASH CRASH: the city falls

const broken = (g: G, c: House, x: number, w: number, top: number, seed: number) => {
  tower(g, c, x, w, top, seed, 0.07, 9, 10)
  // A piece is missing, and there is a crack all the way down.
  g.globalCompositeOperation = 'destination-out'
  poly(g, c.body, x + w * 0.5, -top - 60, x + w + 4, -top - 60, x + w + 4, -top + 52, x + w * 0.8, -top + 30, x + w * 0.7, -top + 44, x + w * 0.56, -top + 8)
  g.globalCompositeOperation = 'source-over'
  bar(g, c.side, 5, [x + w * 0.62, -top + 30, x + w * 0.34, -top + 66, x + w * 0.52, -top + 92, x + w * 0.24, -top + 140], false)
}

const crash: Place = {
  *sky(g, w, sky, ink) {
    yield* moon(g, ink.moon, w * 0.76, -sky * 0.68, Math.min(w, sky) * 0.2, { crack: ink.paper })
    ramp(g, ink.band, 0, -sky * 0.95, w, sky * 0.95 - 60, 14, true, 0.55)
    yield
    // The line everybody will be talking about.
    const at = [-20, -sky * 0.8, w * 0.12, -sky * 0.86, w * 0.2, -sky * 0.72, w * 0.27, -sky * 0.77, w * 0.42, -sky * 0.46, w * 0.5, -sky * 0.52, w * 0.72, -90]
    bar(g, ink.band, 26, at, false)
    poly(g, ink.band, w * 0.72 + 44, -52, w * 0.72 - 56, -98, w * 0.72 + 36, -152)
  },
  // The paperwork.
  behind({ g, ink, w, sky, t, still }) {
    if (still) return
    g.fillStyle = ink.word
    for (let i = 0; i < 16; i++) {
      const y = -sky + ((hash(i) * sky + t * (54 + hash(i + 0.5) * 60)) % (sky + 20))
      const x = hash(i * 1.7) * w + Math.sin(t * 1.3 + i) * 26
      const flat = Math.abs(Math.sin(step(t, 8) * 3 + i))
      g.fillRect(x, y, 13, 3 + flat * 13)
    }
  },
  far: {
    speed: 0.1, lift: 0.05, base: 30, w: 330, h: 260, foot: 330, n: 3, trend: 0.2,
    paint(g, n, ink, tall) {
      const c = house(ink, ink.far)
      let x = 20
      for (let i = 0; x < 280; i++) {
        const w = 32 + hash(n * 9 + i) * 30
        g.save()
        g.translate(x + w / 2, 0)
        g.rotate((hash(n * 3 + i * 1.9) - 0.42) * 0.3)
        tower(g, c, -w / 2, w, (90 + hash(n * 5 + i) * 130) * tall, n * 23 + i, 0.06, 6, 12 + hash(i + n) * 20)
        g.restore()
        x += w + 12
      }
      box(g, ink.far, 0, -30, 332, 362)
    },
  },
  mid: {
    speed: 0.27, lift: 0.13, base: 30, w: 236, h: 330, foot: 120, n: 4, slim: 176, sunk: 56,
    paint(g, n, ink, tall) {
      const c = house(ink, ink.mid)
      const w = 92 + hash(n * 2.7) * 40
      broken(g, c, 118 - w / 2, w, (170 + hash(n * 3.3) * 110) * tall, n * 7 + 2)
    },
    // One after the other, just as they are passed.
    pose({ w, still }, i, x) {
      const when = w * (0.42 + hash(i) * 0.4)
      const p = clamp((when - x) / 190)
      const side = hash(i * 2.3) > 0.4 ? 1 : -1
      const shiver = p > 0 && p < 0.2 && !still ? Math.sin(p * 160) * 2 : 0
      return [shiver, p * p * 210, side * p * p * 0.46]
    },
  },
  near: {
    speed: 0.54, lift: 0.26, base: 62, w: 420, h: 190, foot: FOOT, n: 3, solid: 55,
    paint(g, n, ink) {
      ramp(g, ink.near, 0, -180, 422, 126, 10)
      box(g, ink.near, 0, -55, 422, FOOT + 59)
      // Rubble.
      for (let i = 0; i < 6; i++) {
        const [x, r] = [30 + i * 66 + hash(n + i) * 24, 20 + hash(n * 3 + i) * 26]
        g.save()
        g.translate(x, -52)
        g.rotate(hash(n * 5 + i) * 1.5)
        box(g, ink.near, -r, -r * 0.7, r * 2, r * 1.4)
        g.restore()
      }
      for (let i = 0; i < 9; i++) {
        const [x, y, r] = [20 + hash(n * 2 + i) * 370, 40 + i * 27, 12 + hash(n + i * 3) * 24]
        g.save()
        g.translate(x, y)
        g.rotate(hash(n * 7 + i) * 3)
        box(g, deep(ink), -r, -r * 0.5, r * 2, r)
        g.restore()
      }
    },
  },
  mid_: [
    // A helicopter, leaving.
    ({ g, ink, w, sky, t }, u) => {
      const [x, y] = [-90 + u * (w + 200) * 0.15, -sky * 0.56 - u * 9 + Math.sin(step(t, 8) * 2) * 4]
      if (x > w + 90) return
      g.save()
      g.translate(x, y)
      g.rotate(0.1)
      disc(g, ink.near, 0, 0, 30, 17)
      poly(g, ink.near, -20, -9, -86, -8, -86, -2, -20, 7)
      poly(g, ink.near, -92, -20, -78, -20, -80, 4, -90, 4)
      box(g, ink.near, -3, -26, 5, 12)
      bar(g, ink.near, 3, [-22, 24, 24, 24])
      bar(g, ink.near, 2.5, [-10, 14, -12, 24])
      bar(g, ink.near, 2.5, [10, 14, 12, 24])
      const wide = Math.floor(t * 12) % 2 ? 66 : 26
      box(g, ink.near, -wide, -28, wide * 2, 4)
      g.restore()
    },
  ],
  far_: [comet],
  // Upside down, like everything else.
  stick: { at: 80, tall: 300, turn: 2.75, y: -140, pose: ({ w, still }, _i, x) => [0, still ? 0 : clamp((w * 0.8 - x) / 300) ** 2 * 300, still ? 0 : (w - x) * 0.0006] },
  sign: { y: -178, by: 'none', each: i => [[0, 7, -3, 12, 20, 0, 5, 16, 9, 30, 22][i % 11], [0, 0.05, -0.04, 0.09, 0.16, -0.02, 0.05, -0.1, 0.06, 0.2, 0.1][i % 11]] },
}

// ---------------------------------------------------------- BEAR MARKET: it is asleep

const BEAR = new Path2D('M20 6C-10-60 6-168 96-214C190-258 300-236 392-226C470-218 520-262 604-280C684-294 742-262 782-226C800-214 812-210 826-210C826-236 850-252 872-242C888-236 892-220 890-206C930-190 958-158 984-134C1012-118 1046-114 1062-98C1078-80 1070-56 1046-50C1010-42 980-44 954-40C1000-44 1062-40 1086-24C1098-14 1096 0 1086 6Z')
const pine = (g: G, ink: string, snow: string, x: number, h: number) => {
  box(g, ink, x - 4, -h * 0.2, 8, h * 0.2 + 6)
  for (const [y, w] of [[0.16, 0.3], [0.4, 0.23], [0.64, 0.16]]) {
    poly(g, ink, x - h * w, -h * y, x, -h * (y + 0.4), x + h * w, -h * y)
    poly(g, snow, x - h * w * 0.42, -h * (y + 0.23), x, -h * (y + 0.4), x + h * w * 0.3, -h * (y + 0.28), x - h * w * 0.02, -h * (y + 0.25))
  }
}

const bearMarket: Place = {
  fixed: true,
  *sky(g, w, sky, ink, tall) {
    yield* moon(g, ink.moon, w * 0.8, -sky * 0.74, Math.min(w, sky) * 0.13)
    ramp(g, ink.band, 0, -sky * 0.9, w, sky * 0.9 - 90, 13, true, 0.75)
    yield
    box(g, ink.band, 0, -91, w, 300)
    // Mountains, a long way back, with nobody on them.
    const c = mix(ink.band, ink.paper, 0.6)
    const n = Math.ceil(w / 210) + 1
    for (let i = 0; i < n; i++) {
      const [x, h] = [i * 210 - 60, (170 + hash(i * 1.9) * 130) * tall]
      poly(g, c, x - 170, 0, x - 60, -h * 0.66, x - 30, -h * 0.6, x + 20, -h, x + 74, -h * 0.62, x + 104, -h * 0.68, x + 210, 0)
      poly(g, ink.moon, x - 14, -h * 0.79, x + 20, -h, x + 48, -h * 0.79, x + 28, -h * 0.84, x + 16, -h * 0.76, x + 4, -h * 0.84)
    }
  },
  far: {
    speed: 0.075, lift: 0.05, base: -4, w: 1180, h: 330, foot: 130, n: 2,
    paint(g, n, ink, tall) {
      const snow = mix(ink.moon, ink.band, 0.35)
      if (n === 0) {
        // One bear. It takes up the whole valley.
        g.save()
        g.translate(30, -10)
        g.scale(1.02, 0.96 * tall)
        shape(g, snow, BEAR)
        g.clip(BEAR)
        g.translate(-7, 13)
        shape(g, ink.far, BEAR)
        // Fur, in cuts. A shoulder, a haunch.
        const cut = mix(ink.far, ink.near, 0.45)
        for (const [x0, y0, x1, y1, x2, y2] of [[96, -150, 210, -160, 236, -30], [610, -200, 700, -170, 690, -40], [830, -176, 836, -120, 800, -80], [906, -120, 960, -84, 1040, -84]]) bar(g, cut, 7, [x0, y0, x1, y1, x2, y2])
        for (let i = 0; i < 26; i++) {
          const [x, y] = [120 + hash(i) * 620, -190 + hash(i * 1.7) * 130]
          poly(g, cut, x, y, x + 7, y + 20, x + 14, y)
        }
        // Shut. It has been shut since the spring.
        bar(g, cut, 6, [930, -140, 944, -134, 958, -140])
        disc(g, cut, 1056, -92, 13, 9)
        ramp(g, cut, 0, -110, 1110, 104, 9, true, 0.8)
        g.restore()
      } else
        for (let i = 0; i < 9; i++) {
          const [x, h] = [40 + i * 130, (90 + hash(i * 2.3) * 90) * tall]
          poly(g, snow, x - 90, 0, x, -h, x + 100, 0)
          poly(g, ink.far, x - 82, 10, x + 10, -h + 24, x + 32, -h * 0.72, x + 110, 10)
        }
      box(g, ink.far, 0, -12, 1182, 142)
    },
    // In. Out. For as long as it takes.
    pose: ({ t }, i) => [0, i % 2 ? 0 : Math.round(Math.sin(t * 1.15) * 3) - 3, 0],
  },
  mid: {
    speed: 0.26, lift: 0.13, base: 8, w: 430, h: 220, foot: 170, n: 4, solid: 2,
    paint(g, n, ink) {
      const [c, snow] = [ink.mid, mix(ink.mid, ink.moon, 0.42)]
      for (let i = 0; i < 6; i++) {
        const at = hash(n * 7 + i * 1.3)
        if (at < 0.24) continue
        pine(g, c, snow, 36 + i * 70 + at * 20, 84 + at * 74)
      }
      if (n === 1) {
        // Somebody lives out here, and has not checked in a while.
        box(g, c, 270, -72, 84, 76)
        poly(g, snow, 256, -70, 312, -112, 368, -70)
        poly(g, c, 262, -66, 312, -102, 362, -66)
        box(g, c, 334, -122, 13, 36)
        box(g, ink.lit, 290, -50, 17, 19)
      }
      if (n === 2) for (const [x, h] of [[210, 120], [262, 88]]) {
        // Candles, with ice on them.
        box(g, c, x + 14, -h - 24, 4, 26)
        box(g, c, x, -h, 32, h + 4)
        box(g, snow, x - 3, -h - 5, 38, 11)
        for (let i = 0; i < 4; i++) poly(g, snow, x - 1 + i * 9, -h + 4, x + 3 + i * 9, -h + 20 + hash(i + x) * 18, x + 7 + i * 9, -h + 4)
      }
      mist(g, ink, 432, 88, 170)
    },
  },
  near: {
    speed: 0.52, lift: 0.26, base: 62, w: 430, h: 110, foot: FOOT, n: 3, solid: 0,
    paint(g, n, ink) {
      ground(g, ink, 432, FOOT)
      for (let i = 0; i < 5; i++) if (hash(n * 3 + i) > 0.35) pine(g, ink.near, deep(ink), 46 + i * 84, 74 + hash(n + i * 3) * 30)
      for (let i = 0; i < 6; i++) {
        const [x, y] = [hash(n + i * 1.3) * 270, 44 + i * 42]
        poly(g, deep(ink), x, y, x + 60, y - 9, x + 150, y, x + 90, y + 6)
      }
    },
  },
  // Snow, in squares.
  below({ g, ink, w, sky, t }) {
    g.fillStyle = ink.moon
    g.beginPath()
    for (let i = 0; i < 26; i++) {
      const fast = 26 + hash(i + 0.5) * 34
      const y = -sky + ((hash(i * 2.1) * sky * 1.2 + t * fast) % (sky * 1.2))
      const x = ((((hash(i) * w * 1.1 - t * fast * 0.7 + Math.sin(t + i) * 9) % (w * 1.1)) + w * 1.1) % (w * 1.1)) - 10
      const r = y > -70 ? 0 : 2 + hash(i * 3.3) * 2.6
      if (r) g.rect(x, y, r, r)
    }
    g.fill()
  },
  mid_: [
    // A little of it comes down.
    ({ g, ink, w, tall }, u, n) => {
      if (u > 3) return
      const x = w * (0.2 + hash(n) * 0.3)
      g.fillStyle = mix(ink.moon, ink.band, 0.2)
      g.beginPath()
      for (let i = 0; i < 16; i++) {
        const p = clamp(u / 1.7 - hash(i) * 0.3)
        const r = (5 + hash(i + n) * 11) * Math.sin(Math.min(1, p * 1.1) * Math.PI)
        if (r < 0.8) continue
        const [px, py] = [x + p * 150 + (hash(i * 1.9) - 0.5) * 60, (-230 + p * p * 150 - hash(i * 2.7) * 18) * tall]
        g.moveTo(px + r, py)
        g.arc(px, py, r, 0, 7)
      }
      g.fill()
    },
  ],
  stick: { at: 330, tall: 300, turn: -0.06, y: 0, dress: (g, h, ink) => {
    // Nobody has been to light it.
    poly(g, ink.moon, -h * 0.108, -h * 0.86, -h * 0.09, -h * 0.93, 0, -h * 0.95, h * 0.09, -h * 0.93, h * 0.108, -h * 0.85, h * 0.07, -h * 0.82, h * 0.03, -h * 0.87, -h * 0.02, -h * 0.8, -h * 0.06, -h * 0.86)
  } },
  sign: { y: -222, by: 'posts', top: '#8f95ad', far: true },
}

// ------------------------------------------------------- HIGH VOLATILITY: the ride

/** The rails, at any place along them: the same at both ends of a piece. */
const TRACK_W = 560
const track = (x: number, tall: number) => {
  const u = (x / TRACK_W) * TAU
  return -168 * tall - (Math.sin(u) * 62 + Math.sin(u * 2 + 1.1) * 40 + Math.sin(u * 3 + 0.4) * 17) * tall
}
const TRACK_SPEED = 0.1

const chop: Place = {
  *sky(g, w, sky, ink) {
    // It has not settled on where it is.
    yield* moon(g, ink.moon, w * 0.7, -sky * 0.6, Math.min(w, sky) * 0.27, { slices: [0, 0.14, -0.1, 0.2, -0.05, 0.09] })
    for (let i = 0; i < 7; i++) {
      const y = -sky * 0.96 + i * sky * 0.13
      ramp(g, ink.band, 0, y, w, sky * 0.07, 11, i % 2 === 0, 0.34)
      yield
    }
    box(g, ink.band, 0, -56, w, 260)
  },
  far: {
    speed: TRACK_SPEED, lift: 0.05, base: 0, w: TRACK_W, h: 320, foot: 120, n: 2,
    paint(g, n, ink, tall) {
      const c = ink.far
      const thin = mix(ink.far, ink.band, 0.32)
      // Posts and braces first, then the rails over them.
      for (let x = 0; x < TRACK_W; x += 40) {
        const y = track(x, tall)
        box(g, thin, x, y, 6, -y)
        for (let at = y + 40; at < -10; at += 66) bar(g, thin, 3, [x + 3, at, x + 43, Math.min(0, at + 60)], false)
      }
      const rail: number[] = []
      for (let x = -10; x <= TRACK_W + 10; x += 10) rail.push(x, track(x, tall))
      bar(g, c, 13, rail, false)
      if (n === 1) {
        // The wheel. It goes round, which at least is a direction.
        g.strokeStyle = c
        g.lineWidth = 9
        g.beginPath()
        g.arc(300, -118 * tall, 78, 0, 7)
        g.stroke()
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * TAU
          bar(g, c, 4, [300, -118 * tall, 300 + Math.cos(a) * 78, -118 * tall + Math.sin(a) * 78])
          box(g, c, 291 + Math.cos(a) * 80, -118 * tall + Math.sin(a) * 80, 18, 20)
        }
        poly(g, c, 300, -118 * tall, 250, 4, 262, 4, 300, -100 * tall, 338, 4, 350, 4)
      }
      box(g, c, 0, -30, TRACK_W + 2, 152)
    },
  },
  mid: {
    speed: 0.27, lift: 0.13, base: 34, w: 250, h: 320, foot: 110, n: 4, slim: 140, sunk: 64,
    paint(g, n, ink, tall) {
      // Up, down, up, down. Each in its own ink, just about.
      const body = mix(ink.mid, n % 2 ? '#30d158' : '#ec4a57', 0.13)
      const c = { ...house(ink, body), side: mix(body, ink.near, 0.5) }
      const w = 86 + hash(n * 2.7) * 34
      const top = (150 + hash(n * 3.7) * 110) * tall
      tower(g, c, 125 - w / 2, w, top, n * 7 + 5, 0.1, 9, 44)
      const [x, y, k] = [125 - w * 0.12, -top * 0.52, n % 2 ? -1 : 1]
      poly(g, mix(body, n % 2 ? '#30d158' : '#ec4a57', 0.24), x - 26, y - 6 * k, x, y + 28 * k, x + 26, y - 6 * k, x + 11, y - 6 * k, x + 11, y - 34 * k, x - 11, y - 34 * k, x - 11, y - 6 * k)
    },
    pose: ({ t, still }, i) => {
      const lean = still ? (i % 2 ? 0.07 : -0.09) : Math.sin(step(t, 12) * (1.5 + hash(i) * 0.9) + i * 2.1) * 0.13
      return [0, still ? 0 : Math.sin(step(t, 12) * 2.3 + i) * 12, lean]
    },
  },
  near: {
    speed: 0.54, lift: 0.26, base: 62, w: 420, h: 180, foot: FOOT, n: 2, solid: 53,
    paint(g, n, ink) {
      ramp(g, ink.near, 0, -170, 422, 118, 10)
      box(g, ink.near, 0, -53, 422, FOOT + 57)
      // Turnstiles, and the sign about how tall you must be.
      for (let i = 0; i < 5; i++) {
        box(g, ink.near, 24 + i * 84, -92, 10, 44)
        bar(g, ink.near, 5, [29 + i * 84, -88, 62 + i * 84, -74], false)
      }
      const c = deep(ink)
      for (let row = 0; row < 4; row++) {
        const at: number[] = []
        for (let i = 0; i <= 8; i++) at.push(i * 52.75, 56 + row * 58 + (i % 2 ? 22 : -8) * (n ? 1 : -1) * (i === 0 || i === 8 ? 0 : 1))
        bar(g, c, 7, at, false)
      }
    },
  },
  mid_: [
    // All aboard. No refunds.
    (a, u, n) => train(a, u, n, x => track(x + a.gone * TRACK_SPEED, a.tall) - 7, 7, 360),
    (a, u, n) => train(a, u, n, x => track(x + a.gone * TRACK_SPEED, a.tall) - 7, 4, 440),
  ],
  stick: { at: 260, tall: 340, turn: 0, y: 24, pose: ({ t, still }) => [0, 0, still ? 0.06 : Math.sin(step(t, 12) * 1.3) * 0.12] },
  sign: { y: -190, by: 'posts', each: i => [i % 2 ? -12 : 10, i % 2 ? 0.06 : -0.05] },
}

// ----------------------------------------------------------- RUG SEASON: washing day

const RUGS = [['#7a2f45', '#a8794a', '#3d1a44'], ['#4a2a7a', '#9a7fb0', '#2a1550'], ['#7d5630', '#5a2338', '#b08f62'], ['#5d2f6b', '#8e4458', '#c09a6c']] as const

const rug = (g: G, ink: Inks, n: number, x: number, y: number, w: number, h: number) => {
  const [a, b, c] = RUGS[n % RUGS.length].map(i => mix(i, ink.mid, 0.54))
  box(g, a, x, y, w, h)
  box(g, b, x + w * 0.09, y + w * 0.09, w * 0.82, h - w * 0.18)
  box(g, a, x + w * 0.14, y + w * 0.14, w * 0.72, h - w * 0.28)
  const rows = Math.max(1, Math.round((h - w * 0.3) / (w * 0.52)))
  const lead = (h - w * 0.32) / rows
  for (let i = 0; i < rows; i++) {
    const [mx, my, r] = [x + w / 2, y + w * 0.16 + lead * (i + 0.5), Math.min(w * 0.3, lead * 0.46)]
    if (n % 2) for (const u of [1, 0.56]) poly(g, u === 1 ? c : b, mx - r * u, my, mx, my - r * u, mx + r * u, my, mx, my + r * u)
    else {
      poly(g, c, mx - r, my + r * 0.8, mx, my - r * 0.8, mx + r, my + r * 0.8)
      poly(g, b, mx - r * 0.5, my + r * 0.8, mx, my, mx + r * 0.5, my + r * 0.8)
    }
  }
  box(g, mix(a, ink.near, 0.5), x + w * 0.9, y, w * 0.1, h)
  for (let i = 0; i < 9; i++) box(g, b, x + 2 + (i * (w - 7)) / 8, y + h, 3, 11)
}
const LINE_Y = [-214, -196, -226, -246]

const rugs: Place = {
  *sky(g, w, sky, ink) {
    yield* moon(g, ink.moon, w * 0.76, -sky * 0.64, Math.min(w, sky) * 0.24, { phase: -0.45 })
    ramp(g, ink.band, 0, -340, w, 270, 11, true, 0.8)
    yield
    box(g, ink.band, 0, -71, w, 270)
  },
  far: {
    speed: 0.09, lift: 0.05, base: -10, w: 480, h: 260, foot: 140, n: 3,
    paint(g, n, ink, tall) {
      const c = house(ink, ink.far)
      const dome = (x: number, w: number, h: number) => {
        box(g, c.body, x, -h, w, h + 4)
        g.fillStyle = c.body
        g.beginPath()
        g.moveTo(x - 4, -h + 2)
        g.bezierCurveTo(x - 16, -h - w * 0.42, x + w * 0.36, -h - w * 0.62, x + w / 2, -h - w * 0.92)
        g.bezierCurveTo(x + w * 0.64, -h - w * 0.62, x + w + 16, -h - w * 0.42, x + w + 4, -h + 2)
        g.fill()
        for (let i = 0; i < Math.floor(w / 26); i++) {
          disc(g, c.dark, x + 17 + i * 26, -h * 0.6, 7, 10, Math.PI, TAU)
          box(g, c.dark, x + 10 + i * 26, -h * 0.6 - 1, 14, h * 0.34)
        }
      }
      const spire = (x: number, h: number) => {
        box(g, c.body, x, -h, 20, h + 4)
        box(g, c.body, x - 6, -h * 0.82, 32, 8)
        poly(g, c.body, x - 4, -h, x + 10, -h - 44, x + 24, -h)
        box(g, ink.lit, x + 7, -h + 8, 6, 12)
      }
      if (n === 0) {
        dome(70, 150, 84 * tall)
        spire(34, 170 * tall)
        spire(240, 200 * tall)
        dome(300, 86, 62 * tall)
      } else if (n === 1) {
        spire(60, 150 * tall)
        dome(110, 90, 108 * tall)
        dome(250, 120, 70 * tall)
        spire(410, 190 * tall)
      } else {
        dome(40, 100, 58 * tall)
        spire(180, 214 * tall)
        dome(220, 176, 96 * tall)
      }
      for (let i = 0; i < 8; i++) box(g, c.body, i * 60, -34 - hash(n * 3 + i) * 34, 62, 180)
      box(g, c.body, 0, -20, 482, 160)
    },
  },
  loose: {
    w: 100, h: 190, n: 4,
    paint: (g, n, ink) => rug(g, ink, n, -44, 0, 88, [150, 172, 128, 160][n]),
  },
  mid: {
    speed: 0.27, lift: 0.13, base: 10, w: 420, h: 280, foot: 170, n: 3, solid: 2, low: [3, 1],
    paint(g, n, ink) {
      const c = ink.mid
      // A pole at each end, so the line can go on for as long as it likes.
      for (const x of [-7, 413]) {
        box(g, c, x, -262, 14, 266)
        poly(g, c, x - 5, -262, x + 7, -280, x + 19, -262)
      }
      if (n === 1) {
        box(g, c, 150, -84, 130, 88)
        for (let i = 0; i < 4; i++) disc(g, c, 166 + i * 33, -84, 17, 15, Math.PI, TAU)
      }
      mist(g, ink, 422, 88, 170)
    },
    under(a, i, n) {
      const { g, ink, t, tall } = a
      const y = LINE_Y[n] - (tall - 1) * 60
      bar(g, ink.mid, 4, [0, -252, 210, y + 24, 420, -252])
      // The name takes up the whole line.
      if (n === 3) return
      // Hung like flags. None of them is for sale to you.
      for (let k = 0; k < 3; k++) {
        const x = 86 + k * 124
        const dip = -252 + (1 - ((x - 210) / 210) ** 2) * ((y + 24 + 252) / 2)
        const lean = Math.sin(step(t, 10) * 1.7 + i * 1.3 + k * 0.8) * 0.09 + 0.05
        a.loose((((i * 3 + k * 2 + n) % 4) + 4) % 4, x, dip - 2, a.still ? 0 : lean)
      }
    },
  },
  near: {
    speed: 0.52, lift: 0.26, base: 62, w: 430, h: 100, foot: FOOT, n: 3, solid: 0,
    paint(g, n, ink) {
      ground(g, ink, 432, FOOT)
      // Rolled up and ready to go. That should have been a sign.
      for (let i = 0; i < 4; i++) {
        const x = 30 + i * 104
        if (hash(n * 5 + i) > 0.55) for (const [dx, dy] of [[0, 0], [26, 0], [52, 0], [13, -21], [39, -21]]) disc(g, ink.near, x + dx, -9 + dy, 14)
        else if (hash(n * 5 + i) > 0.25) for (const d of [0, 20, 38]) bar(g, ink.near, 15, [x + d, 0, x + d + 5, -52 - hash(d + n) * 26])
        else {
          disc(g, ink.near, x + 24, -18, 26, 24)
          box(g, ink.near, x + 13, -52, 22, 18)
        }
      }
      const c = deep(ink)
      for (let row = 0; row < 4; row++) for (let i = 0; i < 8; i++) {
        const [x, y] = [27 + i * 53.8, 58 + row * 60]
        poly(g, c, x - 18, y, x, y - 18, x + 18, y, x, y + 18)
        poly(g, ink.near, x - 8, y, x, y - 8, x + 8, y, x, y + 8)
      }
    },
  },
  far_: [flock],
  mid_: [
    // One gets away.
    ({ w, sky, t, loose }, u, n) => {
      const x = -90 + u * (w + 260) * 0.15
      const wave = Math.sin(step(t, 10) * 5)
      if (x < w + 120) loose(n % 4, x, -sky * 0.72 - Math.sin(u * 1.1) * 40, 0.24 * wave, -Math.PI / 2 + 0.16 + wave * 0.05)
    },
  ],
  stick: { at: 250, tall: 350, turn: 0, y: 24, dress: (g, h, ink) => rug(g, ink, 1, -h * 0.115, -h * 0.7, h * 0.23, h * 0.42) },
  sign: { y: -142, by: 'none', each: i => [Math.abs((i % 10) - 4.5) * -3, 0] },
}

// ------------------------------------------------------- LOW LIQUIDITY: the water is up

const WATER = -96

const thin: Place = {
  *sky(g, w, sky, ink) {
    g.save()
    g.translate(0, -sky)
    stars(g, ink.moon, w, sky * 0.55, Math.round(16 + w / 40), 5)
    g.restore()
    yield* moon(g, ink.moon, w * 0.72, -sky * 0.6, Math.min(w, sky) * 0.27)
    ramp(g, ink.band, 0, -330, w, 330 + WATER, 11, true, 0.7)
    yield
    // From here down it is all water, darker the closer it gets.
    const water = mix(ink.band, ink.far, 0.5)
    box(g, water, 0, WATER, w, 320)
    ramp(g, ink.near, 0, WATER + 10, w, 72, 10)
    yield
    box(g, ink.near, 0, WATER + 81, w, 320)
  },
  behind({ g, ink, w, sky, t, still }) {
    const s = still ? 0 : Math.floor(t * 3)
    const r = Math.min(w, sky) * 0.27
    g.fillStyle = ink.moon
    g.beginPath()
    for (let i = 0; i < 6; i++) {
      const wide = r * (1.5 - i * 0.2) * (0.5 + hash(i * 3.1 + s) * 0.5)
      g.rect(w * 0.72 - wide / 2 + (hash(i + s * 1.7) - 0.5) * 24, WATER + 6 + i * 9, wide, 3.6 - i * 0.3)
    }
    g.fill()
  },
  far: {
    speed: 0.1, lift: 0.05, base: WATER, w: 460, h: 260, foot: 110, n: 3,
    paint(g, n, ink, tall) {
      const c = house(ink, ink.far)
      const all: [number, number, number, number][] = []
      let x = 14
      for (let i = 0; x < 400; i++) {
        const w = 30 + hash(n * 9 + i) * 40
        if (hash(n * 4 + i * 1.9) > 0.22) all.push([x, w, (50 + hash(n * 5 + i) * 140) * tall, n * 23 + i])
        x += w + 6 + hash(i + n * 2) * 22
      }
      for (const [at, w, top, seed] of all) tower(g, c, at, w, top, seed, 0.12, 6, 14 + hash(seed) * 20)
      // And the same again underneath, in pieces.
      const under = mix(ink.far, ink.band, 0.28)
      for (const [at, w, top] of all) for (let y = 4; y < Math.min(50, top * 0.62); y += 11) box(g, under, at + Math.sin(y * 0.9 + at) * 4, y, w, 7 - y * 0.1)
    },
  },
  mid: {
    speed: 0.27, lift: 0.13, base: -44, w: 470, h: 260, foot: 70, n: 4, low: [0, 0.6],
    paint(g, n, ink, tall) {
      const c = house(ink, ink.mid)
      const at: number[] = []
      if (n === 0) {
        // A street lamp, and the street it used to be in.
        bar(g, c.body, 8, [80, 8, 80, -150 * tall, 132, -156 * tall])
        poly(g, c.body, 118, -158 * tall, 152, -158 * tall, 158, -146 * tall, 112, -146 * tall)
        poly(g, c.body, 230, 8, 230, -46, 292, -88, 354, -46, 354, 8)
        box(g, c.body, 322, -96, 16, 40)
        at.push(80, 292)
      } else if (n === 1) {
        tower(g, c, 60, 110, 128 * tall, 41, 0.1, 11, 30)
        // The bus will be late.
        g.save()
        g.translate(330, 0)
        g.rotate(-0.16)
        box(g, c.body, -64, -44, 134, 70)
        for (let i = 0; i < 4; i++) box(g, c.dark, -54 + i * 31, -35, 23, 20)
        g.restore()
        at.push(115, 330)
      } else if (n === 2) {
        bar(g, c.body, 7, [70, 8, 78, -104])
        g.save()
        g.translate(79, -118)
        g.rotate(0.1)
        poly(g, c.body, -13, -31, 13, -31, 31, -13, 31, 13, 13, 31, -13, 31, -31, 13, -31, -13)
        box(g, ink.word, -19, -5, 38, 10)
        g.restore()
        tower(g, c, 250, 84, 176 * tall, 47, 0.1, 10, 50)
        tower(g, c, 346, 62, 96 * tall, 48, 0.1, 10, 20)
        at.push(75, 292, 377)
      } else {
        // Everybody who can has a boat.
        poly(g, c.body, 120, -10, 236, -10, 216, 12, 138, 12)
        box(g, c.body, 166, -34, 34, 26)
        bar(g, c.body, 4, [158, -8, 158, -82])
        poly(g, c.body, 158, -82, 184, -72, 158, -62)
        bar(g, c.body, 8, [370, 8, 370, -168 * tall, 320, -174 * tall])
        poly(g, c.body, 334, -176 * tall, 302, -176 * tall, 296, -164 * tall, 340, -164 * tall)
        at.push(178, 370)
      }
      const ring = mix(ink.near, ink.band, 0.26)
      for (const x of at) for (let i = 0; i < 3; i++) box(g, ring, x - 58 + i * 17, 8 + i * 9, 116 - i * 34, 3)
    },
  },
  near: {
    speed: 0.52, lift: 0.26, base: 34, w: 420, h: 30, foot: FOOT + 20, n: 2, solid: 0,
    paint(g, n, ink) {
      g.fillStyle = ink.near
      g.beginPath()
      g.moveTo(0, FOOT + 24)
      for (let i = 0; i < 6; i++) {
        g.lineTo(i * 70, -6)
        g.quadraticCurveTo(i * 70 + 35, -22 - (n + i) % 3 * 3, i * 70 + 70, -6)
      }
      g.lineTo(422, -6)
      g.lineTo(422, FOOT + 24)
      g.fill()
      const c = deep(ink)
      for (let i = 0; i < 16; i++) box(g, c, hash(n * 7 + i) * 330, 26 + i * 17, 26 + hash(i * 1.3) * 60, 3)
    },
  },
  // Much larger than the street. It has been following for a while.
  below({ g, ink, w, t, still, gone }) {
    const c = mix(ink.near, ink.band, 0.2)
    const u = (gone + 900) / 5200 % 1
    const x = w + 760 - u * (w + 1500)
    const s = still ? 0 : Math.sin(step(t, 8) * 1.2)
    g.save()
    g.translate(x, 216 + Math.sin(u * 9) * 14)
    g.fillStyle = c
    g.beginPath()
    g.moveTo(-350, 6)
    g.bezierCurveTo(-330, -62, -170, -96, 40, -84)
    g.bezierCurveTo(200, -74, 300, -34, 392, -10 + s * 10)
    g.bezierCurveTo(430, -20 + s * 16, 452, -58 + s * 26, 500, -66 + s * 30)
    g.bezierCurveTo(486, -30 + s * 26, 474, -8 + s * 20, 470, 4 + s * 20)
    g.bezierCurveTo(478, 18 + s * 20, 494, 40 + s * 26, 504, 66 + s * 28)
    g.bezierCurveTo(452, 54 + s * 24, 426, 26 + s * 16, 390, 16 + s * 10)
    g.bezierCurveTo(260, 56, 60, 84, -130, 74)
    g.bezierCurveTo(-270, 66, -346, 44, -350, 6)
    g.fill()
    g.fillStyle = mix(ink.near, ink.band, 0.1)
    g.beginPath()
    g.moveTo(-150, 34)
    g.bezierCurveTo(-120, 84, -70, 120 + s * 14, -10, 132 + s * 20)
    g.bezierCurveTo(-26, 92, -40, 60, -46, 30)
    g.fill()
    for (let i = 0; i < 5; i++) g.fillRect(-318 + i * 12, 20 + i * 8, 150 - i * 12, 3)
    g.restore()
  },
  mid_: [
    // Only ever the tail.
    ({ g, ink, w, sky, tall }, u, n) => {
      if (u > 5) return
      const p = u / 5
      const k = 0.62 * tall
      g.save()
      g.beginPath()
      g.rect(0, -sky, w, sky - 40)
      g.clip()
      g.translate(w * (0.34 + hash(n) * 0.2) + p * 60, 190 - Math.sin(p * Math.PI) * 350 * tall)
      g.rotate((p - 0.5) * 0.7)
      g.scale(k, k)
      g.fillStyle = ink.mid
      g.beginPath()
      g.moveTo(-26, 420)
      g.bezierCurveTo(-22, 220, -26, 110, -14, 58)
      g.bezierCurveTo(-52, 62, -118, 40, -150, -34)
      g.bezierCurveTo(-104, -18, -44, -22, 0, 16)
      g.bezierCurveTo(44, -22, 104, -18, 150, -34)
      g.bezierCurveTo(118, 40, 52, 62, 14, 58)
      g.bezierCurveTo(24, 110, 46, 220, 74, 420)
      g.fill()
      g.restore()
    },
    flock,
  ],
  // Adrift.
  stick: { at: 200, tall: 330, turn: 0.42, y: 20, cut: -72, pose: ({ t }) => [0, Math.sin(t * 0.9) * 11, 0] },
  sign: { y: -182, by: 'none', each: i => [[0, 6, 14, 4, 10, 18, 8][i % 7], [0.02, -0.05, 0.07, -0.03][i % 4]] },
}

// ------------------------------------------------------ MARGIN CALL: closing the shutters

const HALL = 290
const gate = (tall: number) => 212 * Math.min(tall, 1.14)

const margin: Place = {
  *sky(g, w, sky, ink) {
    // The end wall of the hall, and the last light there is.
    const c = mix(ink.paper, ink.far, 0.5)
    ramp(g, ink.band, 0, -sky, w, sky - 40, 13, true, 0.36)
    yield
    const [x, y, r] = [w * 0.7, -sky * 0.66, Math.min(w, sky) * 0.25]
    disc(g, c, x, y, r + 20)
    disc(g, ink.paper, x, y, r + 4)
    yield* moon(g, ink.moon, x, y, r)
    for (let i = 0; i < 3; i++) bar(g, c, 9, [x - r - 8, y + (i - 1) * r * 0.62, x + r + 8, y + (i - 1) * r * 0.62], false)
    for (let i = 0; i < 3; i++) bar(g, c, 9, [x + (i - 1) * r * 0.62, y - r - 8, x + (i - 1) * r * 0.62, y + r + 8], false)
    for (let i = 0; i < Math.ceil(w / 170); i++) {
      if (Math.abs(i * 170 + 40 - x) < r + 40) continue
      box(g, c, i * 170 + 30, -sky, 16, sky)
    }
    // Girders.
    for (const at of [-sky * 0.93, -sky * 0.4]) {
      box(g, c, 0, at, w, 14)
      for (let i = 0; i < w / 60; i++) bar(g, c, 5, [i * 60, at, i * 60 + 30, at + 40, i * 60 + 60, at], false)
    }
    box(g, ink.band, 0, -50, w, 260)
  },
  far: {
    speed: 0.12, lift: 0.05, base: -6, w: 420, h: 280, foot: 130, n: 2,
    paint(g, n, ink, tall) {
      // The back of the room: desks nobody is at, under lamps that are still on.
      const c = ink.far
      const light = mix(ink.paper, ink.band, 0.72)
      for (let i = 0; i < 3; i++) {
        const [x, y] = [66 + i * 140, -(150 + hash(n * 3 + i) * 50) * tall]
        poly(g, light, x - 13, y, x + 13, y, x + 58, -40, x - 58, -40)
        box(g, c, x - 1.5, -280 * tall, 3, 280 * tall + y)
        poly(g, c, x - 6, y - 14, x + 6, y - 14, x + 20, y + 2, x - 20, y + 2)
        box(g, ink.lit, x - 12, y + 2, 24, 5)
        box(g, c, x - 50, -52, 100, 9)
        box(g, c, x - 40, -52, 8, 54)
        box(g, c, x + 32, -52, 8, 54)
        if (hash(n * 5 + i) > 0.4) {
          // The phone is off the hook. It is for you.
          box(g, c, x - 26, -66, 30, 15)
          bar(g, c, 3, [x + 4, -60, x + 24, -52, x + 26, -20])
          bar(g, c, 8, [x + 20, -18, x + 34, -14])
        } else box(g, c, x - 20, -82, 42, 28)
      }
      box(g, c, 0, -8, 422, 138)
    },
  },
  mid: {
    speed: 0.27, lift: 0.13, base: 8, w: 330, h: HALL, foot: 170, n: 2, solid: 2,
    paint(g, n, ink, tall) {
      const c = house(ink, ink.mid)
      const top = gate(tall)
      box(g, c.body, 0, -top - 46, 332, 48)
      box(g, c.side, 0, -top - 4, 332, 7)
      for (const x of [0, 306]) {
        box(g, c.body, x, -top, 26, top + 4)
        box(g, c.side, x + 18, -top, 8, top)
      }
      // The number of the gate, and its lamp.
      disc(g, ink.lit, 165, -top - 6, 15, 13, 0, Math.PI)
      box(g, ink.word, 146, -top - 12, 38, 6)
      for (let i = 0; i < 9; i++) if (i < 3 || i > 5) poly(g, ink.far, 40 + i * 30, -top - 14, 52 + i * 30, -top - 36, 64 + i * 30, -top - 36, 52 + i * 30, -top - 14)
      if (n) {
        box(g, c.body, 226, -84, 60, 86)
        box(g, c.dark, 234, -76, 44, 28)
      }
      mist(g, ink, 332, 78, 170)
    },
    // One gate after the other. Each comes down in three drops.
    under({ g, ink, w, t, still, tall }, i, _n, x) {
      const top = gate(tall)
      const p = clamp((w * (0.86 - hash(i) * 0.1) - x) / (w * 0.62)) * 3
      const down = Math.min(3, Math.floor(p) + out((p % 1) * 5))
      const shake = !still && p < 3 && p % 1 > 0.2 && p % 1 < 0.32 ? Math.sin(t * 60) * 2.4 : 0
      const h = 26 + (down / 3) * (top - 26)
      const c = mix(ink.mid, ink.band, 0.3)
      box(g, c, 26, -top + shake, 280, h)
      g.fillStyle = ink.mid
      g.beginPath()
      for (let y = h - 14; y > 0; y -= 15) g.rect(26, -top + y + shake, 280, 4)
      g.fill()
      box(g, ink.word, 26, -top + h - 8 + shake, 280, 8)
      box(g, ink.mid, 146, -top + h - 6 + shake, 40, 4)
    },
  },
  near: {
    speed: 0.54, lift: 0.26, base: 62, w: 420, h: 100, foot: FOOT, n: 2, solid: 0,
    paint(g, n, ink) {
      ground(g, ink, 422, FOOT)
      for (let i = 0; i < 5; i++) {
        const x = 26 + i * 84
        box(g, ink.near, x, -56, 13, 60)
        box(g, ink.near, x - 5, -62, 23, 9)
        if (i !== 2 + n) bar(g, ink.near, 5, [x + 6, -52, x + 48, -24, x + 90, -52])
      }
      const c = deep(ink)
      for (let i = 0; i < 6; i++) for (let row = 0; row < 3; row++) poly(g, c, i * 70 + 6, 60 + row * 84, i * 70 + 40, 60 + row * 84, i * 70 + 64, 108 + row * 84, i * 70 + 30, 108 + row * 84)
    },
  },
  // It hangs from the ceiling. That was in the terms.
  stick: { at: -40, tall: 270, turn: Math.PI, y: -330, pose: ({ t, still }) => [0, 0, still ? 0 : Math.sin(t * 1.4) * 0.05] },
  sign: { y: -122, by: 'ropes', front: true },
}

// -------------------------------------------------------- SANDWICH HOUR: still open

const SIGNS = ['EAT', 'BLT', 'OPEN 24H', 'CLUB', 'MEV'] as const
const sandwich = (g: G, ink: Inks, x: number, y: number, w: number) => {
  const h = w * 0.13
  // In the inks of the street: only the real ones are printed in colour.
  const [crust, filling, leaf] = [ink.word, mix(ink.far, ink.near, 0.5), mix(ink.word, ink.far, 0.5)]
  poly(g, crust, x - w * 0.5, y, x + w * 0.5, y, x + w * 0.46, y - h, x - w * 0.46, y - h)
  poly(g, filling, x - w * 0.52, y - h, x + w * 0.52, y - h, x + w * 0.52, y - h * 1.6, x - w * 0.52, y - h * 1.6)
  const edge: number[] = []
  for (let i = 0; i <= 12; i++) edge.push(x - w * 0.55 + (i * w * 1.1) / 12, y - h * (i % 2 ? 1.4 : 2))
  poly(g, leaf, ...edge, x + w * 0.5, y - h * 2.5, x - w * 0.5, y - h * 2.5)
  poly(g, crust, x - w * 0.48, y - h * 2.4, x + w * 0.48, y - h * 2.4, x + w * 0.44, y - h * 3.4, x + w * 0.3, y - h * 3.9, x - w * 0.3, y - h * 3.9, x - w * 0.44, y - h * 3.4)
}

/** A sign on a pole: a word, or lunch. */
const pole = (g: G, n: number, ink: Inks, tall: number, font: string) => {
  const c = house(ink, ink.mid)
  const word = SIGNS[n % SIGNS.length]
  const [sx, high] = [406 + n * 10, 190 * tall]
  box(g, c.body, sx - 6, -high, 12, high + 4)
  if (n % 2) {
    box(g, c.body, sx - 62, -high - 40, 124, 58)
    box(g, c.dark, sx - 56, -high - 34, 112, 46)
    g.font = `800 ${word.length > 4 ? 23 : 37}px ${font}`
    g.textAlign = 'center'
    g.fillStyle = ink.line
    g.fillText(word, sx, -high + (word.length > 4 ? -3 : 2))
    poly(g, c.body, sx - 20, -high + 26, sx, -high + 46, sx + 20, -high + 26)
  } else {
    // Held together by a toothpick, like the rest of it.
    sandwich(g, ink, sx, -high + 14, 118)
    box(g, c.body, sx - 2.5, -high - 78, 5, 60)
    disc(g, ink.word, sx, -high - 60, 9)
  }
}

const bots: Place = {
  *sky(g, w, sky, ink) {
    // Something has been at the moon.
    yield* moon(g, ink.moon, w * 0.72, -sky * 0.62, Math.min(w, sky) * 0.28, { bite: true })
    ramp(g, ink.band, 0, -300, w, 230, 11, true, 0.7)
    yield
    box(g, ink.band, 0, -71, w, 270)
  },
  // Looking for an order. Anybody's.
  behind({ g, ink, w, sky, t }) {
    const c = mix(ink.paper, ink.band, 0.62)
    for (const [at, lean, wide] of [[0.16, 0.5, 0.075], [0.52, 2.4, 0.06]]) {
      const a = Math.sin(t * 0.42 + lean) * 0.62
      const [x, long] = [w * at, sky * 1.35]
      poly(g, c, x - 9, -50, x + Math.sin(a - wide) * long, -50 - Math.cos(a - wide) * long, x + Math.sin(a + wide) * long, -50 - Math.cos(a + wide) * long, x + 9, -50)
    }
  },
  far: {
    speed: 0.1, lift: 0.05, base: -10, w: 480, h: 240, foot: 140, n: 3,
    paint(g, n, ink, tall, font) {
      const c = house(ink, ink.far)
      for (let i = 0; i < 7; i++) {
        const [x, h] = [i * 68 + 4, (44 + hash(n * 5 + i) * 74) * tall]
        box(g, c.body, x, -h, 60, h + 4)
        for (let k = 0; k < 3; k++) if (hash(n * 9 + i + k * 1.7) > 0.5) box(g, hash(n + i * 3 + k) > 0.7 ? ink.lit : c.dark, x + 9 + k * 16, -h + 14, 9, 12)
        if (hash(n * 2 + i) > 0.6) box(g, c.body, x + 20, -h - 16, 20, 18)
      }
      // A hoarding with today's special, which is you.
      const [x, y] = [90 + n * 80, -(150 + n * 14) * tall]
      box(g, c.body, x + 24, y, 7, -y)
      box(g, c.body, x + 118, y, 7, -y)
      box(g, c.body, x - 4, y - 74, 158, 78)
      box(g, mix(ink.far, ink.near, 0.4), x, y - 70, 150, 70)
      if (n === 1) {
        g.font = `800 27px ${font}`
        g.textAlign = 'center'
        g.fillStyle = ink.word
        g.fillText('EAT THE', x + 75, y - 41)
        g.fillText('SPREAD', x + 75, y - 14)
      } else sandwich(g, ink, x + 75, y - 14, 96)
      box(g, c.body, 0, -24, 482, 164)
    },
  },
  mid: {
    speed: 0.27, lift: 0.13, base: 8, w: 500, h: 300, foot: 170, n: 4, solid: 2, low: [4, 1],
    paint(g, n, ink, tall, font) {
      const c = house(ink, ink.mid)
      // One long bright room on wheels, a stool at every window.
      const [x, w] = [44 + n * 10, 300]
      g.fillStyle = c.body
      g.beginPath()
      g.moveTo(x, 4)
      g.lineTo(x, -70)
      g.quadraticCurveTo(x + 4, -116, x + 52, -118)
      g.lineTo(x + w - 52, -118)
      g.quadraticCurveTo(x + w - 4, -116, x + w, -70)
      g.lineTo(x + w, 4)
      g.fill()
      box(g, ink.word, x + 4, -62, w - 8, 5)
      for (let i = 0; i < 6; i++) box(g, hash(n * 3 + i) > 0.3 ? mix(ink.lit, ink.mid, 0.25) : c.dark, x + 24 + i * 43, -102, 34, 30)
      // Whoever is still up.
      for (let i = 0; i < 6; i++) if (hash(n * 7 + i * 1.7) > 0.55) poly(g, c.body, x + 32 + i * 43, -72, x + 34 + i * 43, -86, x + 50 + i * 43, -86, x + 52 + i * 43, -72)
      box(g, c.body, x + 60, -136, w - 120, 20)
      if (n < 4) pole(g, n, ink, tall, font)
      mist(g, ink, 502, 76, 170)
    },
  },
  near: {
    speed: 0.52, lift: 0.26, base: 62, w: 420, h: 100, foot: FOOT, n: 3, solid: 0,
    paint(g, n, ink) {
      ground(g, ink, 422, FOOT)
      // Stools, bins, and a hydrant.
      for (let i = 0; i < 5; i++) {
        const [x, kind] = [30 + i * 82, hash(n * 5 + i)]
        if (kind < 0.5) {
          disc(g, ink.near, x + 16, -46, 21, 7)
          box(g, ink.near, x + 13, -44, 6, 46)
        } else if (kind < 0.75) {
          box(g, ink.near, x, -48, 36, 52)
          box(g, ink.near, x - 4, -54, 44, 9)
        } else {
          box(g, ink.near, x + 6, -38, 22, 42)
          disc(g, ink.near, x + 17, -40, 14, 13)
          box(g, ink.near, x - 1, -28, 36, 9)
        }
      }
      const c = deep(ink)
      for (let row = 0; row < 7; row++) for (let i = 0; i < 9; i++) if ((row + i) % 2) box(g, c, i * 46.9, 34 + row * 36, 46.9, 36)
    },
  },
  far_: [flock],
  mid_: [
    // Bots, on their round, each with somebody's lunch.
    ({ g, ink, w, sky, t }, u) => {
      const s = Math.floor(t * 12) % 2
      for (let i = 0; i < 4; i++) {
        const x = w + 60 + i * 96 - u * (w + 460) * 0.13
        if (x < -60 || x > w + 60) continue
        const y = -sky * 0.6 + Math.sin(step(t, 10) * 2 + i * 1.7) * 7 + i * 13
        box(g, ink.near, x - 21, y - 9, 42, 13)
        for (const d of [-27, 27]) box(g, ink.near, x + d - (s ? 17 : 8), y - 17, s ? 34 : 16, 4)
        for (const d of [-27, 27]) box(g, ink.near, x + d - 2, y - 16, 4, 12)
        for (const d of [-13, 13]) bar(g, ink.near, 2, [x + d, y + 2, x + d * 0.7, y + 24])
        sandwich(g, ink, x, y + 38, 40)
      }
    },
  ],
  stick: { at: 220, tall: 350, turn: 0.05, y: 24, dress: (g, h, ink) => sandwich(g, ink, 0, -h * 0.42, h * 0.48) },
  sign: { y: -190, by: 'posts' },
}

// -------------------------------------------------- EUPHORIA: above the clouds, by balloon

/** A bank of cloud, cut out of paper: its edge first, then the same a little lower. */
const cloud = (g: G, body: string, edge: string, w: number, y: number, r: number, seed: number) => {
  const n = Math.round(w / (r * 0.95))
  for (const [c, down] of [[edge, 0], [body, 5]] as const) {
    for (let i = 0; i < n; i++) {
      const size = r * (0.62 + hash(seed * 5 + i) * 0.5)
      disc(g, c, r * 0.72 + (i * (w - r * 1.44)) / (n - 1), y + down, size, size * 0.8)
    }
    box(g, c, 0, y + r * 0.1 + down, w, r * 1.4)
  }
}

const ladder = (g: G, c: string, x: number, y: number, h: number, lean: number) => {
  for (const side of [0, 24]) bar(g, c, 5, [x + side, y, x + side + lean, y - h], false)
  for (let up = 16; up < h; up += 22) bar(g, c, 4, [x + (lean * up) / h, y - up, x + 24 + (lean * up) / h, y - up], false)
}

const arrow = (g: G, c: string, x: number, y: number, k: number) =>
  poly(g, c, x, y - 30 * k, x + 30 * k, y, x + 11 * k, y, x + 11 * k, y + 28 * k, x - 11 * k, y + 28 * k, x - 11 * k, y, x - 30 * k, y)

/** Where across, how far up to begin with, and how fast. */
const BALLOONS = [[0.12, 0, 13], [0.47, 0.55, 19], [0.7, 0.25, 15], [0.93, 0.8, 14]] as const

const euphoria: Place = {
  *sky(g, w, sky, ink) {
    // So close that somebody has put a ladder to it.
    const r = Math.min(w, sky) * 0.56
    const [x, y] = [w * 0.72, -sky * 0.84]
    yield* moon(g, ink.moon, x, y, r)
    ladder(g, ink.far, x - r * 0.3, -90, -y - r * 0.9 - 74, r * 0.2)
    ramp(g, ink.band, 0, -310, w, 240, 11, true, 0.8)
    yield
    box(g, ink.band, 0, -71, w, 280)
  },
  loose: {
    w: 120, h: 210, n: 2,
    paint(g, n, ink) {
      // It carries one candle, and nobody to steer.
      disc(g, ink.word, 0, 62, 56, 58)
      poly(g, ink.word, -47, 92, 47, 92, 15, 142, -15, 142)
      const stripe = mix(ink.word, ink.far, 0.55)
      if (n) for (const x of [-34, 0, 34]) disc(g, stripe, x * 0.9, 66, 9, 50)
      else arrow(g, stripe, 0, 64, 1)
      for (const side of [-1, 1]) bar(g, ink.word, 2.5, [side * 14, 140, side * 11, 168], false)
      box(g, ink.lit, -3, 146, 5, 12)
      box(g, ink.lit, -8, 156, 16, 14)
      box(g, ink.mid, -15, 168, 30, 24)
    },
  },
  far: {
    speed: 0.09, lift: 0.05, base: -6, w: 460, h: 300, foot: 170, n: 3, trend: -0.08,
    paint(g, n, ink, tall) {
      const c = house(ink, ink.far)
      // Only the tops of the towers come through, and they are not done yet.
      for (let i = 0; i < 4; i++) {
        const h = (120 + hash(n * 7 + i) * 110) * tall
        tower(g, c, 26 + i * 108 + hash(n + i * 2.1) * 26, 40 + hash(n * 3 + i) * 26, h, n * 11 + i, 0.12, 7)
      }
      cloud(g, ink.far, mix(ink.band, ink.word, 0.3), 461, -92, 62, n + 1)
      box(g, ink.far, 0, -60, 461, 230)
    },
  },
  // Up only.
  among({ w, sky, t, gone, still, loose }) {
    BALLOONS.forEach(([x, y, fast], n) => {
      const high = sky + 260
      const at = (((y * high + (still ? 0 : t) * fast) % high) + high) % high
      const span = w + 240
      loose(n % 2, ((((x * span - gone * 0.05) % span) + span) % span) - 120, -at + 40, Math.sin(step(t, 12) * 0.8 + n * 2) * 0.05)
    })
  },
  mid: {
    speed: 0.27, lift: 0.13, base: 8, w: 470, h: 330, foot: 170, n: 4, solid: 2, low: [3, 1],
    paint(g, n, ink, tall) {
      const c = house(ink, ink.mid)
      if (n === 0) {
        // The lift. There is one button.
        box(g, c.body, 118, -230, 128, 234)
        box(g, c.side, 226, -230, 20, 234)
        disc(g, c.lit, 172, -186, 27)
        arrow(g, c.body, 172, -186, 0.5)
        disc(g, c.side, 172, -122, 27)
        ladder(g, c.body, 352, 0, 300 * tall, 36)
      } else if (n === 1) {
        // Stairs, as far as they go.
        for (let i = 0; i < 7; i++) tower(g, c, 70 + i * 46, 38, 84 + i * 30 * tall, i + 40, 0.1, 8, 14)
      } else if (n === 2) {
        ladder(g, c.body, 90, 0, 250 * tall, -30)
        tower(g, c, 268, 78, 226 * tall, 51, 0.12, 9)
        // And one more floor on top.
        box(g, c.body, 250, -226 * tall - 12, 116, 12)
        box(g, c.body, 352, -226 * tall - 84, 7, 76)
        box(g, c.body, 290, -226 * tall - 88, 76, 7)
      }
      cloud(g, ink.mid, mix(ink.mid, ink.band, 0.7), 471, -50, 56, n + 7)
      mist(g, ink, 471, 74, 170)
    },
  },
  near: {
    speed: 0.54, lift: 0.26, base: 62, w: 420, h: 90, foot: FOOT, n: 2, solid: 0,
    paint(g, n, ink) {
      cloud(g, ink.near, ink.near, 421, -14, 40, n + 3)
      ground(g, ink, 421, FOOT)
      // More of them, a long way down.
      for (let row = 0; row < 4; row++)
        for (let i = 0; i < 3; i++) {
          const [x, y] = [30 + i * 140 + (row % 2) * 62 - n * 12, 80 + row * 62]
          bar(g, deep(ink), 5, [x, y, x + 6, y - 30, x + 30, y - 22])
          bar(g, deep(ink), 5, [x + 30, y - 22, x + 46, y - 44, x + 60, y - 6])
        }
    },
  },
  far_: [rocket, flock],
  mid_: [
    // The confetti goes up as well.
    ({ g, ink, w, sky, t }, u, n) => {
      if (u > 6) return
      const x0 = w * (0.36 + hash(n) * 0.2)
      for (const [part, c] of [ink.word, ink.lit, ink.line].entries()) {
        g.fillStyle = c
        for (let i = part; i < 42; i += 3) {
          const age = u - hash(i) * 1.4
          if (age <= 0) continue
          const y = -60 - out(age / 3.6) * sky * (0.35 + hash(i + 0.3) * 0.5) - age * 14
          const turn = Math.floor(t * 12 + i) % 3
          g.fillRect(x0 + (hash(i + 0.6) - 0.5) * 300 * out(age / 2.4), y, turn ? 7 : 3, turn === 1 ? 4 : 8)
        }
      }
    },
  ],
  // It floats too. Everything does.
  stick: {
    at: 170, tall: 310, turn: 0.12, y: -20, dress: (g, h, ink) => arrow(g, ink.near, 0, -h * 0.4, 1.1),
    pose: ({ t, still }, _i, x) => [0, still ? 0 : Math.round(Math.sin(t * 1.1) * 7 - clamp((620 - x) / 900) * 130), 0],
  },
  sign: { y: -186, by: 'none', each: i => [-i * 7, -0.05] },
}

/** How long the longest of them takes. */
const EVENT_S = 9

/** One for each stretch in words.ts. Euphoria is the newest: named here as well, until every copy of types.ts knows it. */
export const PLACES: Record<PhaseId, Place> = { open, night, weekend, crab, bull: bullRun, crash, bear: bearMarket, chop, rug: rugs, thin, margin, bots, euphoria }
