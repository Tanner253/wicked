import { cut, lay, pick, puff, slivers, star, tone } from './bang'
import { INK, type Prints } from './prints'

/**
 * The end, in one picture: the bag swells, tears open and lets go, and the
 * runner is thrown clear of it with nothing in his hand. It is composed like the
 * poster it comes from, and drawn on a dozen sheets: the first is held longest,
 * the last stays up. Every place in it follows from how long ago it was, so
 * nothing has to be remembered from one frame to the next.
 */

type G = CanvasRenderingContext2D

/** The far arm and leg, a shade down, as in the running figure. */
const FAR = '#a59d8d'

const many = <V,>(n: number, make: (i: number) => V): V[] => Array.from({ length: n }, (_, i) => make(i))

/** Upwards it has the room, downwards there is a road in the way. */
const STARS = many(3, i => star(i * 2.7 + 1.2, 19, 0.3))
const BACKS = many(3, i => star(i * 1.9 + 3.3, 15, 0.26))
/** The first sheet: all middle, so that whoever stands in it stands out. */
const GULP = star(4.4, 16, 0.5)
const HEARTS = many(3, i => star(i * 3.3 + 0.8, 11, 0.44))
/** Rays: a point towards the bag, broad where they leave the picture. */
const RAYS = many(3, i => slivers(i * 2.2 + 1.4, 11, 0.7, 7.5, 0.05, Math.PI * 0.98, Math.PI * 1.06))
const LOOSE = many(3, i => slivers(i * 1.6 + 2.8, 13, 0.92, 1.28, 0.026))

// ------------------------------------------------------------------- the bag

const TORN = new Path2D('M-22-70C-56-56-74-16-54-3C-30 4 30 4 54-3C74-16 58-54 26-72L19-55L11-74L3-50L-5-68L-12-51Z')
const TORNSIDE = new Path2D('M30-1C58 0 72-18 58-42C50-56 38-66 26-72L22-62C34-50 38-20 30-1Z')
const FLAPS = new Path2D('M-20-66L-40-94L-39-79L-64-88L-51-70L-74-66L-32-54Z M24-68L36-98L39-82L62-96L54-76L76-76L36-54Z')
const TEARS = new Path2D('M-12-51L-9-36L-14-26L-8-30L-4-20L-6-36L-10-52Z M3-50L7-38L3-26L9-32L15-16L11-36L5-51Z M19-55L22-44L20-36L27-42L22-57Z')
const LIGHT = new Path2D('M-46-38C-54-24-52-12-46-8C-49-16-48-28-42-42Z')
const FULL = new Path2D('M-12-104C-26-100-66-74-66-38C-66-8-34 3 0 3C34 3 66-8 66-38C66-74 26-100 12-104L22-124L8-116L0-128L-8-115L-24-122Z')
const FULLSIDE = new Path2D('M16-103C32-96 66-72 66-38C66-8 34 3 4 3C30-8 42-28 40-52C38-76 28-92 12-104Z')
/** Light coming through where it is about to go. */
const SPLITS = new Path2D('M-34-18L-22-34L-30-42L-12-58L-20-66L2-92L-6-66L4-58L-10-42L-4-34Z M8-10L18-28L10-34L26-60L24-38L34-34Z M-48-60L-38-62L-42-70L-30-84L-32-68L-24-64Z')

function bag(g: G, prints: Prints, x: number, y: number, k: number, torn: boolean) {
  g.save()
  g.translate(x, y)
  if (torn) {
    cut(g, FLAPS, 0, 0, k, INK.red, 3)
    lay(g, FLAPS, 0, 0, k, tone(g, prints, INK.paper, 0.42, 5, k))
    cut(g, TORN, 0, 0, k, INK.red, 3)
    lay(g, TORNSIDE, 0, 0, k, INK.violet)
    lay(g, TORNSIDE, 0, 0, k, tone(g, prints, INK.paper, 0.3, 5, k))
    lay(g, TEARS, 0, 0, k, INK.paper)
    lay(g, LIGHT, 0, 0, k, INK.cream)
  } else {
    cut(g, FULL, 0, 0, k, INK.red, 3.4)
    lay(g, FULLSIDE, 0, 0, k, INK.violet)
    lay(g, FULLSIDE, 0, 0, k, tone(g, prints, INK.paper, 0.3, 5, k))
    lay(g, SPLITS, 0, 0, k, INK.cream)
    g.fillStyle = INK.cream
    g.fillRect(-15 * k, -108 * k, 30 * k, 7 * k)
  }
  g.restore()
}

// ------------------------------------------------------------------ the runner

type P = readonly [x: number, y: number]
/** A tapered limb between two joints. */
const limb = (p: Path2D, a: P, ra: number, b: P, rb: number) => {
  const at = Math.atan2(b[1] - a[1], b[0] - a[0])
  p.moveTo(a[0] + Math.cos(at + Math.PI / 2) * ra, a[1] + Math.sin(at + Math.PI / 2) * ra)
  p.arc(a[0], a[1], ra, at + Math.PI / 2, at - Math.PI / 2)
  p.arc(b[0], b[1], rb, at - Math.PI / 2, at + Math.PI / 2)
  p.closePath()
}
const shape = (...limbs: [P, number, P, number][]) => {
  const p = new Path2D()
  for (const l of limbs) limb(p, ...l)
  return p
}
/** The hand that had the bag in it, open, and the leg behind. */
const FARSIDE = [
  shape([[18, -27], 4.6, [2, -33], 3.7], [[2, -33], 3.7, [-15, -45], 2.5]),
  new Path2D('M-12.4-45.6L-17.8-55L-17.6-48.6L-25-54L-20.8-47.2L-28.4-48.4L-21.2-44L-25.6-39.8L-15.6-41.6Z'),
  shape([[-1, 0], 6.4, [-21, 10], 4.9], [[-21, 10], 4.9, [-45, 9], 3]),
  new Path2D('M-43.4 5.4L-50.6 2.6C-55.6 5.6-59 11-60 15.6L-56.4 16.4C-53.6 13-48.6 12-43.6 12.2Z'),
]
const NEARSIDE = [
  shape([[2, 0], 6.8, [23, 6], 5.2], [[23, 6], 5.2, [14, 29], 3.2]),
  new Path2D('M10.6 27.4L18.2 30.4C21.6 32 27 37.6 27.6 41.4L24 42.6C19.8 39.8 13.6 37.4 9 36.8Z'),
]
const COAT = new Path2D('M26.4-34.4L17.6-34.6C10-29.6-1.6-17-8-5.6C-15-2-27-2.4-39.6-8.6C-35.6-2.4-30.6 .6-24.6 1.2C-30.6 4-36 4.2-41.4 3C-32.4 10.4-18 11-6 6.6L8 6.8C15 0 25.6-13 31-23.4Z')
const SHIRT = new Path2D('M26.8-33L31.4-24.6L16.4-6.2Z')
const TIE = new Path2D('M27.6-28.2L24.2-30.6C17-24.6 14.6-15.6 5.4-16C-2.4-16.4-6.8-22.6-16-20.4C-10-17.8-8.8-11.2 1.8-9.8C14.4-8.2 21.8-17.8 27.6-28.2Z')
const LAPEL = new Path2D('M26.4-34.4L20.8-27.4L22.6-23.8L14.6-16.6L16.2-6.4L14-6.6L11.8-17.2L19.2-24.2L17.6-27.8L23.8-35Z')
const NEARARM = [shape([[23, -27], 5.2, [41, -26], 4], [[41, -26], 4, [60, -36], 2.9])]
const PISTOL = new Path2D('M57.4-37.6L55.4-41.6L79.8-53.8L82.6-48.2L67.4-40.6L68.6-31.6L63.2-29L60-36.4Z')
const PISTOLSIDE = new Path2D('M57-38.4L56.2-40L80.8-52.2L82.6-48.2L67.4-40.6L68.6-31.6L66.4-30.6L64.6-39.8Z')
/** No face: a jaw and a nape. */
const SKULL = new Path2D('M24.2-33L25.8-38.4C23.4-40.2 22.2-43 22.4-46L18.4-47.6C20.6-54.4 26.6-57.4 31.8-56C37.2-55 40.4-51 40-46.2L41.2-42.8L39.8-41.8L39.6-38.2L35.8-37L33-31Z')

/** Long, black and wet, and all of it behind him now. */
const HAIR = new Path2D('M40.2-49.5C40-56.5 33.6-61.4 26-60C15-61.6 8-68.6-4-70.6C5-65 9-59 15.4-55.8C6-55.6-3-59-13-58C-3-54.4 5-49.6 14-48.4C7-46.4 1-43-7-41.4C4-38.4 13-38 19.4-39.8C17.4-35 13-31 8-29C17-28.6 23.4-32.4 25.8-38.4C23.6-43.4 26-48.8 31-49.8C34.4-50.6 37.6-50.4 40.2-49.5Z M36.6-52C41.6-47.6 43.4-42 41.6-36.4C40.8-42 38.8-46.8 34-50.6Z')
const GLEAM = new Path2D('M37-56C31-60.6 22-59.4 14-62.8C8-65.4 3-68.6-4-70.6C4-66.6 9-62 17-59.4C25-57 31-58.4 37-56Z M33-53.4C26-55 21-52.4 14-53C22-50.8 27-52.6 33-53.4Z')
const SHEEN = new Path2D('M20-52.4C10-52.4-2-56.6-13-58C-3-54.4 5-49.6 14-48.4C8-51 12-51.4 20-52.4Z M22-43.6C12-43.6 3-41.8-7-41.4C4-38.4 13-38 19.4-39.8C14-40.4 17-42 22-43.6Z')

/** Pieces of one body: the paper edge goes round all of them together. */
const body = (g: G, k: number, ink: string, rim: number, ...parts: Path2D[]) => {
  g.strokeStyle = INK.paper
  g.lineWidth = (rim * 2) / k
  g.lineJoin = 'round'
  if (rim) for (const p of parts) g.stroke(p)
  g.fillStyle = ink
  for (const p of parts) g.fill(p)
}

/** Thrown clear, and still the best dressed man on the chart. About a hundred units long, hips at (0, 0). */
export function thrown(g: G, x: number, y: number, k: number, turn: number, plain?: string) {
  g.save()
  g.translate(x, y)
  g.rotate(turn)
  g.scale(k, k)
  if (plain) body(g, k, plain, 0, ...FARSIDE, ...NEARSIDE, COAT, SKULL, HAIR, TIE, ...NEARARM, PISTOL)
  else {
    body(g, k, FAR, 2, ...FARSIDE)
    body(g, k, INK.cream, 2, ...NEARSIDE)
    body(g, k, INK.cream, 2, COAT)
    body(g, k, INK.paper, 0, SHIRT, LAPEL)
    body(g, k, INK.red, 1.2, TIE)
    body(g, k, INK.cream, 2, SKULL)
    body(g, k, INK.paper, 1.4, HAIR)
    body(g, k, INK.violet, 0, SHEEN)
    body(g, k, INK.cream, 0, GLEAM)
    body(g, k, INK.cream, 2, PISTOL)
    body(g, k, INK.violet, 0, PISTOLSIDE)
    body(g, k, INK.cream, 2, ...NEARARM)
  }
  g.restore()
}

// -------------------------------------------------------------- the blindfold

/** It comes down last, by itself, the way a leaf does. About forty units long. */
function ribbon(g: G, x: number, y: number, age: number, still: boolean) {
  // Twelve drawings a second, like everything else that flutters.
  const t = still ? 0.9 : Math.floor(age * 12) / 12
  const swing = Math.sin(t * 3.1)
  g.save()
  g.translate(x, y)
  g.rotate(swing * 0.5 - 0.12)
  g.scale(1.7, 1.7)
  const bend = Math.sin(t * 5.3) * 6
  const wave = Math.cos(t * 4.4) * 5
  // The band, a knot, and the two tails.
  const [band, tails] = [new Path2D(), new Path2D()]
  band.moveTo(24, -5 + bend * 0.5)
  band.quadraticCurveTo(12, -7 - bend, 0, -4)
  band.lineTo(0, 4.4)
  band.quadraticCurveTo(12, 2 - bend, 24, 4.4 + bend * 0.5)
  band.closePath()
  for (const [dy, long, k] of [[-1, 27, 1], [2.6, 21, -1]] as const) {
    tails.moveTo(0, -3 + dy)
    tails.bezierCurveTo(-long * 0.35, -9 * k + wave + dy, -long * 0.66, 9 * k + dy, -long, -2 * k + wave + dy)
    tails.lineTo(-long + 3, 6 * k + wave + dy)
    tails.bezierCurveTo(-long * 0.6, 14 * k + dy, -long * 0.3, -3 * k + wave + dy, 0, 3 + dy)
    tails.closePath()
  }
  body(g, 1, INK.violet, 2, tails)
  body(g, 1, INK.red, 2, band)
  g.fillStyle = INK.red
  g.fillRect(-4, -5, 8, 10)
  g.fillStyle = INK.violet
  g.fillRect(-4, 2.4, 8, 2.6)
  g.restore()
}

// ----------------------------------------------------------------- the picture

/** When each drawing gives way to the next. The first few go by at half speed, and the very first is held. */
const SHEETS = [0.024, 0.062, 0.1, 0.15, 0.21, 0.3, 0.42, 0.6] as const
/** How large the star is on each: a gulp, the bang, and then it settles. */
const SIZE = [0.9, 1.3, 1.02, 1.14, 0.98, 1.04, 0.96, 0.92, 0.88] as const

/** What he had in the bag, on its way up: closed forms, so nothing has to be kept. */
const LOOT = many(26, i => {
  const a = -Math.PI * (0.02 + 0.92 * pick(i, 1))
  const v = 560 + pick(i, 2) * 980
  return { vx: Math.cos(a) * v, vy: Math.sin(a) * v, size: 1 + pick(i, 3) * 0.9, spin: (pick(i, 4) - 0.5) * 15, ink: i % 5 === 0 ? INK.mint : i % 4 === 0 ? INK.red : INK.cream }
})

export interface Room {
  /** The view, in units: how wide it is, and how far up and down from the bang it goes. */
  wide: number
  up: number
}

export class Finale {
  private x = 0
  private y = 0
  private low = false
  private r = 300
  private far = { x: 300, y: -300 }

  /** `x`, `y` is where the bag stands. `low` is down in a gap, with the road above it. */
  begin(x: number, y: number, low: boolean, room: Room) {
    this.x = x
    this.y = y
    this.low = low
    this.resize(room)
  }

  resize({ wide, up }: Room) {
    this.r = Math.min(350, wide * 0.5)
    // He comes to rest where the end screen will not be: up, and never off the picture.
    this.far = { x: Math.min(330, wide * 0.36), y: -Math.min(up - 190, wide > up ? 330 : 520) }
  }

  /** Where he is by now, and how he is turned. */
  private flight(age: number): { x: number; y: number; turn: number; k: number } {
    const go = 1 - Math.exp(-age * 5.4)
    const drift = Math.max(0, age - 0.5)
    const { far } = this
    return {
      x: this.x + 16 + (far.x - 16) * go + 9 * Math.min(4, drift),
      y: this.y - 100 + (far.y + 100) * (1 - Math.exp(-age * 6.6)) + 5 * Math.min(4, drift) ** 1.5,
      // Once over, and then he has it.
      turn: -0.3 - Math.PI * 2 * Math.exp(-age * 9) + 0.05 * Math.min(4, drift),
      k: 1.1 + 0.5 * go,
    }
  }

  /** Everything up to the runner. `debris` is drawn between the star and the dust, or behind it all. */
  draw(g: G, prints: Prints, age: number, still: boolean, debris: () => void) {
    let sheet = 0
    while (sheet < SHEETS.length && age >= SHEETS[sheet]) sheet++
    if (still) sheet = 6
    const { x, y } = this
    const r = this.r * SIZE[sheet]
    const n = Math.min(sheet, 5) % 3
    const cy = y - 74
    const man = this.flight(still ? 3 : age)

    if (sheet > 0) {
      const out = sheet < 3 ? 1 : sheet < 5 ? 1.12 : 1.2
      lay(g, RAYS[n], x, cy, this.r * out, INK.violet)
      lay(g, RAYS[n], x, cy, this.r * out, tone(g, prints, INK.paper, 0.36, 8, this.r * out))
    }
    if (this.low && sheet > 0) debris()
    lay(g, BACKS[n], x, cy, r * 1.36, INK.violet, 0.2)
    if (sheet > 4) lay(g, BACKS[n], x, cy, r * 1.36, tone(g, prints, INK.paper, 0.26, 7, r * 1.36), 0.2)
    cut(g, sheet ? STARS[n] : GULP, x, sheet ? cy : cy - 22, r, INK.cream, 3)
    if (sheet > 0) lay(g, LOOSE[n], x, cy, r * (sheet < 3 ? 1 : 1.08), INK.cream)
    if (sheet === 1 || sheet === 2) lay(g, HEARTS[n], x, cy, r * 0.5, INK.red)
    else if (sheet > 2 && sheet < 7) lay(g, HEARTS[n], x, cy, r * [0, 0, 0, 0.36, 0.3, 0.24, 0.2][sheet], INK.amber)

    if (sheet === 0) {
      // One held breath: the bag full to bursting, and a black shape against the light.
      bag(g, prints, x - 26, y + 6, 1.16, false)
      thrown(g, x + 44, y - 146, 1.24, -0.42, INK.paper)
      return
    }
    if (!this.low) debris()
    bag(g, prints, x, y + 5, 1.12, true)
    if (!still) {
      this.dust(g, age)
      this.loot(g, age)
    }
    // Against the light he is black. Clear of it he is himself.
    const inside = Math.hypot(man.x - x, man.y - cy) < r * 0.46
    thrown(g, man.x, man.y, man.k, man.turn, inside ? INK.paper : undefined)
    if (age > 0.34 || still) this.blindfold(g, still ? 0.5 : age - 0.34, still)
  }

  private dust(g: G, age: number) {
    for (let i = 0; i < 12; i++) {
      const side = i % 2 ? 1 : -1
      const late = 0.05 + pick(i, 11) * 0.07
      const u = (age - late) / (0.62 + pick(i, 12) * 0.34)
      if (u < 0 || u >= 1) continue
      const go = 1 - (1 - u) ** 2.6
      const r = 34 + pick(i, 13) * 40
      puff(g, this.x + side * (46 + go * (70 + i * 26)), this.y - r * 0.42 - go * pick(i, 14) * 54, r, u, i * 1.7, i % 3 ? INK.violet : INK.grey, i % 3 ? INK.violetDeep : INK.far3)
    }
  }

  private loot(g: G, age: number) {
    const t = age - 0.03
    if (t < 0 || t > 1.7) return
    // Held back by the air, then down like anything else.
    const go = (1 - Math.exp(-t * 2.6)) / 2.6
    for (const l of LOOT) {
      const a = l.spin * t + l.vx
      const [c, s, k] = [Math.cos(a), Math.sin(a), l.size]
      const [px, py] = [this.x + l.vx * go, this.y - 90 + l.vy * go + 330 * t * t]
      const box = (w: number, h: number, ink: string) => {
        g.fillStyle = ink
        g.beginPath()
        for (const [bx, by] of [[-w, -h], [w, -h], [w, h], [-w, h]]) g.lineTo(px + (bx * c - by * s) * k, py + (bx * s + by * c) * k)
        g.fill()
      }
      box(6.6, 10, INK.paper)
      box(1.1, 12.5, INK.cream)
      box(4.6, 7.6, l.ink)
    }
  }

  private blindfold(g: G, age: number, still: boolean) {
    // It let go near the top of the flight, and takes its time.
    const from = this.flight(0.34)
    const sink = Math.min(-from.y + this.y - 18, age * 88 + Math.sin(age * 6.2) * 9)
    const over = Math.min(1, age / 3.6)
    ribbon(g, from.x - 62 - 96 * (1 - Math.exp(-age * 2.4)) - over * 40 + Math.sin(age * 3.1) * 30, from.y - 86 + sink, age, still)
  }
}

