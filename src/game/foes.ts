import { INK, type Prints } from './prints'
import type { Block, Skin, WeaponKind } from './types'

/**
 * Everything in the runner's way, and what is left of it afterwards.
 *
 * Each of these is a handful of strong drawings, made once and stamped from
 * then on, like cels: a bear costs no more than a picture of one, and it moves
 * from drawing to drawing instead of sliding. What is destroyed is cut out of
 * those same drawings, so a torn bear is the bear that was running.
 *
 * Low things are drawn from the foot of their left side, hanging ones from
 * their lower left corner. Up is negative, as on the canvas.
 */

type G = CanvasRenderingContext2D
type P = readonly [x: number, y: number]
/** Left, top, right, bottom. */
type Box = readonly [number, number, number, number]

/** A drawing that is kept: x and y are its corner, seen from the point it is drawn at. */
export interface Art {
  c: HTMLCanvasElement
  x: number
  y: number
  w: number
  h: number
}

/** They go when the prints they were made with go: a new size of screen, a new set. */
const kept = new WeakMap<Prints, Map<string, Art>>()

function art(p: Prints, key: string, [l, t, r, b]: Box, draw: (g: G) => void): Art {
  let all = kept.get(p)
  if (!all) kept.set(p, (all = new Map()))
  let made = all.get(key)
  if (!made) {
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.ceil((r - l) * p.scale))
    c.height = Math.max(1, Math.ceil((b - t) * p.scale))
    const g = c.getContext('2d')!
    g.scale(c.width / (r - l), c.height / (b - t))
    g.translate(-l, -t)
    g.lineJoin = 'round'
    draw(g)
    made = { c, x: l, y: t, w: r - l, h: b - t }
    // Sandwiches come in many widths. On a very long run the oldest drawings make room.
    if (all.size > 240) for (const old of [...all.keys()].slice(0, 60)) all.delete(old)
    all.set(key, made)
  }
  return made
}

const put = (g: G, a: Art, x = 0, y = 0) => g.drawImage(a.c, x + a.x, y + a.y, a.w, a.h)

const hash = (n: number) => {
  const v = Math.sin(n * 127.1 + 11.7) * 43758.5453
  return v - Math.floor(v)
}

const trace = (g: G, at: readonly P[]) => {
  g.beginPath()
  for (const [x, y] of at) g.lineTo(x, y)
  g.closePath()
}

/** Flat ink in the shape of these corners, with a paper edge round it if there is to be one. */
function shape(g: G, ink: string, at: readonly P[], rim = 0) {
  trace(g, at)
  if (rim) {
    g.strokeStyle = INK.paper
    g.lineWidth = rim * 2
    g.stroke()
  }
  g.fillStyle = ink
  g.fill()
}

const rect = (g: G, ink: string, x: number, y: number, w: number, h: number) => {
  g.fillStyle = ink
  g.fillRect(x, y, w, h)
}

/**
 * The side that is turned away, `right` being its edge: dots of the second ink
 * that swell until it is all there is. On something this small a dark one, as on
 * the candles, would only cut it in two.
 */
function tint(g: G, p: Prints, right: number, y: number, h: number, wide = SHADE) {
  const { c } = art(p, 'shade', [0, 0, SHADE, SHADE_H], d => {
    rect(d, INK.violet, SHADE - 6, 0, 6, SHADE_H)
    const pitch = 4
    d.fillStyle = INK.violet
    d.beginPath()
    for (let row = -1; row * pitch * 0.5 <= SHADE_H + pitch; row++)
      for (let col = 0; col * pitch * 0.5 <= SHADE - 4; col++) {
        if ((row + col) & 1) continue
        const x = col * pitch * 0.5
        const r = pitch * 0.53 * (x / (SHADE - 5)) ** 0.85
        if (r < 0.4) continue
        d.moveTo(x + r, row * pitch * 0.5)
        d.arc(x, row * pitch * 0.5, r, 0, 7)
      }
    d.fill()
  })
  const from = (1 - Math.min(1, wide / SHADE)) * c.width
  g.drawImage(c, from, 0, c.width - from, (h / SHADE_H) * c.height, right - wide, y, wide, h)
}
const SHADE = 24
const SHADE_H = 136

/** Only on what has been drawn already. */
function within(g: G, draw: () => void) {
  g.save()
  g.globalCompositeOperation = 'source-atop'
  draw()
  g.restore()
}

/** Turned by `a` about (x, y). */
function turned(g: G, x: number, y: number, a: number, draw: () => void) {
  g.save()
  g.translate(x, y)
  g.rotate(a)
  draw()
  g.restore()
}

/** A braided cord, up and down: cream strands, a red side, dark twists. */
function braid(g: G, x: number, from: number, to: number, w: number) {
  rect(g, INK.paper, x - w / 2 - 1.8, from - 1.8, w + 3.6, to - from + 3.6)
  rect(g, INK.cream, x - w / 2, from, w, to - from)
  rect(g, INK.red, x + w * 0.16, from, w * 0.34, to - from)
  g.save()
  g.beginPath()
  g.rect(x - w / 2, from, w, to - from)
  g.clip()
  g.strokeStyle = INK.paper
  g.lineWidth = Math.max(1.4, w * 0.17)
  g.beginPath()
  for (let y = from - 2; y < to + w; y += w * 0.72) {
    g.moveTo(x - w / 2 - 1, y + w * 0.5)
    g.lineTo(x + w / 2 + 1, y - w * 0.14)
  }
  g.stroke()
  g.restore()
}

// ------------------------------------------------------------------- the bear

type Paw = readonly [x: number, y: number, turn?: number]
/** Where a bear has its joints: shoulder, hips and four paws. It works out the knees itself. */
interface Stance {
  chest: P
  hip: P
  /** The head turned (up is above 0), and how far the mouth is open. */
  head: number
  jaw: number
  /** Its neck, from the shoulder. */
  neck?: P
  fore: Paw
  foreFar: Paw
  hind: Paw
  hindFar: Paw
}

/** One stride, six drawings: reach, land, pass under, gather, land behind, throw itself forward. */
const GALLOP: readonly Stance[] = [
  { chest: [26, -29], hip: [58, -27], head: 0.1, jaw: 0.42, fore: [3, -8, 0.5], foreFar: [12, -3, 0.3], hind: [79, -4, -0.9], hindFar: [70, -1, -0.6] },
  { chest: [28, -25], hip: [57, -31], head: -0.12, jaw: 0.2, fore: [9, 0], foreFar: [18, 0], hind: [80, -14, -1.2], hindFar: [72, -11, -1.1] },
  { chest: [31, -26], hip: [55, -33], head: -0.16, jaw: 0.12, fore: [28, 0], foreFar: [36, 0], hind: [68, -13, -0.7], hindFar: [60, -15, -0.6] },
  { chest: [33, -32], hip: [52, -31], head: -0.05, jaw: 0.24, fore: [44, -3, -0.8], foreFar: [49, -8, -0.9], hind: [46, -7, 0.3], hindFar: [39, -9, 0.3] },
  { chest: [32, -36], hip: [55, -26], head: 0.14, jaw: 0.5, fore: [26, -15, 0.7], foreFar: [33, -16, 0.6], hind: [40, 0], hindFar: [49, 0] },
  { chest: [28, -34], hip: [56, -26], head: 0.18, jaw: 0.6, fore: [8, -17, 0.8], foreFar: [17, -13, 0.6], hind: [62, 0], hindFar: [69, 0] },
]
const BEAR = {
  sleep: { chest: [27, -14], hip: [50, -15], neck: [-10, 2], head: -0.02, jaw: 0, fore: [8, 0], foreFar: [17, 0], hind: [48, 0], hindFar: [58, 0] },
  wake: { chest: [27, -26], hip: [52, -17], neck: [-8, -11], head: 0.3, jaw: 0.05, fore: [16, 0], foreFar: [25, 0], hind: [47, 0], hindFar: [58, 0] },
  rise: { chest: [29, -44], hip: [50, -21], neck: [-9, -12], head: 0.1, jaw: 0.3, fore: [10, -29, 0.6], foreFar: [19, -34, 0.6], hind: [44, 0], hindFar: [56, 0] },
  rear: { chest: [32, -62], hip: [46, -27], neck: [-6, -15], head: 0.34, jaw: 0.72, fore: [-5, -58, 0.5], foreFar: [1, -91, 0.4], hind: [38, 0], hindFar: [54, 0] },
  roar: { chest: [30, -63], hip: [46, -28], neck: [-8, -14], head: 0.2, jaw: 0.86, fore: [-8, -65, 0.1], foreFar: [-2, -97, 0], hind: [38, 0], hindFar: [54, 0] },
  /** Sat down, and not sure where. */
  sat: { chest: [31, -38], hip: [45, -15], neck: [-5, -15], head: -0.3, jaw: 0.3, fore: [20, -8, 0.4], foreFar: [44, -13, 0], hind: [18, 0, 0.7], hindFar: [28, 0, 0.7] },
  /** Hit, and thrown back. */
  hurt: { chest: [33, -40], hip: [52, -24], neck: [-4, -15], head: 0.75, jaw: 0.8, fore: [10, -52, 1.8], foreFar: [16, -30, 1], hind: [34, -5, 0.6], hindFar: [50, 0] },
} satisfies Record<string, Stance>
type BearPose = keyof typeof BEAR | 0 | 1 | 2 | 3 | 4 | 5

/** Where the knee goes between a hip and a paw. `bend` is the side it goes to. */
function knee([ax, ay]: P, [bx, by]: P, long: number, bend: number): P {
  const [dx, dy] = [bx - ax, by - ay]
  const d = Math.max(1, Math.hypot(dx, dy))
  const out = Math.sqrt(Math.max(0, long * long - (d * d) / 4)) * bend
  return [ax + dx / 2 - (dy / d) * out, ay + dy / 2 + (dx / d) * out]
}

/** Two bones and what is on them, thick at the top. One outline, so it is one piece of paper. */
function limb(g: G, from: P, k: P, to: P, [a, b, c]: readonly [number, number, number]) {
  g.beginPath()
  for (const [p, q, r, s] of [[from, k, a, b], [k, to, b, c]] as const) {
    const t = Math.atan2(q[1] - p[1], q[0] - p[0])
    g.moveTo(p[0] + Math.cos(t + Math.PI / 2) * r, p[1] + Math.sin(t + Math.PI / 2) * r)
    g.arc(p[0], p[1], r, t + Math.PI / 2, t - Math.PI / 2)
    g.arc(q[0], q[1], s, t - Math.PI / 2, t + Math.PI / 2)
    g.closePath()
  }
}

const CLAWS: readonly P[] = [[-8, -6], [-9.4, -3.4], [-8.4, -0.8]]
const FOOT: readonly P[] = [[-7, 0], [-9.6, -3], [-8, -8], [-2, -10], [5, -8.6], [6.6, -3], [5, 0]]
/** `far` is a leg on the other side: all shadow. A near one runs into the body, with a shadow down its back edge. */
function leg(g: G, from: P, [px, py, a = 0]: Paw, bend: number, fat: number, far: boolean) {
  const paw: P = [px + 1, py - 6]
  const k = knee(from, paw, 13, bend)
  const thick = [fat, fat * 0.78, fat * 0.62] as const
  const ink = far ? INK.violetDeep : INK.red
  g.strokeStyle = INK.paper
  g.lineWidth = 4.4
  // Only the part that stands clear of the body is cut out with an edge.
  if (far) limb(g, from, k, paw, thick)
  else limb(g, [k[0] + (paw[0] - k[0]) * 0.1, k[1] + (paw[1] - k[1]) * 0.1], k, paw, [thick[1], thick[1], thick[2]])
  g.stroke()
  turned(g, px, py, -a, () => {
    for (const [x, y] of CLAWS) shape(g, INK.cream, [[x + 2, y - 1.8], [x - 6, y + 1.4], [x + 2, y + 1.6]], 1.6)
    shape(g, ink, FOOT, 2.2)
  })
  limb(g, from, k, paw, thick)
  g.fillStyle = far ? ink : INK.violet
  g.fill()
  if (!far) {
    g.save()
    g.clip()
    g.translate(-3.4, -1)
    limb(g, from, k, paw, thick)
    g.fillStyle = ink
    g.fill()
    g.restore()
  }
  turned(g, px, py, -a, () => {
    shape(g, ink, FOOT)
    for (const [x, y] of CLAWS) shape(g, INK.cream, [[x + 2.4, y - 1.6], [x - 5.6, y + 1.2], [x + 2.4, y + 1.4]])
  })
}

/** A closed line through these corners, with the corners rounded off. */
function soft(g: G, at: readonly P[]) {
  const n = at.length
  g.beginPath()
  for (let i = 0; i <= n; i++) {
    const [a, b] = [at[i % n], at[(i + 1) % n]]
    if (i) g.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
    else g.moveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
  }
  g.closePath()
}

/** No eyes: a brow with nothing under it, a wide skull, two round ears and a mouth. Turned about the back of the neck. */
function bearHead(g: G, x: number, y: number, turn: number, open: number) {
  const blob = (ink: string, at: readonly P[], rim = 0) => {
    soft(g, at)
    if (rim) {
      g.strokeStyle = INK.paper
      g.lineWidth = rim * 2
      g.stroke()
    }
    g.fillStyle = ink
    g.fill()
  }
  const ear = (ex: number, ey: number, r: number, ink: string, rim: number) => {
    g.beginPath()
    g.arc(ex, ey, r, 0, 7)
    if (rim) {
      g.strokeStyle = INK.paper
      g.lineWidth = rim * 2
      g.stroke()
    }
    g.fillStyle = ink
    g.fill()
  }
  turned(g, x, y, turn, () => {
    ear(-9, -14, 4.4, INK.violetDeep, 2.2)
    // The mouth: a jaw that drops, teeth on both sides, and the dark between.
    turned(g, -4, 5, -open, () => {
      shape(g, INK.violetDeep, [[6, 0], [0, 6.4], [-15, 6.6], [-19.4, 3.6], [-18.6, 0.6], [-6, 0]], 2.2)
      for (const [tx, h] of [[-16.4, 6.4], [-11.6, 3.6], [-7.6, 3.4]] as const) shape(g, INK.cream, [[tx - 2.2, 1.6], [tx - 0.4, 1 - h], [tx + 2.2, 1.6]])
    })
    if (open > 0.12) shape(g, INK.paper, [[-24, 2], [-3, 6], [-4 - Math.cos(open) * 14.5, 5.6 + Math.sin(open) * 14.5]])
    for (const [tx, h] of [[-23.4, 7], [-18.4, 3.6], [-14.4, 4.6], [-10.4, 3.2]] as const) shape(g, INK.cream, [[tx - 2.5, 2], [tx + 0.6, 3 + h], [tx + 2.6, 3]], open > 0.12 ? 0 : 0.8)
    const skull: readonly P[] = [[13, 6], [13, -10], [5, -17], [-5, -16.4], [-12, -12.4], [-14.6, -6.4], [-20, -6], [-28, -6.4], [-30, 1], [-25, 4.6], [-14, 4], [-9, 8], [0, 13], [8, 12]]
    ear(4, -18, 5.2, INK.violet, 2.4)
    blob(INK.red, skull, 2.3)
    ear(3.2, -18.4, 4.3, INK.red, 0)
    g.save()
    soft(g, skull)
    g.clip()
    // Light on the brow and down the muzzle, shadow under the cheek.
    shape(g, INK.violet, [[-26, 7], [-13, 2], [-7, 5], [1, 9.6], [14, 3], [14, 16], [-26, 16]])
    g.strokeStyle = INK.cream
    g.lineWidth = 4
    g.lineJoin = 'round'
    g.beginPath()
    for (const [hx, hy] of [[1, -17.4], [-6, -15.8], [-11.6, -12.2], [-14.4, -6.6], [-20, -6]] as const) g.lineTo(hx, hy)
    g.stroke()
    g.restore()
    // The nose.
    shape(g, INK.paper, [[-23.4, -6.4], [-29.4, -5.6], [-30, -1], [-25.4, -1.6]])
  })
}

function drawBear(g: G, p: Prints, s: Stance) {
  const { chest, hip } = s
  const long = Math.hypot(hip[0] - chest[0], hip[1] - chest[1])
  const [ux, uy] = [(hip[0] - chest[0]) / long, (hip[1] - chest[1]) / long]
  /** `a` along the spine from the shoulder, `b` out of the back. */
  const at = (a: number, b: number): P => [chest[0] + ux * a + uy * b, chest[1] + uy * a - ux * b]
  leg(g, at(long + 1, -4), s.hindFar, -1, 8.4, true)
  leg(g, at(-1, -5), s.foreFar, 1, 8, true)

  const back: P[] = [at(-13, 12), at(-6, 21.5), at(5, 23.5), at(long * 0.5, 16.5), at(long * 0.8, 17), at(long + 8, 16)]
  const body = [at(-17, -3), ...back, at(long + 16, 7), at(long + 15, -6), at(long + 6, -14), at(long * 0.5, -14), at(2, -18), at(-9, -16)]
  // Fur, where it stands away from the body: over the shoulder, on the rump, under the belly.
  const tufts = [[at(long + 5, 12), at(long + 17, 14.5), at(long + 13, 5)], [at(long + 10, 6), at(long + 20, 4), at(long + 13, -4)], [at(long * 0.3, -10), at(long * 0.56, -19), at(long * 0.62, -10)], [at(-6, -10), at(5, -23), at(8, -10)]] as const
  for (const t of tufts) shape(g, INK.red, t, 2.4)
  soft(g, body)
  g.strokeStyle = INK.paper
  g.lineWidth = 4.8
  g.stroke()
  g.fillStyle = INK.red
  g.fill()
  for (const t of tufts) shape(g, INK.red, t)
  within(g, () => {
    g.beginPath()
    soft(g, [at(-17, 0), at(-13, 14), at(4, 30), at(long + 22, 22), at(long + 24, -8), at(long * 0.5, -26), at(0, -26), at(-16, -14)])
    g.clip()
    const right = Math.max(...body.map(q => q[0]))
    tint(g, p, right + 1, -124, 128)
    rect(g, INK.violet, right, -124, 12, 128)
    // The belly is in its own shadow, the spine in the light.
    shape(g, INK.violet, [at(-16, -11), at(4, -12), at(long * 0.5, -9), at(long + 20, -10), at(long + 20, -30), at(-14, -30)])
  })
  g.save()
  soft(g, body)
  g.clip()
  g.strokeStyle = INK.cream
  g.lineWidth = 7
  g.beginPath()
  g.moveTo(...at(-15, 11))
  g.quadraticCurveTo(...at(-7, 21.5), ...at(4, 21.4))
  g.quadraticCurveTo(...at(long * 0.4, 19.4), ...at(long * 0.62, 17.4))
  g.stroke()
  g.restore()

  leg(g, at(long - 1, -2), s.hind, -1, 11.4, false)
  const [nx, ny] = s.neck ?? [-9, -7]
  leg(g, at(1, -4), s.fore, 1, 10, false)
  bearHead(g, chest[0] + nx, chest[1] + ny, s.head, s.jaw)
}

const bearArt = (p: Prints, pose: BearPose, bite = false): Art =>
  art(p, `bear|${pose}|${bite}`, typeof pose === 'number' ? [-16, -66, 92, 6] : [-36, -124, 84, 6], g => {
    const s = typeof pose === 'number' ? GALLOP[pose] : BEAR[pose]
    drawBear(g, p, bite ? { ...s, jaw: 0.74, head: s.head + 0.12 } : s)
  })

/** What a hammer, or a pair of feet, makes of a bear. */
const bearRug = (p: Prints): Art =>
  art(p, 'bear|rug', [-34, -26, 104, 6], g => {
    // Seen from the edge of the road: paws out to the sides, a head that has no more to say.
    for (const [x, k] of [[-14, -1], [84, 1]] as const) {
      shape(g, INK.red, [[x, -9], [x + k * 11, -9.6], [x + k * 15, -5], [x + k * 14, 0], [x, 0]], 2)
      for (const c of [-7.4, -4.4, -1.4]) shape(g, INK.cream, [[x + k * 12, c - 1.6], [x + k * 19, c + 0.6], [x + k * 12, c + 1.4]])
    }
    const top: P[] = []
    for (let i = 0; i <= 8; i++) top.push([-12 + i * 12, i % 2 ? -13 : -10])
    shape(g, INK.red, [[-18, 0], ...top, [90, 0]], 2.2)
    within(g, () => {
      tint(g, p, 90, -20, 22)
      rect(g, INK.violet, 89, -20, 14, 22)
      rect(g, INK.violet, -34, -3, 140, 3.4)
      g.strokeStyle = INK.cream
      g.lineWidth = 4
      g.beginPath()
      for (const [x, y] of top.slice(1, 6)) g.lineTo(x, y)
      g.stroke()
    })
    for (const [x, y, r, ink] of [[-3, -15, 4, INK.violetDeep], [9, -15.4, 5, INK.red]] as const) {
      g.beginPath()
      g.arc(x, y, r, 0, 7)
      g.strokeStyle = INK.paper
      g.lineWidth = 4
      g.stroke()
      g.fillStyle = ink
      g.fill()
    }
    shape(g, INK.red, [[-23, 0], [-26, -6], [-12, -11], [-6, -16], [8, -16.6], [16, -10], [17, 0]], 2.2)
    shape(g, INK.paper, [[-26, -6], [-20, -8.4], [-19, -4], [-25, -2]])
    for (const x of [-18, -12, -6]) shape(g, INK.cream, [[x, -2.4], [x + 2, 3], [x + 4, -2.4]])
  })

/** A bear, coming from the right. Its feet are at y and its nose at x. `run` is how far through a stride it is, or null while it sleeps. */
export function bear(g: G, prints: Prints, x: number, y: number, run: number | null, bite = false) {
  put(g, bearArt(prints, run === null ? 'sleep' : (Math.floor((run - Math.floor(run)) * 6) as BearPose), bite), x, y)
}

/** What it does before it runs. `until` is how many seconds are left. */
export function bearWaits(g: G, p: Prints, x: number, y: number, until: number, t: number, still: boolean) {
  const beat = still ? 0 : Math.floor(t * 12)
  if (until > 0.86) {
    // Asleep: two drawings, slowly.
    const breath = still ? 0 : [0, 0.04, 0.075, 0.04][Math.floor(t * 2.6 + x) & 3]
    g.save()
    g.translate(x, y)
    g.scale(1, 1 + breath)
    put(g, bearArt(p, 'sleep'))
    g.restore()
  } else if (until > 0.56) put(g, bearArt(p, 'wake'), x + (until > 0.8 ? 1.5 : 0), y)
  else if (until > 0.47) put(g, bearArt(p, 'rise'), x, y)
  // All the way up, and shaking with it.
  else if (until > 0.07) put(g, bearArt(p, beat % 3 === 0 ? 'rear' : 'roar'), x + (still ? 0 : beat % 2 ? 1 : -1), y)
  else put(g, bearArt(p, 4, true), x, y)
}

// ------------------------------------------------------------------ the plane

/** Folded from an order to sell. `bank` runs from -2 to 2: how much of its back it shows. */
const planeArt = (p: Prints, bank: number): Art =>
  art(p, `plane|${bank}`, [-8, -26, 60, 28], g => {
    const b = bank / 2
    const nose: P = [-3, 2]
    const tail: P = [40, -2]
    const far: P = [49, -15 - b * 6]
    const near: P = [52, 6 + b * 13]
    const keel: P = [37, 13 - Math.abs(b) * 5]
    shape(g, INK.grey, [nose, far, tail], 2.6)
    shape(g, INK.violet, [nose, tail, keel], 2.6)
    shape(g, INK.cream, [nose, near, [43, 1 + b * 4], tail], 2.6)
    shape(g, INK.cream, [nose, far, [tail[0] + 2, -5 - b * 2]])
    g.save()
    trace(g, [nose, near, [43, 1 + b * 4], tail])
    g.clip()
    tint(g, p, 53, -12, 40, 20)
    g.restore()
    // Its nose has been dipped in the red.
    shape(g, INK.red, [nose, [9, 2 + b * 2.4], [9, -1.6 - b * 1.6]])
    g.strokeStyle = INK.paper
    g.lineWidth = 1.6
    g.beginPath()
    g.moveTo(nose[0], nose[1])
    g.lineTo(tail[0], tail[1])
    g.stroke()
  })

/** Screwed up and thrown away. */
const ballArt = (p: Prints): Art =>
  art(p, 'plane|ball', [-17, -17, 17, 17], g => {
    const at: P[] = Array.from({ length: 10 }, (_, i) => {
      const [a, r] = [(i / 10) * Math.PI * 2, i % 2 ? 9 + hash(i) * 2 : 12 + hash(i + 3) * 2.4]
      return [Math.cos(a) * r, Math.sin(a) * r]
    })
    shape(g, INK.cream, at, 2.4)
    // Corners sticking out of it, some of them in the light.
    shape(g, INK.violet, [at[0], at[1], at[2], at[3], [-1, 6], [4, 0]])
    shape(g, INK.grey, [at[4], at[5], at[6], [-5, 3], [-1, 6]])
    shape(g, INK.red, [at[6], at[7], [-5, -3]])
    g.strokeStyle = INK.paper
    g.lineWidth = 1.5
    g.beginPath()
    for (const line of [[at[9], [2, -4], [4, 0], [-1, 6]], [at[7], [-4, -2], [2, -4]], [[-4, -2], [-5, 3], at[5]]] as const) {
      const [first, ...rest] = line
      g.moveTo(first[0], first[1])
      for (const [x, y] of rest) g.lineTo(x, y)
    }
    g.stroke()
  })

/** A paper plane, coming from the right. Its nose is at x, and y is its middle. `until` is how long it still hangs about. */
export function plane(g: G, prints: Prints, x: number, y: number, t: number, still: boolean, until = 0) {
  const beat = still ? 0 : Math.floor(t * 12 + x * 0.013)
  if (until > 0) {
    // It hangs on the wind. Then it leans back, and that is the only warning.
    const back = Math.max(0, 1 - until / 0.34)
    const drift = still ? 0 : Math.sin(t * 3.1 + x)
    const bank = back > 0 ? 2 : still ? 0 : Math.round(Math.sin(t * 2.3 + x) * 1.6)
    turned(g, x + 24 + back * back * 20, y + drift * 5 * (1 - back) - back * 9, back > 0 ? 0.34 * back : drift * 0.12, () => put(g, planeArt(prints, bank), -24, 0))
    return
  }
  if (!still) {
    // Three strokes of a dry brush, redrawn as it comes.
    for (const [at, from, long] of [[-13, 52, 34], [0, 48, 62], [11, 54, 26]] as const) {
      const [d, k] = [hash(beat + at) * 12, 0.6 + hash(beat * 1.7 + at) * 0.5]
      shape(g, INK.cream, [[x + from + d, y + at - 1.6], [x + from + d + long * k, y + at], [x + from + d, y + at + 1.6]])
    }
  }
  const flutter = [0, 1, 2, 1, 0, -1, -1, 0][beat & 7]
  turned(g, x + 22, y, still ? 0 : flutter * 0.05 - 0.02, () => put(g, planeArt(prints, still ? 0 : flutter), -22, 0))
}

// --------------------------------------------------------------- the sell wall

const SLABS = 'LLES'
const SLAB = 22.5
/** One order in the wall. `n` counts from the bottom, and the word reads from the top. */
const slabArt = (p: Prints, n: number): Art =>
  art(p, `slab|${n}`, [-10, -SLAB - 2, 46, 2], g => {
    rect(g, INK.paper, -9, -SLAB - 1.4, 54, SLAB + 2.8)
    rect(g, INK.red, -7, -SLAB + 0.4, 50, SLAB - 0.8)
    tint(g, p, 43, -SLAB + 0.4, SLAB - 0.8, 17)
    rect(g, INK.cream, -7, -SLAB + 0.4, 4.4, SLAB - 0.8)
    rect(g, INK.cream, -7, -SLAB + 0.4, 34, 2)
    p.put(g, SLABS[n], 13, -3.6, 21, INK.cream)
  })

/** Orders to sell, one on top of the other. `away` is how many seconds off the runner is. */
export function orders(g: G, prints: Prints, x: number, base: number, w: number, h: number, seed: number, t = 0, away = 9, still = true) {
  const each = h / 4
  // Close up they shut like a door, one after the other from the ground, and lean out over the road.
  for (let i = 0; i < 4; i++) {
    const shut = still ? 1 : Math.min(1, Math.max(0, (0.95 - i * 0.09 - away) / 0.07))
    const beat = Math.floor(t * 1.7 + i * 0.37)
    const u = Math.min(1, (t * 1.7 + i * 0.37 - beat) * 7)
    const [from, to] = [hash(seed + i * 3.7 + beat - 1), hash(seed + i * 3.7 + beat)]
    const loose = ((from + (to - from) * u) * 17 - 9) * (1 - shut)
    const lean = still ? 0 : -shut * i * 1.6 * Math.min(1, Math.max(0, (0.6 - away) / 0.1))
    const a = slabArt(prints, i)
    g.drawImage(a.c, x + (w - 34) / 2 + a.x + loose + lean, base - (i + 1) * each - 2, a.w, each + 4)
  }
}

// ----------------------------------------------------- what stands on the road

const gasArt = (p: Prints): Art =>
  art(p, 'gas', [-9, -44, 34, 4], g => {
    for (const rim of [2.4, 0]) {
      shape(g, INK.red, [[8, -31], [8, -38.6], [22, -38.6], [22, -31], [18.6, -31], [18.6, -35], [11.4, -35], [11.4, -31]], rim)
      shape(g, INK.cream, [[1, -29], [-5, -35.6], [-1.6, -39], [6.6, -32]], rim)
      shape(g, INK.red, [[0, -28], [4, -32], [23, -32], [28, -27], [28, -1], [27, 0], [1, 0], [0, -1]], rim)
    }
    within(g, () => {
      tint(g, p, 28, -32, 32, 15)
      // Pressed into the tin.
      for (const y of [-26.6, -22.8]) rect(g, INK.paper, 5, y, 15, 1.6)
      rect(g, INK.cream, 1.4, -26, 1.8, 24)
    })
    rect(g, INK.cream, 0, -18, 28, 13)
    p.put(g, 'GAS', 14, -7.2, 12.4, INK.red)
  })

/** A tin of gas. It has been in the sun. `away` is how many seconds off the runner is. */
function gas(g: G, p: Prints, t: number, seed: number, away: number, still: boolean) {
  const beat = still ? 0 : Math.floor(t * 12 + seed)
  const angry = away < 0.75 && !still
  const kick = angry ? [-0.07, 0.05, -0.04, 0.08][beat & 3] : beat % 14 === 0 ? 0.05 : beat % 14 === 1 ? -0.04 : 0
  g.save()
  g.translate(kick > 0 ? 28 : 0, 0)
  g.rotate(kick)
  g.translate(kick > 0 ? -28 : 0, 0)
  if (angry) g.scale(1, beat % 2 ? 1.05 : 0.98)
  put(g, gasArt(p))
  g.restore()
  if (still) return
  // It hisses at the cap: three flat puffs, over and over.
  const u = (t * (angry ? 2.6 : 0.9) + seed * 0.3) % 1
  g.fillStyle = INK.cream
  for (const [i, r] of [[0, 3.4], [1, 2.6]] as const) {
    const k = u - i * 0.16
    if (k < 0 || k > 0.6) continue
    g.beginPath()
    g.arc(-5 - k * 16 - i * 2, -39 - k * 26, r * (1 - k / 0.62), 0, 7)
    g.fill()
  }
}

const crateArt = (p: Prints): Art =>
  art(p, 'fud', [-5, -38, 44, 4], g => {
    rect(g, INK.paper, -2, -36, 42, 38)
    rect(g, INK.cream, 0, -33, 38, 33)
    tint(g, p, 38, -33, 33, 9)
    g.strokeStyle = INK.paper
    g.lineWidth = 1.7
    g.beginPath()
    for (const y of [-26, -7]) {
      g.moveTo(0, y)
      g.lineTo(38, y)
    }
    g.stroke()
    for (const x of [0, 33]) {
      rect(g, INK.paper, x - (x ? 1.6 : 0), -33, 6.6, 33)
      rect(g, x ? INK.violet : INK.cream, x, -33, 5, 33)
      for (const y of [-29.6, -3.4]) rect(g, INK.paper, x + 1.6, y - 0.9, 1.8, 1.8)
    }
    p.put(g, 'FUD', 18.6, -11.4, 12.8, INK.paper)
  })
const lidArt = (p: Prints): Art =>
  art(p, 'fud|lid', [-5, -8, 44, 3], g => {
    rect(g, INK.paper, -4, -7, 46, 8.4)
    rect(g, INK.cream, -2, -5.4, 42, 5.2)
    tint(g, p, 40, -5.4, 5.2, 16)
  })

/** A crate of it. Something in there wants to be heard. */
function fud(g: G, p: Prints, t: number, seed: number, away: number, still: boolean) {
  put(g, crateArt(p))
  const beat = still ? 0 : Math.floor(t * 12 + seed * 5)
  const near = away < 0.7
  const up = still ? 0 : near ? 5 + (beat % 2) * 3 : [0, 4, 1, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0][beat % 14]
  if (up > 1) {
    // Bad news, trying to get out.
    rect(g, INK.paper, 1, -33 - up, 36, up + 1)
    for (const [x, ink, n] of [[6, INK.red, 0], [16, INK.cream, 1], [26, INK.red, 2]] as const) {
      const h = Math.min(up + 2, 3 + hash(beat * 0.5 + n) * 7)
      rect(g, ink, x, -33 - h, 7, h)
    }
  }
  turned(g, up > 1 ? 38 : 0, -33 - up * 0.4, up > 1 ? up * 0.026 : 0, () => put(g, lidArt(p), up > 1 ? -38 : 0, 0))
}

/** One jaw of a trap, lying open to the right of its hinge. */
const jawArt = (p: Prints): Art =>
  art(p, 'trap|jaw', [-5, -27, 28, 8], g => {
    const outer = (k: number): P => [(1 - k) * (1 - k) * 0 + 2 * k * (1 - k) * 21 + k * k * 21, 2 * k * (1 - k) * 1.5 + k * k * -19]
    const n = 8
    const out: P[] = Array.from({ length: n + 1 }, (_, i) => outer(i / n))
    const inn: P[] = out.map(([x, y], i) => [x - 2.4 - (i / n) * 3, y - 5 + (i / n) * 3.4])
    // Long teeth, and they lean inwards.
    for (let i = 1; i < n; i += 2) {
      const [[ax, ay], [bx, by]] = [inn[i - 1], inn[i + 1]]
      shape(g, INK.red, [[ax, ay + 1], [(ax + bx) / 2 - 8.4, (ay + by) / 2 - 7.2], [bx, by + 1]], 1.7)
    }
    shape(g, INK.cream, [...out, ...inn.reverse()], 2)
    g.strokeStyle = INK.grey
    g.lineWidth = 1.8
    g.beginPath()
    for (const [x, y] of out.slice(3)) g.lineTo(x - 1.4, y)
    g.stroke()
  })
const trapArt = (p: Prints): Art =>
  art(p, 'trap|foot', [-10, -14, 58, 4], g => {
    // A chain, and what it is chained to.
    g.strokeStyle = INK.grey
    g.lineWidth = 2
    for (const x of [40, 45]) g.strokeRect(x - 1, -4, 4, 2.4)
    shape(g, INK.cream, [[-6, 0], [-3, -5], [43, -5], [46, 0]], 1.8)
    for (const x of [3, 37]) {
      g.fillStyle = INK.paper
      g.beginPath()
      g.arc(x, -3.6, 2.4, 0, 7)
      g.fill()
    }
  })

/** A bear trap, a bear market: `shut` runs from 0 to 1. */
export function trap(g: G, p: Prints, t: number, away: number, shut: number, still: boolean) {
  const beat = still ? 0 : Math.floor(t * 12)
  // It opens that little bit wider when somebody is coming.
  const wide = shut > 0 ? 0 : away < 0.6 && !still ? 0.13 + (beat % 2) * 0.05 : beat % 17 < 2 && !still ? 0.05 : 0
  const jump = shut > 0 && shut < 1 ? 5 : 0
  g.save()
  g.translate(0, -jump)
  const a = wide - shut * 0.86
  for (const side of [-1, 1]) {
    g.save()
    g.translate(20 + side * 1.5, -3)
    g.scale(side, 1)
    g.rotate(a)
    put(g, jawArt(p))
    g.restore()
  }
  put(g, trapArt(p))
  if (shut < 0.5) {
    rect(g, INK.paper, 12, -10, 16, 5)
    rect(g, INK.red, 13.4, -9, 13.2, 3.4)
  }
  g.restore()
}

/** A wick standing up out of the road, still smouldering. */
const wickArt = (p: Prints): Art =>
  art(p, 'wick', [-8, -54, 22, 4], g => {
    for (const a of [-0.62, -0.2, 0.24, 0.6]) turned(g, 6, -37, a, () => shape(g, INK.cream, [[-1.8, 2], [-0.6, -11 + Math.abs(a) * 5], [1.8, 2]], 1.4))
    shape(g, INK.cream, [[-3, 0], [0.6, -6], [11.4, -6], [15, 0]], 1.6)
    braid(g, 6, -37, 0, 10.5)
    shape(g, INK.paper, [[0.6, -37.4], [11.4, -37.4], [11.4, -33], [8, -35.4], [5.4, -32], [2.6, -35]])
  })
function wick(g: G, p: Prints, t: number, seed: number, away: number, still: boolean) {
  const beat = still ? 0 : Math.floor(t * 10 + seed)
  const stiff = away < 0.55
  const a = still ? 0 : stiff ? (beat % 2 ? 0.02 : -0.02) : Math.sin(t * 2.4 + seed) * 0.09
  turned(g, 6, 0, a, () => {
    put(g, wickArt(p), -6, 0)
    // An ember, on three drawings.
    if (!still && beat % 5 > 2 && !stiff) return
    shape(g, INK.amber, [[-3, -40], [0, -46 - (beat % 2) * 2], [3, -40], [0, -37]])
  })
}

// ------------------------------------------------------------------- the kegs

const kegArt = (p: Prints): Art =>
  art(p, 'keg', [-6, -46, 34, 4], g => {
    const barrel = () => {
      g.beginPath()
      g.moveTo(4.5, -37)
      g.lineTo(23.5, -37)
      g.quadraticCurveTo(33.5, -18.5, 23.5, 0)
      g.lineTo(4.5, 0)
      g.quadraticCurveTo(-5.5, -18.5, 4.5, -37)
      g.closePath()
    }
    barrel()
    g.strokeStyle = INK.paper
    g.lineWidth = 5
    g.stroke()
    g.fillStyle = INK.red
    g.fill()
    g.save()
    g.clip()
    tint(g, p, 30, -38, 40, 11)
    // Two staves in the light, and a gap between the rest.
    g.lineWidth = 2
    for (const [x, ink] of [[-9.6, INK.cream], [6.4, INK.paper]] as const) {
      g.strokeStyle = ink
      g.beginPath()
      g.moveTo(14 + x * 0.7, -37)
      g.quadraticCurveTo(14 + x * 1.36, -18.5, 14 + x * 0.7, 0)
      g.stroke()
    }
    rect(g, INK.red, 0, -26, 26, 15)
    for (const y of [-32.6, -8.6]) {
      rect(g, INK.paper, -4, y - 1.2, 36, 6.6)
      rect(g, INK.cream, -4, y, 36, 4.2)
      rect(g, INK.violet, 23, y, 9, 4.2)
    }
    g.restore()
    p.put(g, '100X', 13.6, -14, 11, INK.cream)
    // The bung, and the cord going in.
    rect(g, INK.paper, 8.6, -43, 10.8, 6)
    rect(g, INK.cream, 10.6, -41.4, 6.8, 5)
  })
/** What it is made of, once it no longer is: a stave, and half a hoop. */
const staveArt = (p: Prints, n: number): Art =>
  art(p, `keg|stave${n}`, [-9, -23, 9, 23], g => {
    if (n) {
      g.lineCap = 'butt'
      for (const [ink, w] of [[INK.paper, 7], [INK.cream, 4]] as const) {
        g.strokeStyle = ink
        g.lineWidth = w
        g.beginPath()
        g.arc(9, 0, 13, Math.PI * 0.62, Math.PI * 1.38)
        g.stroke()
      }
      return
    }
    shape(g, INK.red, [[-4, -18], [3, -20], [5.4, 0], [3.4, 20], [-1, 14], [-4, 18], [-1.4, 0]], 2.2)
    shape(g, INK.violet, [[3, -20], [5.4, 0], [3.4, 20], [1.6, 17], [3, 0], [1, -19]])
    for (const y of [-13, 9]) rect(g, INK.paper, -3, y, 7.6, 3)
  })

/** Powder. `hot` is above 0 when a flame is on its way, and 1 when it is there. */
export function keg(g: G, p: Prints, t: number, seed: number, away: number, hot: number, still: boolean) {
  const beat = still ? 0 : Math.floor(t * 12 + seed)
  const rock = still ? 0 : hot > 0 ? [-0.11, 0.09, -0.07, 0.12][beat & 3] * (0.4 + hot) : away < 0.7 ? [-0.03, 0.03][beat & 1] : beat % 19 === 0 ? 0.05 : beat % 19 === 1 ? -0.03 : 0
  g.save()
  g.translate(14 + (rock > 0 ? 10 : -10), 0)
  g.rotate(rock)
  g.translate(rock > 0 ? -10 : 10, 0)
  const k = 1 + hot * 0.14
  g.scale(k, k * (beat % 2 && hot > 0 ? 1.05 : 1))
  put(g, kegArt(p), -14, 0)
  g.restore()
}

/** A cord lying along these points, from left to right. */
export function lace(g: G, at: readonly P[]) {
  if (at.length < 2) return
  g.lineJoin = g.lineCap = 'round'
  for (const [ink, w, dy] of [[INK.paper, 7, 0], [INK.cream, 4.4, 0], [INK.red, 1.5, 1.3]] as const) {
    g.strokeStyle = ink
    g.lineWidth = w
    g.beginPath()
    for (const [x, y] of at) g.lineTo(x, y + dy)
    g.stroke()
  }
  // The twist in it.
  g.lineCap = 'butt'
  g.strokeStyle = INK.paper
  g.lineWidth = 1.3
  g.beginPath()
  for (let i = 1; i < at.length; i++) {
    const [[ax, ay], [bx, by]] = [at[i - 1], at[i]]
    for (let x = ax - (ax % 8) + 8; x < bx; x += 8) {
      const y = ay + ((by - ay) * (x - ax)) / (bx - ax)
      g.moveTo(x + 1.8, y - 2.4)
      g.lineTo(x - 1.6, y + 2.4)
    }
  }
  g.stroke()
}

// ---------------------------------------------------------- what hangs overhead

/** What things hang from is not what matters about them: a shade back. */
const CHAIN = '#6b6358'

const CORD = 128
/** The end of a wick that hangs down. The point is at the bottom. */
const dangleArt = (p: Prints, w: number): Art =>
  art(p, `dangle|${w}`, [-w / 2 - 6, -CORD, w / 2 + 6, 3], g => {
    braid(g, 0, -CORD - 4, -10, w)
    shape(g, INK.cream, [[-w / 2 - 3, -14], [w / 2 + 3, -14], [0, 1]], 2)
    shape(g, INK.red, [[w * 0.12, -14], [w / 2 + 3, -14], [0, 1]])
  })
/** The lowest `long` units of it, or more of the same above for as far as it goes. */
function dangling(g: G, p: Prints, w: number, long: number) {
  const { c, x, y, w: wide, h } = dangleArt(p, w)
  for (let up = 0; up < long; up += up ? 100 : CORD) {
    const [from, high] = up ? [0, Math.min(100, long - up)] : [Math.max(0, CORD - long), h - Math.max(0, CORD - long)]
    g.drawImage(c, 0, (from / h) * c.height, c.width, (high / h) * c.height, x, up ? -up - high : y + from, wide, high)
  }
}
/** Hanging from (0, -long), with its point at (0, 0) when it hangs straight. */
export function dangle(g: G, p: Prints, w: number, long: number, a: number) {
  turned(g, 0, -long, a, () => {
    g.translate(0, long)
    dangling(g, p, w, long)
  })
}

const barArt = (p: Prints, w: number): Art =>
  art(p, `resistance|${w}`, [-6, -70, w + 6, 4], g => {
    rect(g, INK.paper, -2.4, -66.4, w + 4.8, 68.8)
    rect(g, INK.cream, 0, -64, w, 64)
    g.save()
    g.beginPath()
    g.rect(0, -64, w, 14)
    g.rect(0, -14, w, 14)
    g.clip()
    for (let i = -20; i < w + 20; i += 24) for (const y of [-50, 0]) shape(g, INK.red, [[i, y], [i + 13, y - 14], [i + 25, y - 14], [i + 12, y]])
    g.restore()
    rect(g, INK.paper, 0, -50, w, 2)
    rect(g, INK.paper, 0, -16, w, 2)
    for (const y of [-64, -14]) tint(g, p, w, y, 14, Math.min(24, w * 0.4))
    rect(g, INK.violet, w - 3.4, -48, 3.4, 32)
    // Where there is no room for the long word there is for the short one.
    if (w < 92) p.put(g, 'NO', w / 2 - 1, -24.4, Math.min(24, w * 0.56), INK.paper)
    else p.put(g, 'RESISTANCE', w / 2, -26, Math.min(20, w / 6.6), INK.paper)
    for (const x of [5, w - 5]) for (const y of [-57, -7]) {
      g.fillStyle = INK.paper
      g.beginPath()
      g.arc(x, y, 2.4, 0, 7)
      g.fill()
    }
  })

/** Everything about a sandwich above the hole in it. Its lettuce hangs down like teeth. */
const biteArt = (p: Prints, w: number): Art =>
  art(p, `sandwich|${w}`, [-8, -118, w + 8, 4], g => {
    const slice = (y: number, h: number) => {
      const r = 8
      g.fillStyle = INK.cream
      g.strokeStyle = INK.paper
      g.lineWidth = 4.4
      g.beginPath()
      g.roundRect(0, y, w, h, r)
      g.stroke()
      g.fill()
      g.save()
      g.clip()
      tint(g, p, w, y, h, 22)
      rect(g, INK.grey, 0, y + h - 4, w, 4)
      g.restore()
      for (const [x, d] of [[0.14, 6], [0.27, 8.5], [0.4, 6], [0.53, 8.5], [0.66, 6]] as const) rect(g, INK.grey, w * x, y + d, 4, 1.8)
    }
    const teeth = (y: number, long: number, ink: string, n: number, over: number) => {
      const at: P[] = [[-over, y - 5], [w + over, y - 5]]
      const each = (w + over * 2) / n
      for (let i = n; i > 0; i--) at.push([-over + i * each, y], [-over + (i - 0.5) * each, y + long * (0.8 + hash(i + n) * 0.2)])
      at.push([-over, y])
      shape(g, ink, at, 2)
    }
    // The machine that holds it, and whose machine it is.
    rect(g, INK.paper, 4, -117, w - 8, 24)
    rect(g, INK.violet, 6, -115, w - 12, 20)
    tint(g, p, w - 6, -115, 20, 9)
    p.put(g, 'BOT', w / 2 - 1, -99.4, 14.6, INK.cream)
    teeth(-13, 13, INK.mint, Math.max(4, Math.round(w / 12)), 4)
    slice(-47, 34)
    teeth(-54, 9, INK.amber, 3, 1)
    rect(g, INK.paper, -4, -66, w + 8, 12)
    rect(g, INK.red, -2, -64, w + 4, 8.6)
    tint(g, p, w + 2, -64, 8.6, 18)
    slice(-96, 31)
  })
const crustArt = (p: Prints, w: number): Art =>
  art(p, `sandwich|under|${w}`, [-10, -13, w + 10, 3], g => {
    g.fillStyle = INK.cream
    g.strokeStyle = INK.paper
    g.lineWidth = 4
    g.beginPath()
    g.roundRect(-6, -8, w + 12, 8, 3.5)
    g.stroke()
    g.fill()
    g.clip()
    tint(g, p, w + 6, -8, 8, 22)
  })

/** A sandwich around whoever comes through. `drop` is how far the top half has come down. */
export function sandwich(g: G, p: Prints, w: number, gap: number, drop: number, squash: number) {
  g.fillStyle = CHAIN
  for (const x of [10, w - 13]) g.fillRect(x, -700, 3, 586 + drop)
  put(g, crustArt(p, w), 0, gap)
  g.save()
  g.translate(w / 2, drop)
  g.scale(1 + squash * 0.09, 1 - squash * 0.14)
  put(g, biteArt(p, w), -w / 2, 0)
  g.restore()
}

const stopArt = (p: Prints): Art =>
  art(p, 'stop', [-36, -36, 36, 36], g => {
    for (const [r, ink] of [[34, INK.paper], [31.6, INK.cream], [27.8, INK.red]] as const) shape(g, ink, Array.from({ length: 8 }, (_, i): P => [Math.cos(Math.PI / 8 + (i * Math.PI) / 4) * r, Math.sin(Math.PI / 8 + (i * Math.PI) / 4) * r]))
    g.save()
    trace(g, Array.from({ length: 8 }, (_, i): P => [Math.cos(Math.PI / 8 + (i * Math.PI) / 4) * 27.8, Math.sin(Math.PI / 8 + (i * Math.PI) / 4) * 27.8]))
    g.clip()
    tint(g, p, 28, -30, 60, 14)
    g.restore()
    p.put(g, 'STOP', 0, 0.4, 19.6, INK.cream)
    p.put(g, 'LOSS', 0, 16.4, 16, INK.cream)
  })
/** A stop loss, on a chain. `face` is how much of its front it shows. */
export function stop(g: G, p: Prints, a: number, face: number) {
  g.save()
  g.translate(0, -300)
  g.rotate(a)
  // Links, a drawing at a time.
  g.strokeStyle = CHAIN
  g.lineWidth = 2
  g.beginPath()
  for (let y = -420; y < 262; y += 11) g.rect(-2.2, y, 4.4, 7)
  g.stroke()
  g.translate(0, 300)
  g.scale(face, 1)
  put(g, stopArt(p))
  g.restore()
}

// ------------------------------------------------- what falls from the sky, or not

/** What a drop hangs from: y is the edge of the canopy, and the load is at (0, 0). */
export function parachute(g: G, y: number, sway: number) {
  g.save()
  g.rotate(sway)
  // It fills and gives as it swings.
  const half = 31 - Math.abs(sway) * 26
  const high = 27 + Math.abs(sway) * 34
  g.strokeStyle = INK.cream
  g.lineWidth = 1.5
  g.beginPath()
  for (const u of [-1, -0.36, 0.36, 1]) {
    g.moveTo(u * half, y)
    g.lineTo(u * 9, -20)
  }
  g.stroke()
  const gores = 6
  const edge = (i: number) => Math.sin(((i / gores) * 2 - 1) * (Math.PI / 2)) * half
  const gore = (from: number, to: number) => {
    g.beginPath()
    g.moveTo(edge(from), y)
    g.quadraticCurveTo(edge(from) * 0.98, y - high * 0.86, 0, y - high)
    g.quadraticCurveTo(edge(to) * 0.98, y - high * 0.86, edge(to), y)
    for (let i = to; i > from; i--) g.quadraticCurveTo((edge(i) + edge(i - 1)) / 2, y - 5.4, edge(i - 1), y)
    g.closePath()
  }
  gore(0, gores)
  g.strokeStyle = INK.paper
  g.lineWidth = 4
  g.stroke()
  g.fillStyle = INK.cream
  g.fill()
  for (const [i, ink] of [[1, INK.red], [3, INK.red], [5, INK.violet]] as const) {
    gore(i, i + 1)
    g.fillStyle = ink
    g.fill()
  }
  rect(g, INK.cream, -3, y - high - 3, 6, 4)
  g.restore()
}

/** The barrier: plates of a safe, turning. `left` is how much of it is left, 0 to 1. */
export function barrier(g: G, y: number, t: number, left: number, still: boolean) {
  const plates = 6
  const beat = Math.floor(t * 11)
  // On its last legs every other plate drops out in turn: never all of it at once.
  const going = left < 0.24 && !still
  const [rx, ry] = [42, 48]
  const turn = still ? 0 : t * 1.7
  g.save()
  g.translate(2, y)
  g.lineCap = 'butt'
  for (const [ink, fat, out] of [[INK.paper, 11, 0], [INK.violet, 7, 0], [INK.cream, 2.2, 2.8]] as const) {
    g.strokeStyle = ink
    g.lineWidth = fat
    g.beginPath()
    for (let i = 0; i < plates; i++) {
      if (going && (i + beat) % 2) continue
      const a = turn + (i / plates) * Math.PI * 2
      g.moveTo(Math.cos(a) * (rx + out), Math.sin(a) * (ry + out))
      g.ellipse(0, 0, rx + out, ry + out, 0, a, a + (Math.PI * 2) / plates - 0.2)
    }
    g.stroke()
  }
  // A bolt at either end of every plate.
  g.fillStyle = INK.cream
  g.beginPath()
  for (let i = 0; i < plates; i++) {
    if (going && (i + beat) % 2) continue
    for (const d of [0.1, Math.PI / 3 - 0.3]) {
      const a = turn + (i / plates) * Math.PI * 2 + d
      const [bx, by] = [Math.cos(a) * (rx - 1), Math.sin(a) * (ry - 1)]
      g.moveTo(bx + 1.5, by)
      g.arc(bx, by, 1.5, 0, 7)
    }
  }
  g.fill()
  g.restore()
}

// -------------------------------------------------------------------- the roof

const TILE = 208
const TILE_H = 420
/** Printed coarse, as something this size would be: flat red at its lower edge, and further from the light the higher it goes. */
const ROOF_DARK = '#a5303c'
const roofTile = (p: Prints): Art =>
  art(p, 'roof', [0, -TILE_H, TILE, 0], g => {
    rect(g, INK.red, 0, -TILE_H, TILE, TILE_H)
    const pitch = 26
    g.fillStyle = ROOF_DARK
    g.beginPath()
    for (let row = 0; row * pitch * 0.5 < TILE_H + pitch; row++) {
      const y = -row * pitch * 0.5
      const r = pitch * 0.5 * Math.sqrt(Math.min(1, Math.max(0, (-y - 96) / (TILE_H - 130))))
      if (r < 1) continue
      for (let col = -1; col <= (TILE / pitch) * 2 + 1; col++) {
        if ((row + col) % 2) continue
        const x = col * pitch * 0.5
        g.moveTo(x + r, y)
        g.arc(x, y, r, 0, 7)
      }
    }
    g.fill()
  })
/** The side of it that is turned away: the same dots, in the dark ink, up to an edge of the second one. */
const SIDE = 84
const SIDE_H = 156
const roofSide = (p: Prints): Art =>
  art(p, 'roof|side', [-SIDE, 0, 0, SIDE_H], g => {
    rect(g, INK.violet, -26, 0, 26, SIDE_H)
    const pitch = 13
    g.fillStyle = INK.paper
    g.beginPath()
    for (let row = -1; row * pitch * 0.5 <= SIDE_H + pitch; row++)
      for (let col = 0; col * pitch * 0.5 <= SIDE - 20; col++) {
        if ((row + col) & 1) continue
        const x = col * pitch * 0.5
        const r = pitch * 0.52 * Math.sqrt(x / (SIDE - 20))
        if (r < 0.8) continue
        g.moveTo(x - SIDE + r, row * pitch * 0.5)
        g.arc(x - SIDE, row * pitch * 0.5, r, 0, 7)
      }
    g.fill()
  })

export interface Slab {
  x0: number
  x1: number
  /** Its lower edge, and how much of a jolt is still in it, 0 to 1. */
  y: number
  shock: number
  /** How many times it has come down. */
  jolts: number
  seed: number
  /** The score is in front of it: the word keeps its voice down. */
  quiet: boolean
}

/** The underside of a red candle the size of a building. Only what is between l and r is drawn. */
export function roofSlab(g: G, p: Prints, s: Slab, l: number, r: number, top: number) {
  const [from, to] = [Math.max(s.x0, l), Math.min(s.x1, r)]
  if (to <= from || s.y <= top) return
  const tile = roofTile(p)
  g.save()
  g.beginPath()
  g.rect(from, top, to - from, s.y - top)
  g.clip()
  if (s.y - TILE_H > top) rect(g, ROOF_DARK, from, top, to - from, s.y - TILE_H - top + 1)
  // A hair over, so that no seam shows.
  for (let x = Math.floor((from - s.x0) / TILE) * TILE + s.x0; x < to; x += TILE) g.drawImage(tile.c, x, s.y - TILE_H, TILE + 0.9, TILE_H)
  // The word on it, now and then. The last one stays clear of the shadow at the end.
  const word = (n: number) => Math.min(s.x0 + 420 + n * 1300, s.x1 - SIDE - 410)
  // Cracks run up from the edge, a few more every time.
  if (s.jolts > 0) {
    g.strokeStyle = INK.paper
    g.lineWidth = 3
    g.lineJoin = 'miter'
    g.beginPath()
    for (let i = Math.floor((from - s.x0) / 190); i <= (to - s.x0) / 190; i++) {
      if (hash(i + s.seed) > 0.2 + s.jolts * 0.2) continue
      let [x, y] = [s.x0 + i * 190 + hash(i * 3.1) * 90, s.y]
      // Not through the word.
      const w = word(Math.max(0, Math.round((x - s.x0 - 610) / 1300)))
      if (x > w - 35 && x < w + 440) continue
      g.moveTo(x, y)
      for (let k = 0; k < 2 + s.jolts; k++) {
        x += (hash(i * 7 + k) - 0.5) * 38
        y -= 10 + hash(i * 5 + k) * 16
        g.lineTo(x, y)
      }
    }
    g.stroke()
  }
  for (let n = Math.max(0, Math.floor((from - s.x0 - 830) / 1300)); s.x0 + 420 + n * 1300 < Math.min(to, s.x1); n++) p.put(g, 'LIQUIDATION', word(n), s.y - 26, 52, s.quiet ? ROOF_DARK : INK.paper, 'left')
  // Its two ends: light on the one, shadow on the other.
  rect(g, INK.cream, s.x0 + 14, top, 7, s.y - top - 40)
  if (s.x1 - SIDE < r) for (let y = s.y - SIDE_H; y > top - SIDE_H; y -= SIDE_H) put(g, roofSide(p), s.x1, y)
  g.restore()
  // The edge that matters: cream, on a dark line, with nothing in front of it.
  rect(g, INK.paper, from, s.y - 9, to - from, 11.5)
  rect(g, INK.cream, from, s.y - 6.4, to - from, 6.4 + s.shock * 2.4)
}

// --------------------------------------------------------- what is left of them

/** Something that has been dealt with, on its way out. x and y are its middle. */
export interface Piece {
  art: Art
  x: number
  y: number
  vx: number
  vy: number
  turn: number
  spin: number
  age: number
  /** Until then it stays where it is. */
  wait: number
  life: number
  /** The road: it comes down on it once. */
  floor: number
  how: 'fall' | 'leaf' | 'flat' | 'jet' | 'away' | 'slip' | 'dizzy' | 'crush'
}

type Way = 'tear' | 'slice' | 'burst' | 'holes'
interface Cut {
  art: Art
  /** Where its middle was in the whole drawing. */
  x: number
  y: number
}

/** A part of a drawing, with an edge of `rim` where it was cut. */
function part(p: Prints, key: string, from: Art, at: readonly P[], rim: string): Cut {
  const fat = Math.min(3.6, Math.max(1.8, Math.min(from.w, from.h) / 15))
  const xs = at.map(q => q[0])
  const ys = at.map(q => q[1])
  const box = [Math.max(from.x, Math.min(...xs)), Math.max(from.y, Math.min(...ys)), Math.min(from.x + from.w, Math.max(...xs)), Math.min(from.y + from.h, Math.max(...ys))] as const
  const [x, y] = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2]
  const made = art(p, key, [box[0] - x, box[1] - y, Math.max(box[2], box[0] + 1) - x, Math.max(box[3], box[1] + 1) - y], g => {
    g.translate(-x, -y)
    g.save()
    trace(g, at)
    g.clip()
    put(g, from)
    g.restore()
    within(g, () => {
      trace(g, at)
      g.strokeStyle = INK.paper
      g.lineWidth = fat + 2.4
      g.stroke()
      g.strokeStyle = rim
      g.lineWidth = fat
      g.stroke()
    })
  })
  return { art: made, x, y }
}

/** The same drawing in pieces. Made the first time somebody asks for it. */
function cuts(p: Prints, key: string, whole: Art, way: Way): Cut[] {
  const [l, t, r, b] = [whole.x - 9, whole.y - 9, whole.x + whole.w + 9, whole.y + whole.h + 9]
  const [w, h] = [r - l, b - t]
  if (way === 'holes') {
    const [x, y] = [whole.x + whole.w / 2, whole.y + whole.h / 2]
    const made = art(p, `${key}|holes`, [-whole.w / 2, -whole.h / 2, whole.w / 2, whole.h / 2], g => {
      put(g, whole, -x, -y)
      for (const [hx, hy, size] of [[-0.1, 0.12, 5.4], [0.13, 0.2, 4], [0.02, 0.32, 3.2]] as const) {
        const at = Array.from({ length: 9 }, (_, i): P => {
          const [a, d] = [(i / 9) * Math.PI * 2, size * (i % 2 ? 1.75 : 1.05)]
          return [hx * whole.w + Math.cos(a) * d, hy * whole.h + Math.sin(a) * d]
        })
        within(g, () => shape(g, INK.cream, at))
        g.save()
        g.globalCompositeOperation = 'destination-out'
        g.beginPath()
        g.arc(hx * whole.w, hy * whole.h, size * 0.8, 0, 7)
        g.fill()
        g.restore()
      }
    })
    return [{ art: made, x, y }]
  }
  if (way === 'burst') {
    const [cx, cy] = [l + w * 0.44, t + h * 0.58]
    const n = 8
    const ray = (i: number): [P, P] => {
      const a = ((i % n) / n) * Math.PI * 2 + (hash((i % n) + key.length) - 0.5) * 0.5
      const kink = a + (hash((i % n) + 9) - 0.5) * 0.7
      return [[cx + Math.cos(kink) * w * 0.2, cy + Math.sin(kink) * h * 0.2], [cx + Math.cos(a) * (w + h), cy + Math.sin(a) * (w + h)]]
    }
    return Array.from({ length: n }, (_, i) => part(p, `${key}|burst${i}`, whole, [[cx, cy], ...ray(i), ray(i + 1)[1], ray(i + 1)[0]], INK.paper))
  }
  // Across, rising to the right: torn, or as straight as light.
  const torn = way === 'tear'
  const n = torn ? 9 : 1
  const line = Array.from({ length: n + 1 }, (_, i): P => [l + (w * i) / n, t + h * (torn ? 0.56 : 0.6) - ((i / n - 0.5) * w) * (torn ? 0.16 : 0.42) + (torn ? (i % 2 ? -1 : 1) * (2.4 + hash(i) * 3.4) : 0)])
  const rim = torn ? INK.cream : INK.amber
  return [part(p, `${key}|${way}0`, whole, [...line, [r, b + h], [l, b + h]], rim), part(p, `${key}|${way}1`, whole, [...line, [r, t - h], [l, t - h]], rim)]
}

/** One drawing of a thing as it stood, to be cut up. Its key and itself. */
function portrait(p: Prints, skin: Skin, w: number, h: number): [string, Art] {
  if (skin === 'bear') return ['bear', bearArt(p, 'hurt')]
  if (skin === 'plane') return ['plane', planeArt(p, 1)]
  if (skin === 'gas') return ['gas', gasArt(p)]
  if (skin === 'fud') return ['fud', art(p, 'fud|all', [-5, -42, 44, 4], g => (put(g, crateArt(p)), put(g, lidArt(p), 0, -33)))]
  if (skin === 'trap') return ['trap', art(p, 'trap|all', [-10, -34, 58, 4], g => trap(g, p, 0, 9, 0, true))]
  if (skin === 'keg') return ['keg', kegArt(p)]
  if (skin === 'orders') return [`orders${Math.round(h)}`, art(p, `orders${Math.round(h)}`, [-12, -h - 4, 48, 4], g => orders(g, p, 0, 0, w, h, 1))]
  if (skin === 'sandwich') return [`sandwich${w}`, biteArt(p, w)]
  if (skin === 'resistance') return [`resistance${w}`, barArt(p, w)]
  if (skin === 'stop') return ['stop', art(p, 'stop|all', [-8, -64, 64, 8], g => put(g, stopArt(p), 28, -28))]
  if (skin === 'wick' && h < 60 && w < 15) return ['wick', wickArt(p)]
  const [fat, long] = [Math.min(16, w), Math.min(h, 100)]
  if (skin === 'strike') return [`strike${w}`, art(p, `strike${w}`, [-6, -52, w + 6, 4], g => spike(g, w / 2, w / 2 + 3, 0, -48))]
  return [`dangle${fat}|${long}`, art(p, `dangle${fat}|${long}`, [w / 2 - fat / 2 - 6, -long, w / 2 + fat / 2 + 6, 3], g => {
    g.translate(w / 2, 0)
    dangling(g, p, fat, long)
  })]
}
const barW = (w: number) => Math.round(w / 4) * 4
export const sandwichW = (w: number) => Math.round((Math.max(w, 46) + 14) / 8) * 8

/** How far each set of prints has got with what follows. */
const warmed = new WeakMap<Prints, number>()
const POSES: readonly BearPose[] = [0, 1, 2, 3, 4, 5, 'sleep', 'wake', 'rise', 'rear', 'roar', 'hurt']
const SIZES: readonly (readonly [Skin, number, number])[] = [['bear', 62, 42], ['plane', 40, 22], ['gas', 28, 38], ['fud', 38, 38], ['wick', 12, 44], ['trap', 40, 26], ['keg', 28, 38], ['orders', 34, 90]]

/**
 * Makes one drawing ahead of time, so that the first bear of a run does not cost
 * a frame just when it matters. Called every frame; soon it has nothing left to do.
 */
export function warm(p: Prints) {
  const n = warmed.get(p) ?? 0
  if (n >= (POSES.length + SIZES.length) * 4) return
  warmed.set(p, n + 1)
  // One in four frames, the others have work of their own.
  if (n % 4) return
  const i = n / 4
  if (i < POSES.length) return void bearArt(p, POSES[i])
  const [skin, w, h] = SIZES[i - POSES.length]
  wreckage(p, { skin, by: 'stick', x: 0, y: 0, w, h }, 0)
}

/** Of the ways to stop something, this is what each of them leaves. `v` is how fast the runner goes. */
export function wreckage(p: Prints, e: { skin: Skin; by: 'stick' | WeaponKind | 'wallet'; x: number; y: number; w: number; h: number }, v: number): Piece[] {
  const { skin, by } = e
  const w = skin === 'sandwich' ? sandwichW(e.w) : skin === 'resistance' ? barW(e.w) : Math.round(e.w)
  const x = skin === 'sandwich' ? e.x + e.w / 2 - w / 2 : e.x
  const floor = -e.y + (HANGS.includes(skin) || e.h > 200 ? 33 : 0)
  const y = -e.y - (skin === 'plane' ? e.h / 2 : 0)
  const rnd = (a: number, b: number) => a + Math.random() * (b - a)
  const from = (c: Cut, more: Partial<Piece>): Piece => ({ art: c.art, x: x + c.x, y: y + c.y, vx: v * 0.9, vy: 0, turn: 0, spin: 0, age: 0, wait: 0, life: 1.3, floor, how: 'fall', ...more })
  const [key, whole] = portrait(p, skin, w, e.h)
  const all: Cut = { art: part(p, `${key}|whole`, whole, [[whole.x - 9, whole.y - 9], [whole.x + whole.w + 9, whole.y - 9], [whole.x + whole.w + 9, whole.y + whole.h + 9], [whole.x - 9, whole.y + whole.h + 9]], INK.paper).art, x: whole.x + whole.w / 2, y: whole.y + whole.h / 2 }
  const paper = skin === 'plane'

  if (skin === 'keg')
    return Array.from({ length: 7 }, (_, i) => {
      const a = Math.PI * (0.92 - i * 0.14)
      return from({ art: staveArt(p, i % 3 === 1 ? 1 : 0), x: 14 + Math.cos(a) * 16, y: -20 - Math.sin(a) * 14 }, { vx: v * 0.75 + Math.cos(a) * rnd(340, 620), vy: -Math.sin(a) * rnd(480, 820), turn: rnd(0, 6), spin: rnd(-16, 16), life: rnd(0.8, 1.2) })
    })
  if (skin === 'orders' && by !== 'laser' && by !== 'hammer') {
    // It was only ever a stack: what is hit goes first, and what stood on it comes down after.
    const each = e.h / 4
    const hard = by !== 'pistol'
    return SLABS.split('').map((_, i) => {
      const a = slabArt(p, i)
      const hit = i === 2
      return from({ art: { ...a, x: -a.w / 2, y: -a.h / 2 }, x: 18, y: -(i + 0.5) * each }, hard
        ? { vx: v * 0.7 + rnd(180, 420) * (0.6 + i * 0.2), vy: -rnd(160, 340) - i * 110, spin: rnd(3, 8) }
        : { vx: hit ? v + 620 : v * (0.55 + i * 0.1), vy: hit ? -120 : i === 3 ? 0 : -60 - i * 40, spin: hit ? 9 : 1.2 + i * 1.1, wait: hit ? 0 : i === 3 ? 0.05 : 0.09 + (2 - i) * 0.04 })
    })
  }
  if (by === 'hammer') {
    if (paper) return [from({ art: ballArt(p), x: 22, y: 0 }, { how: 'away', vx: v + 900, vy: -760, spin: 22, life: 0.8 })]
    if (HANGS.includes(skin) || e.h > 200) return [from(all, { how: 'away', vx: v + 760, vy: -820, spin: 9, life: 0.9 })]
    const a = skin === 'bear' ? bearRug(p) : whole
    return [from({ art: a, x: 0, y: 0 }, { how: 'flat', vx: 0, turn: skin === 'bear' ? 1 : 0, life: 1.6 })]
  }
  if (by === 'wallet') return [from(all, { vx: v + rnd(260, 420), vy: -rnd(560, 760), spin: rnd(7, 11), life: 1.1 })]
  if (by === 'laser') {
    // For a moment nothing has happened. Then the top half slides off.
    const [low, high] = cuts(p, key, whole, 'slice')
    return [from(low, { wait: 0.2, vx: v * 0.8, vy: -40, spin: -1.6, life: 1.2, how: paper ? 'leaf' : 'fall' }), from(high, { how: 'slip', wait: 0.11, vx: v * 0.95, vy: -30, spin: 2.6, life: 1.3 })]
  }
  if (by === 'shotgun') {
    const [low, high] = cuts(p, key, whole, 'tear')
    if (paper) return [from(low, { how: 'leaf', vx: v + 160, vy: 80, spin: -9, life: 1 }), from(high, { how: 'leaf', vx: v + 420, vy: -380, spin: 12, life: 1.2 })]
    return [from(low, { vx: v * 0.8 + 90, vy: -150, spin: 2.6, wait: 0.05 }), from(high, { vx: v + 420, vy: -520, spin: 8.5 })]
  }
  if (by === 'pistol') {
    const [shot] = cuts(p, key, whole, 'holes')
    // Straight into a spin, and down.
    if (paper) return [from(shot, { vx: v * 0.98, vy: -300, spin: -15, life: 0.9, floor: 1e9 })]
    if (skin === 'gas') return [from(shot, { how: 'jet', vx: v + 120, vy: -640, spin: 17, life: 1.2 })]
    return [from(shot, { how: 'crush', vx: v + (skin === 'bear' ? 150 : 210), vy: skin === 'bear' ? -190 : -330, spin: skin === 'bear' ? 3.4 : 6, wait: skin === 'bear' ? 0.17 : 0.1 })]
  }
  // Dynamite does not leave much.
  const mid = whole.x + whole.w * 0.4
  return cuts(p, key, whole, 'burst').map(c => from(c, { how: paper ? 'leaf' : 'fall', vx: v * 0.75 + (c.x - mid) * rnd(9, 18), vy: (c.y - whole.y - whole.h) * rnd(7, 14) - 120, spin: rnd(-13, 13), life: rnd(0.8, 1.3) }))
}
/** Not on the road, so there is nothing to be beaten flat against. */
const HANGS: readonly Skin[] = ['sandwich', 'resistance', 'stop', 'plane']

/** Trodden on: a bear springs back, and a plane does not. */
export function trod(p: Prints, skin: Skin, x: number, y: number, h: number, v: number): Piece {
  const bare = { turn: 0, age: 0, wait: 0, floor: -y }
  if (skin === 'plane') return { ...bare, art: ballArt(p), x: x + 22, y: -y - h / 2, vx: v * 0.12, vy: 60, spin: 7, wait: 0.1, life: 1.2, how: 'crush', floor: -y + 60 }
  return { ...bare, art: bearRug(p), x, y: -y, vx: 0, vy: 0, spin: 0, life: 2.4, how: 'dizzy' }
}

/** Run into. It goes over, and is left behind. */
export function knocked(p: Prints, b: Block, v: number): Piece | null {
  if (b.skin === 'strike' || b.skin === 'orders' || b.kind !== 'low') return null
  const [key, whole] = b.skin === 'trap' ? (['trap|shut', art(p, 'trap|closed', [-10, -34, 58, 4], g => trap(g, p, 0, 9, 1, true))] as const) : portrait(p, b.skin, Math.round(b.w), b.h)
  const all = part(p, `${key}|whole`, whole, [[whole.x - 9, whole.y - 9], [whole.x + whole.w + 9, whole.y - 9], [whole.x + whole.w + 9, whole.y + whole.h + 9], [whole.x - 9, whole.y + whole.h + 9]], INK.paper)
  return { art: all.art, x: b.x + whole.x + whole.w / 2, y: -b.y + whole.y + whole.h / 2, vx: v * 0.78, vy: -330, turn: 0, spin: 9, age: 0, wait: 0, life: 1, floor: -b.y, how: 'fall' }
}

/** Moves them all on, and leaves out the ones that are over. */
export function moveOn(all: Piece[], dt: number): Piece[] {
  if (all.length === 0) return all
  for (const f of all) {
    f.age += dt
    if (f.age < f.wait || f.how === 'flat' || f.how === 'dizzy') continue
    if (f.how === 'leaf') {
      // Paper has no hurry: it slows down, then it swings from side to side.
      f.vx *= 1 - dt * 1.9
      f.vy += (Math.min(170, 60 + f.age * 130) - f.vy) * Math.min(1, dt * 4)
      f.x += (f.vx + Math.sin(f.age * 7) * 90) * dt
      f.turn = Math.sin(f.age * 7 + 1) * 0.7 + f.spin * 0.12 * f.age
    } else {
      f.vy += (f.how === 'jet' ? 1100 : 1700) * dt
      f.x += f.vx * dt
      f.turn += f.spin * dt
    }
    f.y += f.vy * dt
    // One bounce, so that it weighs something. After that it is over the edge.
    const foot = f.floor - Math.min(f.art.w, f.art.h) * 0.36
    if (f.vy > 0 && f.y > foot && f.y < foot + 40 && f.floor < 1e8 && f.how !== 'leaf') {
      f.y = foot
      f.vy *= -0.34
      f.vx *= 0.82
      f.spin *= 0.7
      f.floor = 1e9
    }
  }
  return all.filter(f => f.age < f.life)
}

export function drawPiece(g: G, p: Prints, f: Piece, still: boolean) {
  // Everything leaves by getting smaller.
  const end = Math.min(1, (f.life - f.age) / 0.18)
  const beat = Math.floor(f.age * 14)
  g.save()
  if (f.how === 'flat') {
    // Three drawings: too flat, not flat enough, flat.
    const k = f.age < 0.05 ? 0.06 : f.age < 0.1 ? 0.3 : 0.17
    g.translate(f.x, f.y)
    if (f.turn) {
      g.scale(f.age < 0.05 ? 1.2 : f.age < 0.1 ? 0.94 : 1, (f.age < 0.05 ? 0.7 : f.age < 0.1 ? 1.35 : 1) * end)
      put(g, f.art)
    } else {
      g.translate(f.art.x + f.art.w / 2, 0)
      g.scale(1.62 - k * 0.8, k * end)
      put(g, f.art, -f.art.x - f.art.w / 2, 0)
    }
    g.restore()
    return
  }
  if (f.how === 'dizzy') {
    dizzy(g, p, f, still)
    g.restore()
    return
  }
  g.translate(f.x, f.y)
  if (f.age < f.wait) {
    if (f.how === 'crush') {
      // It takes the shot: back, further back, and then it goes.
      const k = Math.min(1, f.age / f.wait)
      g.translate(k < 0.35 ? 7 : 12, 0)
      g.rotate(k < 0.35 ? 0.1 : 0.2)
    } else if (f.how === 'slip' && f.age > f.wait - 0.03) g.translate(2, -1)
  } else if (f.how === 'slip') g.translate(-Math.min(1, (f.age - f.wait) / 0.2) * 9, Math.min(1, (f.age - f.wait) / 0.2) * 4)
  const k = f.how === 'away' ? Math.max(0.05, 1 - (f.age / f.life) ** 1.4) : end
  g.rotate(f.turn)
  g.scale(k, k)
  if (f.how === 'jet' && !still && f.age < f.life - 0.3) {
    // Straight out of the hole.
    const long = 26 + (beat % 3) * 9
    shape(g, INK.paper, [[-2, 6], [-long - 5, 14 + (beat % 2) * 8], [-long + 4, 1]])
    shape(g, INK.amber, [[-3, 5], [-long, 11 + (beat % 2) * 7], [-long + 6, 3]])
  }
  put(g, f.art)
  g.restore()
}

/** Flat for a quarter of a second. Then up again, sat down, and seeing candles. */
function dizzy(g: G, p: Prints, f: Piece, still: boolean) {
  const { age } = f
  g.translate(f.x, f.y)
  if (age < 0.25) {
    g.scale(age < 0.05 ? 1.14 : 1, age < 0.05 ? 0.6 : age < 0.1 ? 1.3 : 1)
    put(g, bearRug(p))
    return
  }
  const up = age - 0.25
  const [kx, ky] = still ? [1, 1] : up < 0.05 ? [0.7, 1.34] : up < 0.1 ? [1.16, 0.84] : up < 0.15 ? [0.95, 1.07] : [1, 1]
  const sway = still ? 0 : Math.sin(up * 6) * 0.1
  const gone = Math.max(0, up - 1.1)
  g.translate(38, gone * gone * 1600)
  g.rotate(sway + gone * 2)
  g.scale(kx, ky)
  put(g, bearArt(p, 'sat'), -38, 0)
  g.rotate(-sway)
  for (let i = 0; i < 4; i++) {
    const a = (still ? 0 : up * 6.4) + (i * Math.PI) / 2
    const [cx, cy, k] = [-14 + Math.cos(a) * 25, -72 + Math.sin(a) * 7, 0.8 + Math.sin(a) * 0.24]
    rect(g, INK.paper, cx - 5 * k, cy - 8 * k, 10 * k, 16 * k)
    rect(g, INK.cream, cx - 0.9 * k, cy - 9.5 * k, 1.8 * k, 19 * k)
    rect(g, i % 2 ? INK.mint : INK.red, cx - 3.4 * k, cy - 6 * k, 6.8 * k, 12 * k)
  }
}

// ------------------------------------------------------------- the ones that stab

/** A wick on its way up or down: a flat blade, half in the light. */
export function spike(g: G, x: number, half: number, from: number, to: number) {
  shape(g, INK.red, [[x - half, from], [x + half, from], [x, to]], 2.4)
  shape(g, INK.cream, [[x - half, from], [x - half * 0.1, from], [x, to]])
}

/**
 * Where one is about to come, and which way: a striped bar as far as it will
 * reach, and arrows that light up one after the other. `up` is -1 out of the road, 1 out of the sky.
 */
export function warning(g: G, x: number, y: number, up: number, count: number, beat: number) {
  const wide = 29
  const edge = up < 0 ? y - 7 : y - 1
  rect(g, INK.paper, x - wide - 2, edge - 2, wide * 2 + 4, 11)
  rect(g, INK.cream, x - wide, edge, wide * 2, 7)
  g.fillStyle = INK.red
  g.beginPath()
  for (let i = 0; i < 4; i++) {
    const at = x - wide + i * 15
    g.moveTo(at, edge + 7)
    g.lineTo(at + 5, edge)
    g.lineTo(at + 13, edge)
    g.lineTo(at + 8, edge + 7)
  }
  g.fill()
  for (let i = 0; i < 3; i++) {
    // In the order it will travel. The last one to light does not keep still.
    const lit = i < count
    const n = up < 0 ? i : 2 - i
    const at = (up < 0 ? y - 21 : y - 13) - n * 17
    const k = lit && i === count - 1 && beat % 3 === 0 ? 1.25 : 1
    const arrow: readonly P[] = [[-13, -5 * up], [0, 6 * up], [13, -5 * up], [13, 1 * up], [0, 12 * up], [-13, 1 * up]].map(([ax, ay]): P => [x + ax * k, at + (ay - 3 * up) * k])
    shape(g, lit ? INK.red : ROOF_DARK, arrow, 2.4)
  }
}

/** Everything that stands or hangs still. `away` is how many seconds off the runner is, below 0 once past. */
export function stands(g: G, p: Prints, b: Block, t: number, away: number, still: boolean) {
  g.save()
  g.translate(b.x, -b.y)
  const seed = b.id % 97
  if (b.skin === 'gas') gas(g, p, t, seed, away, still)
  else if (b.skin === 'fud') fud(g, p, t, seed, away, still)
  else if (b.skin === 'wick') wick(g, p, t, seed, away, still)
  g.restore()
}

/** A bar across the way, on two chains. */
export function bar(g: G, p: Prints, w: number, sway: number) {
  const k = barW(w)
  g.strokeStyle = CHAIN
  g.lineWidth = 1.8
  g.beginPath()
  for (const x of [8, k - 12]) for (let y = -470; y < -66; y += 10) g.rect(x, y, 3.4, 6.4)
  g.stroke()
  turned(g, k / 2, -64, sway, () => put(g, barArt(p, k), -k / 2, 64))
}
