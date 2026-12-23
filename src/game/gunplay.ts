import { swoosh } from './arsenal'
import { type Gun, HELD, fist, gun, keep, stampGun } from './guns'
import { INK, type Prints, burst } from './prints'
import * as T from './tune'
import type { Run, Shot } from './types'

/**
 * What a gun does in John's hand: how it is carried, how it kicks, what flies out of it and
 * where the empties land. All of it for show: it watches the run and never touches it.
 */

type G = CanvasRenderingContext2D
type P = [x: number, y: number]

/** Something small that has left a gun, or a gun that has left the hand. World units, y down. */
interface Loose {
  what: 'coin' | 'shell' | 'stub' | Gun
  x: number
  y: number
  vx: number
  vy: number
  turn: number
  spin: number
  age: number
  life: number
  hops: number
}

/** Where everything is, this frame. */
export interface Hold {
  /** The feet, y down. */
  x: number
  y: number
  /** From the figure: the hand from the feet, and which way the forearm points. */
  hand: [x: number, y: number, along: number]
  /** The body is turning over: the gun goes round with it. */
  spin: boolean
  /** Device pixels to a unit. */
  px: number
  /** How high the road is, y down. */
  road: (x: number) => number
  /** John has been blown up. */
  gone: boolean
}

/** A gun going off, drawing by drawing: when, how far it is thrown up, pushed back, how far the slide is back and the action open. */
type Beat = readonly [at: number, up: number, push: number, back: number, open: number]
const KICK: Partial<Record<Gun, readonly Beat[]>> = {
  pistol: [[0, -0.02, -4, 1, 0], [0.03, -0.34, -8, 1, 0], [0.07, -0.2, -4, 0.5, 0], [0.11, 0.06, 2, 0, 0], [0.16, 0, 0, 0, 0]],
  // Up with the bang, then broken over the forearm, and shut again before the next.
  shotgun: [[0, -0.04, -26, 1, 0], [0.02, -0.12, -40, 1, 0], [0.05, -0.72, -40, 1, 0], [0.09, -0.6, -26, 1, 0], [0.15, -0.24, -4, 0, 0], [0.18, -0.46, 0, 0, 1], [0.3, -0.4, 0, 0, 1], [0.34, 0.14, 6, 0, 0], [0.38, -0.04, 0, 0, 0], [0.42, 0, 0, 0, 0]],
  launcher: [[0, -0.06, -34, 0, 0], [0.04, -0.2, -42, 0, 0], [0.1, -0.08, -12, 0, 0], [0.14, 0.04, 4, 0, 0], [0.18, 0, 0, 0, 0]],
}
/** The moment the empties come out. */
const EMPTIES: Partial<Record<Gun, number>> = { pistol: 0.025, shotgun: 0.18, launcher: 0.03 }
/** The last round is fired with a gun the rules have already taken away: it stays in hand this long. */
const LAST: Partial<Record<Gun, number>> = { pistol: 0.17, shotgun: 0.32, launcher: 0.2, laser: 0.24, hammer: 0.24 }

const FLIP_S = 0.32
const DRAW_S = 0.2
const RACK_S = 0.1
/** After a throw the hand goes back into the bag for the next stick. */
const REACH_S = 0.3
/** Smoke hangs about the muzzle for this long, and each bit of it for that long. */
const WISP_S = 0.62
const WISP_BIT_S = 0.26

const noise = (n: number) => {
  const v = Math.sin(n * 91.7 + 4.1) * 43758.5453
  return v - Math.floor(v)
}

export class Gunplay {
  private t = 0
  /** What is in the hand to look at. */
  private kind: Gun | null = null
  /** When it got there, and whether it flew there. */
  private since = -9
  private caught = false
  private ammo = 0
  /** What went off last. */
  shot: Gun | null = null
  private shotAt = -9
  private shots = 0
  private dry = -9
  /** Still owed: the empties of the last shot. */
  private owed = false
  private angle = 0
  private line = 0
  /** From where the rules let go of a shot to where the barrel ends: it is drawn coming out of the barrel. */
  bore: P = [0, 0]
  /** Where the hand is and which way the gun points, y down. */
  private at: P = [0, 0]
  private loose: Loose[] = []
  private wisp: { x: number; y: number; at: number }[] = []

  constructor(private readonly still: boolean) {}

  clear() {
    this.kind = this.shot = null
    this.since = this.shotAt = this.dry = -9
    this.loose = []
    this.wisp = []
    this.owed = false
    this.angle = this.line = this.ammo = 0
  }

  // ---------------------------------------------------------------- what happens

  /** It went off. */
  fire(kind: Gun, t: number) {
    // Whatever it was doing on the way to the hand, it is there now.
    if (this.kind !== kind) this.take(kind, -9)
    this.since = -9
    this.shot = kind
    this.shotAt = t
    this.shots++
    this.line = 0
    this.owed = kind in EMPTIES
  }

  /** Nothing left to fire, throw or swing. */
  click(t: number) {
    this.dry = t
  }

  private take(kind: Gun | null, at: number) {
    this.kind = kind
    this.since = at
  }

  /** Looks at the run, and moves everything on to `t`. */
  see(run: Run, t: number, hold: Hold) {
    const dt = Math.min(0.05, Math.max(0, t - this.t))
    this.t = t
    this.at = [hold.x + hold.hand[0], hold.y + hold.hand[1]]
    if (hold.gone) {
      if (this.kind) this.drop(this.kind, 430, -960, 13)
      this.kind = null
    } else {
      this.hands(run, t)
      this.point(run, hold, dt)
      if (this.owed && t - this.shotAt >= EMPTIES[this.shot!]!) this.eject(run)
      this.breathe(t)
    }
    this.fall(dt, hold)
  }

  /** Which gun is in hand, and when it changes. */
  private hands(run: Run, t: number) {
    const want: Gun | null = run.weapon ?? (run.sticks > 0 ? 'stick' : null)
    const { kind } = this
    if (want !== kind) {
      const busy = kind && kind === this.shot && run.weapon === null && t - this.shotAt < (LAST[kind] ?? 0)
      if (!busy) {
        // An empty gun is not kept: he lets go of it and does not look.
        if (kind && kind !== 'stick' && kind !== 'laser') this.drop(kind, run.pace - 240, -230, -13)
        this.caught = run.weapon !== null && kind !== null
        this.take(want, t)
      }
    } else if (run.weapon && run.ammo > this.ammo) {
      this.caught = true
      this.since = t
    }
    this.ammo = run.weapon ? run.ammo : 0
  }

  /** Level when it matters. The rest of the time it goes along with the arm, but only so far: he never waves it about. */
  private point(run: Run, { hand: [, , along], spin }: Hold, dt: number) {
    const arm = Math.PI / 2 - along
    const hot = this.t - this.shotAt < (this.shot === 'shotgun' ? 0.4 : 0.24)
    const last: Shot | undefined = run.shots[run.shots.length - 1]
    const fresh = hot && last && last.age < 0.05 ? last : null
    if (fresh) this.line = Math.max(-0.5, Math.min(0.5, -Math.atan2(fresh.vy, fresh.vx)))
    const goal = hot ? this.line : spin ? arm : run.mode === 'swing' || run.mode === 'wall' ? -1.15 : Math.max(-0.62, Math.min(0.5, arm * 0.4 + 0.06))
    const turn = Math.atan2(Math.sin(goal - this.angle), Math.cos(goal - this.angle))
    this.angle += turn * (hot || spin ? 1 : 1 - Math.exp(-dt * 24))
    if (fresh && fresh.kind !== 'stick' && this.kind) {
      const [x, y] = this.muzzle()
      this.bore = [x - (fresh.x - fresh.vx * fresh.age), y + (fresh.y - fresh.vy * fresh.age)]
    }
  }

  private drop(what: Gun, vx: number, vy: number, spin: number) {
    this.add({ what, x: this.at[0], y: this.at[1], vx, vy, turn: this.angle, spin, age: 0, life: 1.25, hops: 0 })
  }

  private add(one: Loose) {
    if (this.loose.length >= 14) this.loose.shift()
    this.loose.push(one)
  }

  private eject(run: Run) {
    this.owed = false
    if (this.still) return
    const [x, y] = this.at
    const { shot } = this
    const n = shot === 'shotgun' ? 2 : 1
    for (let i = 0; i < n; i++) {
      const r = noise(this.shots * 3 + i)
      if (shot === 'shotgun') this.add({ what: 'shell', x: x + 8, y: y - 12, vx: run.pace - 210 - r * 90 - i * 70, vy: -330 - r * 90 + i * 60, turn: -1.2, spin: -14 - r * 9, age: 0, life: 1.2, hops: 0 })
      else if (shot === 'launcher') this.add({ what: 'stub', x: x - 14, y: y - 8, vx: run.pace - 260 - r * 80, vy: -190 - r * 80, turn: 0, spin: -11, age: 0, life: 0.95, hops: 0 })
      else this.add({ what: 'coin', x: x + 3, y: y - 12, vx: run.pace - 150 - r * 130, vy: -340 - r * 130, turn: r * 6, spin: 24 + r * 9, age: 0, life: 1.05, hops: 0 })
    }
  }

  /** Smoke out of the muzzle: a thread of it, left hanging where the gun has been. */
  private breathe(t: number) {
    if (this.wisp.length && t - this.wisp[0].at > WISP_BIT_S) this.wisp.shift()
    const age = t - this.shotAt
    if (this.still || this.kind !== this.shot || !this.kind || !HELD[this.kind].tip || age < 0.11 || age > WISP_S) return
    if (this.wisp.length && t - this.wisp[this.wisp.length - 1].at < 0.016) return
    const [x, y] = this.muzzle()
    this.wisp.push({ x, y, at: t })
  }

  /** The end of the barrel, y down. */
  private muzzle(): P {
    const { tip, k } = HELD[this.kind!]
    const [c, s] = [Math.cos(this.angle) * k, Math.sin(this.angle) * k]
    const [x, y] = tip ?? [0, 0]
    return [this.at[0] + x * c - y * s, this.at[1] + x * s + y * c]
  }

  private fall(dt: number, { road }: Hold) {
    for (const l of this.loose) {
      l.age += dt
      l.vy += 1700 * dt
      l.x += l.vx * dt
      l.y += l.vy * dt
      l.turn += l.spin * dt
      if (l.vy <= 0) continue
      const heavy = l.what !== 'coin' && l.what !== 'shell' && l.what !== 'stub'
      const low = road(l.x) - (!heavy ? 2 : l.hops > 0 ? 5 : 11)
      if (l.y < low || l.y > low + 40) continue
      // Off the road and up again, a little less each time.
      l.y = low
      l.hops++
      l.vy = l.hops > 2 ? 0 : -l.vy * 0.46
      l.vx *= 0.72
      l.spin *= l.hops > 2 ? 0 : -0.7
      // A gun ends up lying on its side, not standing on its nose.
      if (heavy && l.hops > 1) {
        l.turn = Math.round(l.turn / Math.PI) * Math.PI
        l.spin = 0
      }
    }
    if (this.loose.length && this.loose[0].age > this.loose[0].life) this.loose.shift()
  }

  // ------------------------------------------------------------------- drawing

  /** Behind John: smoke, empties, and guns he has finished with. */
  behind(g: G, prints: Prints, px: number) {
    this.smoke(g)
    if (this.shot === 'launcher' && this.t - this.shotAt < 0.08) {
      // Out of the back as hard as out of the front.
      const { k } = HELD.launcher
      g.save()
      g.translate(...this.at)
      g.rotate(this.angle)
      g.translate(-74 * k, 43 * k)
      g.rotate(Math.PI)
      flash(g, 'launcher', this.t - this.shotAt, this.shots + 40, this.still)
      g.restore()
    }
    for (const l of this.loose) {
      const k = l.age > l.life ? 0 : 1 - Math.max(0, l.age / l.life - 0.8) / 0.2
      if (k <= 0) continue
      g.save()
      g.translate(l.x, l.y)
      if (l.what === 'coin') coin(g, l.turn, k)
      else if (l.what === 'shell' || l.what === 'stub') {
        g.rotate(l.turn)
        g.scale(k, k)
        empty(g, l.what)
      } else {
        const h = HELD[l.what]
        g.rotate(l.turn)
        stampGun(g, prints, l.what, h.k * k, h.k * px, 0, 0, 1.6)
      }
      g.restore()
    }
  }

  private smoke(g: G) {
    const { wisp, t } = this
    if (wisp.length < 4) return
    // The thread waves about more the older it is, twelve drawings a second.
    const beat = Math.floor(t * 12) * 1.9
    g.fillStyle = INK.grey
    g.beginPath()
    const edge = (i: number, side: 1 | -1) => {
      const b = wisp[i]
      const u = Math.min(1, (t - b.at) / WISP_BIT_S)
      const wide = 1.9 * Math.sin(Math.min(1, u + 0.1) * Math.PI) ** 0.8
      g.lineTo(b.x, b.y - u * u * 13 + Math.sin(u * 13 + beat) * 5.5 * u + wide * side)
    }
    for (let i = 0; i < wisp.length; i++) edge(i, 1)
    for (let i = wisp.length - 1; i >= 0; i--) edge(i, -1)
    g.closePath()
    g.fill()
  }

  /** In the hand, over John. The origin is his feet. */
  held(g: G, prints: Prints, run: Run, hold: Hold) {
    const { kind, t } = this
    const [hx, hy, along] = hold.hand
    const dry = t - this.dry
    if (dry < 0.16 && !(dry > 0.06 && dry < 0.1)) ticks(g, hx + 5, hy, 5, 10, this.still ? 0 : dry > 0.1 ? 0.4 : 0)
    if (!kind || kind === 'laser') return
    const age = t - this.shotAt
    let since = t - this.since
    if (kind === 'stick' && this.shot === 'stick') {
      // It has only just left: the next one is still in the bag.
      if (age < REACH_S) return
      since = Math.min(since, age - REACH_S)
    }
    const { tip } = HELD[kind]
    // Halfway through a swing the hammer is longer than it is: that is what the eye sees.
    const swing = run.swinging > 0 ? 1 - run.swinging / T.HAMMER_S : 1
    const k = HELD[kind].k * (kind === 'hammer' && !this.still ? 1 + 0.42 * Math.sin(Math.PI * swing) : 1)
    const mine = this.shot === kind
    const [up, push, back, open] = mine ? this.kick(kind, age) : [0, 0, 0, 0]
    const turn = kind === 'hammer' ? Math.PI - along - 0.85 : this.angle + up - (kind === 'stick' ? 0.75 : 0)
    const px = k * hold.px
    // Caught out of the air it goes round once. Out of the bag, or the jacket, it only comes up.
    const long = this.caught ? FLIP_S : DRAW_S
    const u = Math.min(1, since / long)
    const away = this.still ? 0 : 1 - (1 - (1 - u) ** 2.4)
    const rack = kind === 'pistol' && since > long && since < long + RACK_S ? 1 - (since - long) / RACK_S : 0
    const works = { back: Math.max(back, rack), open, left: run.weapon === kind ? run.ammo : 0, px }

    if (kind === 'hammer' && swing < 1 && !this.still) swoosh(g, 6, -40, T.HAMMER_REACH * 0.78, -3.4, turn - Math.PI / 2 + 0.12, swing)
    g.save()
    g.translate(hx, hy)
    if (away > 0) g.translate(this.caught ? away * 20 : -away * 9, this.caught ? -away * 44 : away * 16)
    g.rotate(turn - (this.caught ? away * Math.PI * 2 : -away * 1.5))
    const big = k * (1 + (this.caught ? away * 0.45 : -away * 0.4))
    g.scale(big, big)
    g.translate(push, 0)
    if (works.back > 0 || works.open > 0 || away > 0.12 || k !== HELD[kind].k) {
      gun(g, prints, kind, works)
      if (away < 0.12) fist(g, kind, INK.cream, px)
    } else {
      // Most of the time it is the same gun as on the last frame.
      const [mx, my] = HELD[kind].mid
      g.translate(mx, my)
      stampGun(g, prints, kind, 1, px, works.left, 0, 1.6, true)
      g.translate(-mx, -my)
    }
    g.scale(1 / k, 1 / k)
    if (mine && tip) {
      g.translate(tip[0] * k, tip[1] * k)
      flash(g, kind, age, this.shots, this.still)
    }
    g.restore()
    if (mine && tip && kind === 'shotgun' && age < 0.16) {
      // Out along the line it was fired on, wherever the barrels have jumped to since.
      g.save()
      g.translate(hx, hy)
      g.rotate(this.line)
      g.translate(tip[0] * k - 6, tip[1] * k)
      spread(g, age, this.shots, this.still)
      g.restore()
    }
    // It lands in the hand, and he works the slide.
    if (this.caught && !this.still && since > long && since < long + 0.09) ticks(g, hx + 6, hy - 4, 9, 15, since > long + 0.045 ? 0.2 : 0)
  }

  /** Where the gun is in its kick: from one drawing to the next. */
  private kick(kind: Gun, age: number): [up: number, push: number, back: number, open: number] {
    const beats = KICK[kind]
    if (!beats || age >= beats[beats.length - 1][0]) return [0, 0, 0, 0]
    let i = 1
    while (beats[i][0] <= age) i++
    const [a, b] = [beats[i - 1], beats[i]]
    const u = (age - a[0]) / (b[0] - a[0])
    const at = (n: 1 | 2 | 3 | 4) => a[n] + (b[n] - a[n]) * u
    return [at(1) * (this.still ? 0.4 : 1), at(2), at(3), at(4)]
  }
}

// ------------------------------------------------------------------- what flies out

/** A tiny coin, turning over in the air. */
function coin(g: G, turn: number, k: number) {
  const c = Math.cos(turn)
  const wide = Math.max(0.7, Math.abs(c) * 3.5) * k
  for (const [ink, more] of [[INK.paper, 1.5], [c > 0 ? INK.amber : INK.cream, 0]] as const) {
    g.fillStyle = ink
    g.beginPath()
    g.ellipse(0, 0, wide + more, 3.5 * k + more, 0, 0, 7)
    g.fill()
  }
}

/** What is left of a round of buckshot, or of a candle. */
function empty(g: G, what: 'shell' | 'stub') {
  g.fillStyle = INK.paper
  g.fillRect(-4, -6.4, 8, 12.8)
  g.fillStyle = what === 'shell' ? INK.red : INK.mint
  g.fillRect(-2.6, -5, 5.2, 7)
  g.fillStyle = what === 'shell' ? INK.amber : INK.cream
  g.fillRect(-2.6, 2, 5.2, 3)
}

/** A few short strokes up and ahead: something clicked. */
function ticks(g: G, x: number, y: number, from: number, to: number, turn: number) {
  for (const [ink, wide] of [[INK.paper, 5], [INK.cream, 2.2]] as const) {
    g.strokeStyle = ink
    g.lineWidth = wide
    g.lineCap = 'butt'
    g.beginPath()
    for (let i = 0; i < 4; i++) {
      const a = -1.75 + i * 0.5 + turn
      g.moveTo(x + Math.cos(a) * from, y + Math.sin(a) * from)
      g.lineTo(x + Math.cos(a) * to, y + Math.sin(a) * to)
    }
    g.stroke()
  }
}

/** How big each muzzle star is, and what is in the middle of it. */
const STAR: Partial<Record<Gun, readonly [r: number, core: string]>> = { pistol: [13, INK.amber], shotgun: [27, INK.red], launcher: [17, INK.mint] }
/** Its spikes: which way, and how long. Long ahead, short behind, so it points where the shot went. */
const SPIKES = [[0, 2.1], [0.5, 1.35], [0.95, 1.25], [1.6, 0.8], [2.4, 0.62], [Math.PI, 0.42], [-2.4, 0.62], [-1.6, 0.8], [-0.95, 1.25], [-0.5, 1.35]] as const

/** The muzzle star: two drawings, and gone. The tip of the barrel is at (0, 0). */
function flash(g: G, kind: Gun, age: number, seed: number, still: boolean) {
  const sheet = still ? (age < 0.07 ? 0 : 2) : Math.floor(age / 0.04)
  const made = STAR[kind]
  if (!made || sheet > 1) return
  const [r, core] = [made[0] * (sheet ? 0.72 : 1), made[1]]
  for (const [ink, k, more] of [[INK.paper, 1, 2.4], [INK.cream, 1, 0], [core, 0.52, 0]] as const) {
    g.fillStyle = ink
    g.beginPath()
    for (let i = 0; i < SPIKES.length; i++) {
      const [a, long] = SPIKES[i]
      const next = i + 1 < SPIKES.length ? SPIKES[i + 1][0] : Math.PI * 2
      const far = r * k * long * (0.82 + noise(seed * 7 + sheet * 31 + i) * 0.36) + more * 1.6
      const mid = (a + (next < a ? next + Math.PI * 2 : next)) / 2
      g.lineTo(Math.cos(a) * far, Math.sin(a) * far)
      // The one ahead stands on a broad foot: a needle would be lost.
      const foot = r * k * (i === 0 || i === SPIKES.length - 1 ? 0.95 : 0.46) + more
      g.lineTo(Math.cos(mid) * foot, Math.sin(mid) * foot)
    }
    g.closePath()
    g.fill()
  }
}

/** Everything a shotgun lets go of: a wedge, then shards of it, then only dots. Three drawings, as wide as it reaches. */
function spread(g: G, age: number, seed: number, still: boolean) {
  const sheet = still ? (age < 0.07 ? 1 : 3) : Math.floor(age / 0.04)
  if (sheet > 3) return
  const n = 9
  const way = (i: number) => (i / (n - 1) - 0.5) * 0.62 + (noise(seed * 5 + i) - 0.5) * 0.06
  if (sheet === 0) {
    for (const [ink, more] of [[INK.paper, 3], [INK.cream, 0], [INK.amber, -26]] as const) {
      g.fillStyle = ink
      g.beginPath()
      g.moveTo(8, 0)
      for (let i = 0; i < n; i++) {
        const [a, far] = [way(i), 118 + noise(seed + i * 3) * 66 + more * 2]
        g.lineTo(Math.cos(a) * far, Math.sin(a) * far * (more < 0 ? 0.6 : 1))
        if (i < n - 1) g.lineTo(Math.cos(a + 0.04) * far * 0.56, Math.sin(a + 0.04) * far * 0.56 * (more < 0 ? 0.6 : 1))
      }
      g.closePath()
      g.fill()
    }
    return
  }
  if (sheet < 3) {
    // Flat splinters, further out and thinner on the second drawing.
    for (const [ink, more] of [[INK.paper, 1.8], [INK.cream, 0], [INK.red, 0]] as const) {
      g.fillStyle = ink
      g.beginPath()
      for (let i = 0; i < n; i++) {
        if (more === 0 && (i % 4 === 1) !== (ink === INK.red)) continue
        const a = way(i)
        const from = (sheet === 1 ? 92 : 178) + noise(seed + i * 3) * 60
        const long = (sheet === 1 ? 96 : 76) + noise(seed + i * 7) * 34
        const half = (sheet === 1 ? 4.2 : 2.6) + more
        const [c, s] = [Math.cos(a), Math.sin(a)]
        const put = (d: number, off: number) => [c * d - s * off, s * d + c * off] as const
        g.moveTo(...put(from - more * 3, 0))
        g.lineTo(...put(from + long * 0.7, half))
        g.lineTo(...put(from + long + more * 3, 0))
        g.lineTo(...put(from + long * 0.7, -half))
        g.closePath()
      }
      g.fill()
    }
    if (sheet === 1) return
  }
  g.fillStyle = INK.cream
  g.beginPath()
  for (let i = 0; i < 22; i++) {
    const a = (noise(seed + i * 11) - 0.5) * 0.66
    const d = (sheet === 2 ? 90 : 130) + noise(seed + i * 5) * 190
    const r = (sheet === 2 ? 2.6 : 1.7) * (1 - noise(i * 9 + seed) * 0.4)
    g.moveTo(Math.cos(a) * d + r, Math.sin(a) * d)
    g.arc(Math.cos(a) * d, Math.sin(a) * d, r, 0, 7)
  }
  g.fill()
}

/** While the light is still in them: a glint where each eye would be, redrawn twelve times a second. */
export function glint(g: G, x: number, y: number, t: number, still: boolean) {
  const beat = still ? 0 : Math.floor(t * 12)
  const r = 7.5 + (beat % 3) * 1.6
  burst(g, x, y, r + 2.4, 4, 0.02, INK.paper, 0.34)
  burst(g, x, y, r, 4, 0.02, INK.cream, 0.24)
  g.fillStyle = INK.red
  g.beginPath()
  g.arc(x, y, 1.7, 0, 7)
  g.fill()
}

/** The angle of each round on the button: over the top, leaning back from the thumb. */
export const roundAt = (i: number, all: number) => -0.3 - ((all - 1) / 2 - i) * Math.min(0.36, 2.24 / Math.max(1, all - 1))

/** The button at rest: a ring, the gun across it, and every round that is left. Printed once for each round fired. */
export function face(g: G, prints: Prints, kind: Gun, left: number, all: number, r: number, dpr: number) {
  const half = r + 30
  const size = Math.ceil(half * 2 * dpr)
  const art = keep(prints, `face|${kind}|${left}|${size}`, size, to => {
    const k = r / 43
    to.scale(dpr, dpr)
    to.fillStyle = INK.paper
    to.beginPath()
    to.arc(0, 0, r + 4, 0, 7)
    to.fill()
    to.strokeStyle = left <= 0 ? INK.far3 : kind === 'stick' ? INK.red : INK.violet
    to.lineWidth = 4
    to.beginPath()
    to.arc(0, 0, r - 2, 0, 7)
    to.stroke()
    to.save()
    to.globalAlpha = left <= 0 ? 0.35 : 1
    const { wide, tilt } = HELD[kind]
    const across = (r * (kind === 'stick' ? 1.5 : kind === 'hammer' ? 2.1 : 2.25)) / wide
    stampGun(to, prints, kind, across, across * dpr, left, tilt)
    to.restore()
    for (let i = 0; i < all; i++) {
      to.save()
      to.rotate(roundAt(i, all))
      to.translate(0, -r - 1)
      to.scale(k, k)
      round(to, kind, i >= left)
      to.restore()
    }
  })
  g.drawImage(art, -half, -half, half * 2, half * 2)
}

/** One of what the gun eats, standing up, its foot at (0, 0): 8 wide and 18 tall. */
export function round(g: G, kind: Gun, spent = false) {
  if (!spent) {
    g.fillStyle = INK.paper
    g.fillRect(-6.4, -21.6, 12.8, 23)
  }
  const ink = (one: string) => (spent ? INK.far3 : one)
  const box = (one: string, x: number, y: number, w: number, h: number) => {
    g.fillStyle = ink(one)
    g.fillRect(x, y, w, h)
  }
  if (kind === 'pistol') {
    g.fillStyle = ink(INK.cream)
    g.beginPath()
    g.moveTo(-3.2, -10)
    g.bezierCurveTo(-3.2, -15, -1.4, -18, 0, -18)
    g.bezierCurveTo(1.4, -18, 3.2, -15, 3.2, -10)
    g.fill()
    box(INK.amber, -3.2, -9.4, 6.4, 7.6)
    box(INK.amber, -4, -1.2, 8, 1.8)
  } else if (kind === 'shotgun') {
    box(INK.red, -4, -18, 8, 12)
    if (!spent) box(INK.violet, 1.6, -18, 2.4, 12)
    box(INK.amber, -4, -5.4, 8, 3.8)
    box(INK.amber, -4.8, -1, 9.6, 1.6)
  } else if (kind === 'launcher') {
    box(INK.cream, -0.9, -20, 1.8, 20)
    box(INK.mint, -4, -15, 8, 12)
    if (!spent) box(INK.violet, 1.6, -15, 2.4, 12)
  } else if (kind === 'hammer') {
    box(INK.cream, -1, -18, 2, 18)
    box(INK.mint, -5, -17, 10, 6.4)
  } else if (kind === 'laser') {
    // A look: that is what it runs on.
    g.fillStyle = ink(INK.red)
    g.beginPath()
    g.moveTo(0, -20)
    g.lineTo(4.6, -9)
    g.lineTo(0, 1)
    g.lineTo(-4.6, -9)
    g.fill()
    if (!spent) box(INK.cream, -1, -14, 2, 10)
  } else {
    box(INK.cream, -0.8, -20, 1.6, 5)
    box(INK.red, -3.6, -16, 7.2, 16)
    if (!spent) {
      box(INK.violet, 1.2, -16, 2.4, 16)
      box(INK.paper, -3.6, -12.6, 7.2, 1.4)
      box(INK.paper, -3.6, -4.8, 7.2, 1.4)
    }
  }
}
