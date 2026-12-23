import { BRAND } from '@/lib/brand'
import { Strip, Trace, type Cut, type P, type Pen } from './cloth'
import type { PoseName } from './moves'

/**
 * John's hair: long, wet and black. A cap of it lies on the skull, swept back
 * from the forehead, and the rest are a few heavy locks held at the scalp, made
 * the same way as his cloth. Black on a black sky is nothing, so it is printed
 * three times, each plate a little off: violet for its shadow, cream for the
 * light, and black over both. What is left of the other two is its edge.
 */

const INK = BRAND.paper
const LIGHT = BRAND.cream
const SHADE = BRAND.violet
/** How far those two plates are off, in units. */
const LIT = [-0.85, -0.8] as const
const DIM = [0.1, 1.15] as const

/** Where the head is, relative to the feet with y down, and how it is turned. */
export interface Head {
  x: number
  y: number
  cos: number
  sin: number
  face: number
}

/** What the hair has to know about him: where his feet are, y up, and how he is moving. */
export interface Wearer {
  x: number
  y: number
  vy: number
  floor: number | null
  still: boolean
  /** Which way the air goes: towards the left, as in the game, or with 1 towards the right. */
  wind?: 1 | -1
}

/** The hair that lies flat, in the head's own measure: from the hairline back along the ear to the nape, and over the top. */
const CAP = [2.6, -5, 0, -3.6, -1.5, 0, -1.8, 4, -3.8, 6.8, -6.6, 5, -7.4, 0, -7.2, -5, -4.4, -8, -0.6, -8.7, 3, -7.4, 4.8, -5]

interface Grown extends Cut {
  /** Where it grows, in the head's own measure. */
  at: P
  /** Which ways it can leave the head, and how far each piece can bend on from the one before. 0 is straight back, above 0 up. */
  from: number
  to: number
  bend: number
  /** Next to the others, how high it lies when nothing moves. */
  lie: number
}

/** The long locks, top to nape, then the short one in front of the ear. */
const MANE: readonly Grown[] = [
  { at: [-3.6, -4.6], from: -1.5, to: 1, bend: 0.5, lie: 0.12, links: 4, long: 4.9, air: 9, fall: 2700, stiff: 12, wide: [2.8, 3.4, 3, 2, 0.5], end: 'point', ripple: 1.3 },
  { at: [-4.6, -0.4], from: -1.8, to: 0.85, bend: 0.5, lie: 0, links: 4, long: 4.5, air: 8.6, fall: 2800, stiff: 11, wide: [3, 3.4, 3, 1.9, 0.4], end: 'point', ripple: 1.4 },
  { at: [-3.8, 3], from: -2, to: 0.5, bend: 0.5, lie: -0.14, links: 3, long: 4.8, air: 8, fall: 3000, stiff: 11, wide: [2.6, 3, 2.2, 0.5], end: 'point', ripple: 1.3 },
  { at: [-2.2, 2], from: -2, to: 0, bend: 0.45, lie: -0.4, links: 3, long: 3.8, air: 6, fall: 3000, stiff: 11, wide: [1.2, 1.6, 1.3, 0.3], end: 'point', ripple: 0.5 },
]
/** The loose ones that have come over the blindfold, and stick to him. */
const LOOSE: readonly Grown[] = [
  { at: [2.7, -5.4], from: -1.95, to: -0.7, bend: 0.4, lie: -0.6, links: 3, long: 3.2, air: 4, fall: 2600, stiff: 12, wide: [0.8, 0.75, 0.6, 0.15], end: 'point', ripple: 0.3 },
  { at: [0.8, -4.8], from: -1.7, to: -0.6, bend: 0.4, lie: -0.4, links: 3, long: 3, air: 4, fall: 2900, stiff: 12, wide: [0.7, 0.7, 0.55, 0.15], end: 'point', ripple: 0.3 },
]

const TAU = Math.PI * 2
/** The skull, as far as hair is concerned: its middle, and how thick it is with hair on. */
const SKULL = { x: -0.6, y: -0.6, r: 6.2 }
/** Nothing is thrown harder than this, whatever has happened. */
const FAST = 1500
/** On these it is the turn that throws the hair about. */
const SWUNG = new Set<PoseName>(['roll', 'breakout', 'open', 'flung'])

/** How it lies when nothing may move, and where it starts from: 0 streams straight back, below 0 hangs, above 0 it is up in the air. */
const LIES: Partial<Record<PoseName, number>> = {
  stand: -1.45, sit: -1.4, doze: -1.5, lean: -1.4, peek: -1.2, duck: -0.6, run: -0.5, push: -1.1, up: -0.9, top: -0.35, down: 0.45, brace: 0.6, land: -0.8, hard: -0.7, dive: 0.5, slide: -0.3,
  wall: -1.35, slip: -1.2, climb: -1.4, kick: -0.6, hang: -1.1, reach: -1.2, rocket: -1.2, fly: -0.3, drop: 0.6, yank: -1.1, shove: -1, tread: -0.9, flung: 0.2,
}

/** On these nothing is happening to him: the air is still, and he breathes. */
export const CALM = new Set<PoseName>(['stand', 'sit', 'doze', 'lean', 'peek'])

/** Which way the drops go when he lands with it, next to how he is going himself. */
const FLICKS: readonly P[] = [[-110, -240], [-200, -150], [-290, -200], [-150, -310], [-270, -70], [-350, -130]]
const DROP_S = 0.36

/** A lock: a strip of cloth that knows there is a head in the way. */
class Lock extends Strip {
  /** Which way each piece of it goes, by the head. */
  private readonly ways: number[] = []
  readonly ax: number
  readonly ay: number

  constructor(
    private readonly grown: Grown,
    seed: number,
    private readonly loose: boolean,
    /** The one above it: they are wet, and stay together. */
    private readonly beside: Lock | null,
  ) {
    super(grown, seed)
    ;[this.ax, this.ay] = grown.at
  }

  /** Keeps it out of the skull and off the face, and from folding up. (x, y) is the middle of the head in the world, moving this fast. */
  keep(x: number, y: number, u: number, v: number, { cos, sin, face }: Head, h: number, thrown: boolean) {
    const { xs, ys, us, vs, grown, ways, loose } = this
    const { long, bend } = grown
    const near = this.beside?.ways
    let { from, to } = grown
    // Where the piece before this one ends, by the head.
    let px = (xs[0] - x) * face
    let py = ys[0] - y
    let bx = px * cos + py * sin
    let by = py * cos - px * sin
    for (let i = 1; i < xs.length; i++) {
      px = (xs[i] - x) * face
      py = ys[i] - y
      const ox = px * cos + py * sin
      const oy = py * cos - px * sin
      let lx = ox
      let ly = oy
      if (!loose) {
        const dx = lx - SKULL.x
        const dy = ly - SKULL.y
        const far = dx * dx + dy * dy
        if (far < SKULL.r * SKULL.r) {
          const out = SKULL.r / (Math.sqrt(far) || 1)
          lx = SKULL.x + dx * out
          ly = SKULL.y + dy * out
        }
      }
      if (near && i < near.length) {
        from = Math.min(to, Math.max(from, near[i] - 0.5))
        to = Math.max(from, Math.min(to, near[i] + 0.25))
      }
      // Which way this piece goes, seen from the one before it, and which way it may.
      const mid = (from + to) / 2
      let off = Math.atan2(by - ly, bx - lx) - mid
      if (off > Math.PI) off -= TAU
      else if (off < -Math.PI) off += TAU
      const a = mid + Math.min(to - mid, Math.max(from - mid, off))
      ways[i] = a
      from = a - bend
      to = a + bend
      if (lx !== ox || a !== mid + off) {
        lx = bx - Math.cos(a) * long
        ly = by - Math.sin(a) * long
        const mx = ((lx - ox) * cos - (ly - oy) * sin) * face
        const my = (lx - ox) * sin + (ly - oy) * cos
        xs[i] += mx
        ys[i] += my
        const far = Math.sqrt(mx * mx + my * my)
        if (far > 1e-6) {
          // What was on its way through his head stops there. Only a turn of his whole body throws it.
          const into = Math.max(0, -((us[i] - u) * mx + (vs[i] - v) * my) / far)
          const k = Math.min(FAST, thrown ? far / h : into) / far
          us[i] += mx * k
          vs[i] += my * k
        }
      }
      bx = lx
      by = ly
    }
  }

  /** Puts it down in a set shape: it leaves the head, whose root is at (x, y), this way, and then hangs. */
  put(x: number, y: number, way: number, face: number) {
    const { xs, ys, us, vs, grown } = this
    this.laid = true
    for (let i = 0; i < xs.length; i++) {
      const a = Math.max(-Math.PI / 2, way + grown.lie - (i - 1) * 0.13)
      xs[i] = i ? xs[i - 1] - Math.cos(a) * grown.long * face : x
      ys[i] = i ? ys[i - 1] - Math.sin(a) * grown.long : y
      us[i] = vs[i] = 0
    }
  }

  /** Something has jerked it: the ends most. */
  whip(u: number, v: number) {
    const n = this.xs.length - 1
    for (let i = 1; i <= n; i++) {
      this.us[i] += (u * i) / n
      this.vs[i] += (v * i) / n
    }
  }

  /** All of it moved at once, without noticing. */
  carry(x: number, y: number) {
    for (let i = 0; i < this.xs.length; i++) {
      this.xs[i] += x
      this.ys[i] += y
    }
  }

  /** He has turned round: so has the hair. */
  flip(x: number) {
    for (let i = 0; i < this.xs.length; i++) {
      this.xs[i] = 2 * x - this.xs[i]
      this.us[i] = -this.us[i]
    }
  }

  /** A thin cut along it, where it is wet. */
  shine(to: Pen, ox: number, oy: number) {
    const { xs, ys } = this
    const [ax, ay, bx, by] = [(xs[0] + xs[1]) / 2 - ox, (ys[0] + ys[1]) / 2 - oy, xs[3] - ox, ys[3] - oy]
    const [mx, my] = [2 * (xs[2] - ox) - (ax + bx) / 2, 2 * (ys[2] - oy) - (ay + by) / 2]
    const far = Math.hypot(bx - ax, by - ay) || 1
    const [nx, ny] = [(-(by - ay) / far) * 1.35, ((bx - ax) / far) * 1.35]
    to.moveTo(ax, ay)
    to.quadraticCurveTo(mx - nx, my - ny, bx, by)
    to.quadraticCurveTo(mx + nx, my + ny, ax, ay)
    to.closePath()
  }

  /** Where it ends. */
  tip(): P {
    const n = this.xs.length - 1
    return [this.xs[n], this.ys[n]]
  }
}

export class Hair {
  private readonly mane = MANE.reduce<Lock[]>((all, m, i) => [...all, new Lock(m, i * 0.7, false, i === 1 || i === 2 ? all[i - 1] : null)], [])
  private readonly loose = LOOSE.map((m, i) => new Lock(m, 2 + i * 1.7, true, null))
  private readonly locks = [...this.mane, ...this.loose]
  private readonly head: Head = { x: 0, y: 0, cos: 1, sin: 0, face: 1 }
  /** The head on its way there, a small step at a time. */
  private readonly now: Head = { x: 0, y: 0, cos: 1, sin: 0, face: 1 }
  /** Where the feet are, y down. */
  private ox = 0
  private oy = 0
  /** How fast he is going. */
  private u = 0
  private t = 0
  private laid = false
  /** Which way it lies when it may not move. */
  private way = 0
  /** This drawing of it: the long locks, and what lies flat or falls in front of the ear. */
  private readonly long = new Trace()
  private readonly flat = new Trace()
  private readonly drops = FLICKS.map(() => ({ x: 0, y: 0, u: 0, v: 0, t: DROP_S }))
  /** How many drops are about to come off, and when. */
  private shed = 0
  private shedAt = 0

  /** Forgets where it was: a new run, somewhere else. */
  drop(): void {
    this.laid = false
    this.shed = 0
    for (const d of this.drops) d.t = DROP_S
  }

  /** Something has jerked him, this fast along the way he looks, and down. */
  whip(u: number, v: number): void {
    for (const lock of this.mane) lock.whip(u * this.head.face, v)
  }

  /** Down again, at this speed: it comes down after him, and when it does the water comes off. */
  slap(v: number): void {
    this.whip(0, v * 0.45)
    if (v < 640) return
    this.shed = v < 900 ? 3 : FLICKS.length
    this.shedAt = this.t + 0.05
  }

  /** The head has gone somewhere, and the hair goes after it. */
  follow(name: PoseName, to: Head, dt: number, m: Wearer): void {
    const { head, locks, now } = this
    const { x: hx, y: hy, cos: fc, sin: fs } = head
    let fx = this.ox + hx
    let fy = this.oy + hy
    const x = m.x + to.x
    const y = to.y - m.y
    const step = -m.y - this.oy
    const turned = head.face !== to.face
    Object.assign(head, to)
    const went = m.x - this.ox
    this.ox = m.x
    this.oy = -m.y
    // Written so that a number that has gone wrong counts as a jump too.
    const jumped = !this.laid || !(dt < 0.12 && Math.hypot(x - fx, y - fy) < 170)
    if (jumped) this.u = 0
    if (jumped || m.still) this.lie(name, jumped ? 1 : 1 - Math.exp(-dt * 16))
    else if (turned) for (const lock of locks) lock.flip(fx)
    if (!jumped && !m.still) {
      this.t += dt
      if (dt > 0) this.u += (Math.max(-FAST, Math.min(FAST, went / dt)) - this.u) * (1 - Math.exp(-dt * 20))
      // A pose snaps his head about, and stairs do the same: heavy hair makes little of that. What it goes by is how he travels.
      const thrown = SWUNG.has(name)
      const go = thrown ? 0.2 : 0.7
      let cx = (to.x - hx) * go
      let cy = (to.y - hy) * go + (m.floor === null ? 0 : step * 0.72)
      // The game all but stops for an instant when something is hit, and he still gets a whole step further: that is not speed either.
      const far = Math.hypot(x - fx - cx, y - fy - cy)
      const over = far > FAST * dt ? 1 - (FAST * dt) / far : 0
      cx += (x - fx - cx) * over
      cy += (y - fy - cy) * over
      for (const lock of locks) lock.carry(cx, cy)
      fx += cx
      fy += cy
      const n = Math.min(10, Math.ceil(dt / 0.006))
      const h = dt / n
      const u = (x - fx) / dt
      const v = (y - fy) / dt
      const wind = (CALM.has(name) ? 40 : 170) * (m.wind ?? -1)
      // On the way up it drags behind him, and on the way down there is a gale under it.
      const up = m.vy > 0 ? m.vy * 0.2 : m.vy * 0.5
      const floor = m.floor === null ? Infinity : -m.floor - 3
      now.face = head.face
      for (let s = 1; s <= n; s++) {
        const k = s / n
        now.x = fx + (x - fx) * k
        now.y = fy + (y - fy) * k
        now.cos = fc + (head.cos - fc) * k
        now.sin = fs + (head.sin - fs) * k
        for (const lock of locks) {
          const { ax, ay } = lock
          lock.follow(now.x + (ax * now.cos - ay * now.sin) * now.face, now.y + ax * now.sin + ay * now.cos, h, wind, floor, up)
          lock.keep(now.x, now.y, u, v, now, h, thrown)
        }
      }
      this.rain(dt)
    }
    this.laid = true
    this.press()
  }

  /** Lays it down in the shape that goes with a pose. */
  private lie(name: PoseName, ease: number) {
    const { x, y, cos, sin, face } = this.head
    this.way += ((LIES[name] ?? -0.7) - this.way) * ease
    for (const lock of this.locks) {
      const { ax, ay } = lock
      lock.put(this.ox + x + (ax * cos - ay * sin) * face, this.oy + y + ax * sin + ay * cos, this.way, face)
      lock.keep(this.ox + x, this.oy + y, 0, 0, this.head, 1, false)
    }
  }

  /** The drops that are on their way down, and the ones that come off now. */
  private rain(dt: number) {
    const { drops, mane } = this
    if (this.shed && this.t > this.shedAt) {
      for (let i = 0; i < this.shed; i++) {
        const d = drops[i]
        ;[d.x, d.y] = mane[i % 3].tip()
        d.u = this.u * 0.72 + FLICKS[i][0]
        d.v = FLICKS[i][1]
        d.t = 0
      }
      this.shed = 0
    }
    for (const d of drops) {
      if (d.t >= DROP_S) continue
      d.t += dt
      d.v += 1700 * dt
      d.x += d.u * dt
      d.y += d.v * dt
    }
  }

  // -------------------------------------------------------------------- drawing

  /** Cuts out this drawing of it. */
  private press() {
    const { long, flat, mane, ox, oy, t } = this
    long.wipe()
    for (let i = 0; i < 3; i++) mane[i].trace(long, ox, oy, t)
    flat.wipe()
    const { x, y, cos, sin, face } = this.head
    // Rounded off at every corner. Facing the other way it is traced backwards, and still comes out the same way round.
    const n = CAP.length / 2
    let lx = 0
    let ly = 0
    for (let k = -1; k <= n; k++) {
      const i = ((face > 0 ? k : n - 1 - k) + n) % n
      const px = x + (CAP[i * 2] * cos - CAP[i * 2 + 1] * sin) * face
      const py = y + CAP[i * 2] * sin + CAP[i * 2 + 1] * cos
      if (k === 0) flat.moveTo((lx + px) / 2, (ly + py) / 2)
      else if (k > 0) flat.quadraticCurveTo(lx, ly, (lx + px) / 2, (ly + py) / 2)
      lx = px
      ly = py
    }
    flat.closePath()
    mane[3].trace(flat, ox, oy, t)
  }

  /** All of it as one shape. */
  trace(to: Pen): void {
    this.long.play(to)
    this.flat.play(to)
  }

  /** The hair, cut out as this one shape, with what is tied round it on top. */
  draw(g: CanvasRenderingContext2D, all: Trace, tails: Trace, tie: () => void): void {
    const { ox, oy } = this
    g.fillStyle = SHADE
    g.translate(DIM[0], DIM[1])
    g.beginPath()
    this.long.play(g)
    g.stroke()
    g.fill()
    g.fillStyle = LIGHT
    g.translate(LIT[0] - DIM[0], LIT[1] - DIM[1])
    g.beginPath()
    all.play(g)
    g.stroke()
    g.fill()
    g.translate(-LIT[0], -LIT[1])
    g.save()
    g.fillStyle = INK
    g.beginPath()
    all.play(g)
    g.fill()
    // Wherever the tails of the blindfold cross the hair, they lie on top of it. So does the light: it is wet.
    g.clip()
    g.fillStyle = SHADE
    g.beginPath()
    this.mane[0].shine(g, ox, oy)
    this.mane[1].shine(g, ox, oy)
    g.fill()
    g.fillStyle = BRAND.red
    g.beginPath()
    tails.play(g)
    g.stroke()
    g.fill()
    g.restore()
    tie()
    g.fillStyle = INK
    g.beginPath()
    for (const lock of this.loose) lock.trace(g, ox, oy, this.t)
    g.fill()
    this.wet(g)
  }

  /** Drops: long ones while they are quick. */
  private wet(g: CanvasRenderingContext2D) {
    if (this.drops[0].t >= DROP_S) return
    g.fillStyle = LIGHT
    g.beginPath()
    for (const d of this.drops) {
      if (d.t >= DROP_S) continue
      const [x, y] = [d.x - this.ox, d.y - this.oy]
      const [u, v] = [d.u - this.u, d.v]
      const far = Math.hypot(u, v) || 1
      const r = 1.25 * Math.min(1, (DROP_S - d.t) / 0.12)
      const [tx, ty] = [u / far, v / far]
      const long = r * (1.6 + far / 260)
      g.moveTo(x + tx * r, y + ty * r)
      g.lineTo(x - ty * r, y + tx * r)
      g.lineTo(x - tx * long, y - ty * long)
      g.lineTo(x + ty * r, y - tx * r)
      g.closePath()
    }
    g.stroke()
    g.fill()
  }
}
