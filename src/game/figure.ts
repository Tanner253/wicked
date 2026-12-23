import { BRAND } from '@/lib/brand'
import { Strip, Trace, type P, type Pen } from './cloth'
import { CALM, Hair } from './hair'
import { ACTS, DOWN, MOVES, POSES, SNAP, stride, type Act, type Pose, type PoseName } from './moves'

export type { Act, Pose, PoseName }

/**
 * John, moving. The same flat cut-out as on the poster, with joints: a pose is
 * a list of angles, and the figure eases from one to the next. A red blindfold,
 * a cut suit, a thin red tie, and no face, ever. Drawn with the feet at (0, 0)
 * and up as negative y.
 */

const NEAR = BRAND.cream
/** The far arm and leg, printed a shade darker so the limbs read apart. */
const FAR = '#a59d8d'
const PAPER = BRAND.paper
const EDGE = 1.7

const TAU = Math.PI * 2
const THIGH = 14.4
const SHIN = 13.6
const UPPER = 9.8
const FORE = 9.2

/** Everything that eases. The turn is set outright, and the bag swings by itself. */
const KEYS = (Object.keys(POSES.stand) as (keyof Pose)[]).filter(k => k !== 'spin' && k !== 'sack')
/** On these the lowest shoe is what holds him up, so the hips go wherever the legs put them. */
const PLANTED = new Set<PoseName>(['run', 'stand', 'land', 'hard', 'trip', 'shove', 'mantle', 'lean', 'peek', 'duck'])

/** On these the near arm does as it likes, whatever is in it. */
const FREE = new Set<PoseName>(['roll', 'breakout', 'open', 'fling', 'kick', 'blast', 'dive'])

/** These leave whatever they push off from so fast that the leg smears. */
const SPRUNG = new Set<PoseName>(['kick', 'breakout', 'tread'])

/** What the body is doing, for the parts of it that move by themselves. */
export interface Motion {
  /** Where the feet are, y up. */
  x: number
  y: number
  vy: number
  /** How far the feet ran, in units. */
  pace: number
  turn: number
  /** How high the ground underfoot is, or null in the air. */
  floor: number | null
  /** 0 to 1: how close the spark has come. */
  fear: number
  still: boolean
  /** 0 to 1: how well it is going. He leans into it. */
  heat?: number
  /** There is a gun in the near hand. */
  armed?: boolean
  /** Which way the air goes: towards the left, as in the game, or with 1 towards the right. */
  wind?: 1 | -1
  /** What he looks at, in radians above straight ahead. */
  look?: number
}

/** The bag: how far it hangs from the hand, how heavy it is, how much the air holds it back and how stiff the wrist is. */
const SACK = { long: 13, fat: 9, g: 2700, air: 2.6, wrist: 15 } as const

/** A flat shape's place on the body: its corner, and which way its sides run. */
interface Pin {
  x: number
  y: number
  cos: number
  sin: number
  face: number
}

// ------------------------------------------------------------------ the shapes

/** Points along a curve, so that every shape is a list of corners. */
const bend = (x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, n = 6): number[] =>
  Array.from({ length: n }, (_, i) => (i + 1) / n).flatMap(u => {
    const v = 1 - u
    return [v * v * v * x0 + 3 * v * v * u * x1 + 3 * v * u * u * x2 + u * u * u * x3, v * v * v * y0 + 3 * v * v * u * y1 + 3 * v * u * u * y2 + u * u * u * y3]
  })

/** Every flat shape runs the same way round, so that two on top of each other add up instead of making a hole. */
const clockwise = (at: number[]): number[] => (area(at) >= 0 ? at : at.reduceRight<number[]>((all, _, i) => (i % 2 ? all : [...all, at[i], at[i + 1]]), []))

const HEAD = clockwise([-2.2, 6.6, -2.7, 3.3, ...bend(-2.7, 3.3, -5.9, 1.6, -5.9, -4.6, -1.8, -5.9, 7), ...bend(-1.8, -5.9, 1.6, -6.9, 4.6, -5, 4.5, -1.8, 6), 4.5, -0.4, 5.2, 1.2, 4.3, 1.7, 4.4, 3.1, 3.7, 4.5, 1.9, 4.8, 1.9, 6.8])
const BAND = clockwise([4.7, -3.1, 5.1, 0, -5, 0.9, -5.5, -1.9])
const KNOT = clockwise([-4.4, -2, -7.2, -2.7, -6.6, -0.6, -7.4, 1.4, -4.5, 0.7])
const SHOE = clockwise([-3, -2, 2.1, -1.6, 4.2, 0.2, 8.2, 1.6, 8, 2.5, -3.2, 2.5])
const FIST = clockwise([-1.9, -1, 1.9, -1, 2.5, 1.6, 1.5, 3.5, -1.3, 3.5, -2.1, 1.5])
const BAG = clockwise([-2.2, 2.6, ...bend(-2.2, 2.6, -9.5, 5, -14.5, 21, -6.5, 22.4, 8), 0, 23, 6.5, 22.4, ...bend(6.5, 22.4, 14.5, 21, 9.5, 5, 2.2, 2.6, 8), 4.6, -2.4, 1.2, -1.2, -1, -3, -4.4, -2.2])
const BAG_SHADE = [2.2, 2.6, ...bend(2.2, 2.6, 9.5, 5, 14.5, 21, 6.5, 22.4, 8), -1, 23, ...bend(-1, 23, 9, 21, 8, 9, 1.2, 3.4, 7)]
const BAG_LIGHT = bend(-5.6, 18.2, -7.8, 15, -6.2, 11, -4.2, 9.4, 4).concat(bend(-4.2, 9.4, -5, 12, -5.4, 15, -5.6, 18.2, 4))
/** What is left of it once it has gone off. */
const RAGS = clockwise([-2.4, 2, -5.6, 6.4, -2.6, 5.4, -2, 10, 0.4, 5.6, 3.4, 8.6, 3, 4.6, 6, 5, 2.4, 2, 4.6, -2.4, 1.2, -1.2, -1, -3, -4.4, -2.2])

type Bones = ReturnType<Figure['boned']>

/** What never changes shape is cut out once, and only put down somewhere else. */
const STAMPS = { head: HEAD, band: BAND, knot: KNOT, shoe: SHOE, fist: FIST, bag: BAG, rags: RAGS, shade: BAG_SHADE, light: BAG_LIGHT, cord: [-3, 1.2, 3, 1.2, 3, 3.4, -3, 3.4] } as const
type Stamp = keyof typeof STAMPS
const stamps: Partial<Record<Stamp, Path2D>> = {}
const stamp = (name: Stamp): Path2D => {
  const made = stamps[name]
  if (made) return made
  const path = new Path2D()
  outline(path, STAMPS[name])
  return (stamps[name] = path)
}

/** What bends: these are traced afresh for every drawing. */
const SOFT = ['tails', 'lining', 'farArm', 'farLeg', 'nearLeg', 'coat', 'shirt', 'tie', 'nearArm', 'hair'] as const
/** And what is only put somewhere: each with the stamp it is made with. */
const HARD = { farHand: 'fist', nearHand: 'fist', farShoe: 'shoe', nearShoe: 'shoe', head: 'head', knot: 'knot' } as const
type Soft = (typeof SOFT)[number]
type Hard = keyof typeof HARD
/** All of him as one flat shape. Not the bag or the blindfold's tails: there is one of each, and they have to be seen. */
const FLAT = SOFT.filter(p => p !== 'shirt' && p !== 'tails')
const PINNED = Object.keys(HARD) as Hard[]

/** One drawing of him: where his feet were, and every shape in it, worked out once and then only put down. */
interface Drawing {
  x: number
  y: number
  soft: Record<Soft, Trace>
  hard: Record<Hard, Pin>
}
const nowhere = (): Pin => ({ x: 0, y: 0, cos: 1, sin: 0, face: 1 })
const blank = (): Drawing => ({
  x: 0, y: 0, soft: Object.fromEntries(SOFT.map(p => [p, new Trace()])) as Record<Soft, Trace>, hard: Object.fromEntries(PINNED.map(p => [p, nowhere()])) as Record<Hard, Pin>,
})

/** Puts a stamp down where it is pinned. There and back by hand: cheaper than keeping the canvas's whole state each time. */
function press(g: CanvasRenderingContext2D, { x, y, cos, sin, face }: Pin, name: Stamp, edge: boolean, fill = true) {
  const path = stamp(name)
  g.transform(cos * face, sin, -sin * face, cos, x, y)
  if (edge) g.stroke(path)
  if (fill) g.fill(path)
  g.transform(cos * face, -sin * face, sin, cos, -(x * cos * face + y * sin), x * sin * face - y * cos)
}

export class Figure {
  readonly pose: Pose = { ...POSES.stand }
  /** Which way it looks. */
  face: 1 | -1 = 1
  /** What the free hand has hold of, relative to the feet. The whole body hangs from there. */
  grip: P | null = null
  /** What the free hand is put down on, relative to the feet: the arm finds it by itself. */
  touch: P | null = null
  /** Something carried in the free hand, and how it is carried. */
  carry: 'shoulder' | 'level' | 'ready' | null = null
  /** How hard what is in the hand kicks. */
  heft = 1
  /** Which way a gun points, in radians above level. */
  sight = 0
  /** The bag has gone off. He is still holding what is left. */
  spent = false
  private doing: { act: Act; t: number } | null = null
  private held = 0
  private lastGrip: P = [0, 0]
  /** How far the near arm has gone over to what it is put down on, and how far the body has got behind the gun. */
  private laid = 0
  private aimed = 0
  /** The kick of a gun: 1 is the shoulder thrown right back. */
  private recoil = 0
  private cycle = 0
  private t = 0
  private name: PoseName = 'stand'
  private since = 0
  /** Above 0 stretched tall, below 0 pressed flat. A spring: it swings past level and back. */
  private give = 0
  private giveV = 0
  /** Knees still bent from a landing. */
  private crouch = 0
  /** What the stretch is measured from: the feet on the ground, the middle in the air. */
  private pivot = 0
  /** How fast it is going round, for the marks that leaves, and where the foot was that has just pushed off. */
  private whirl = 0
  private from: P | null = null
  private sway: { x: number; y: number; vx: number; vy: number; hx: number; hy: number } | null = null
  private readonly goal: Pose = { ...POSES.stand }
  /** The bones of this drawing, and how far the hand has pulled them: worked out once, until something moves. */
  private bones: Bones | null = null
  private pulled: P | null = null
  /** How the body lies on the page: turned, squashed and pulled along. */
  private lie: { c: number; s: number; mid: number; wide: number; tall: number; dx: number; dy: number } | null = null

  private readonly tails = [
    new Strip({ links: 5, long: 6.8, air: 18, fall: 1000, stiff: 14, wide: [0.9, 1.4, 1.6, 1.8, 2, 2.2], end: 'fork', ripple: 2.9 }, 0),
    new Strip({ links: 4, long: 6.2, air: 14, fall: 2700, stiff: 12, wide: [0.9, 1.3, 1.5, 1.7, 1.9], end: 'fork', ripple: 2.6 }, 1.4),
  ]
  private readonly tie = new Strip({ links: 3, long: 4.6, air: 6, fall: 2400, stiff: 6, wide: [0.8, 1, 1.3, 1.6], end: 'point', ripple: 1.6 }, 1)
  private readonly skirts = [
    new Strip({ links: 2, long: 8.2, air: 6, fall: 2300, stiff: 8, wide: [2.6, 3.9, 4], end: 'slant', ripple: 1.6 }, 0.6),
    new Strip({ links: 2, long: 8.4, air: 5.2, fall: 2900, stiff: 8, wide: [2.6, 4, 4.2], end: 'slant', ripple: 1.8 }, 3.1),
  ]
  private readonly hair = new Hair()
  /** Where he was, drawn: the colour plates are printed from these. */
  private past: Drawing[] = []
  private now: Drawing | null = null
  private at: P = [0, 0]

  /** Off the ground: pressed down for an instant, then long. */
  leap(force = 1): void {
    this.give = -0.13 * force
    this.giveV = 11 * force
    this.crouch = 0
  }

  act(act: Act): void {
    this.doing = { act, t: 0 }
    if (act !== 'throw') this.hair.whip(260 * this.heft, -330 * this.heft)
  }

  /** Back on it, at this speed. */
  land(v: number): void {
    this.give = -Math.min(0.24, 0.04 + v / 6200)
    this.giveV = -1.2
    this.crouch = Math.min(1, v / 1050)
    this.cycle = Math.floor(this.cycle) + 1.04
    this.hair.slap(v)
  }

  /** A knock from the front. */
  jolt(force = 1): void {
    this.give = 0.1 * force
    this.giveV = -9 * force
    this.hair.whip(520 * force, -260 * force)
  }

  /** Forgets how it was moving: a new run, somewhere else. */
  rest(): void {
    this.sway = this.grip = this.touch = this.doing = this.carry = null
    this.moved()
    this.give = this.giveV = this.crouch = this.held = this.laid = this.aimed = this.recoil = this.whirl = 0
    this.spent = false
    this.pose.spin = 0
    this.past = []
    this.now = null
    for (const s of [...this.tails, this.tie, ...this.skirts, this.hair]) s.drop()
  }

  // --------------------------------------------------------------------- moving

  /** Eases towards a pose, and lets the body, the jacket and the bag follow. */
  update(name: PoseName, dt: number, m: Motion): void {
    const { pose, goal } = this
    this.t += dt
    if (name !== this.name) {
      this.name = name
      this.since = 0
      const { x, y } = this.pin(this.skeleton().legA.a, 0)
      this.from = SPRUNG.has(name) && !m.still ? [this.at[0] + x, y - this.at[1]] : null
    }
    this.since += dt
    let snap = SNAP[name] ?? 20
    const move = MOVES[name]
    if (name === 'run') this.runs(dt, m)
    else if (move) {
      let i = move.length - 1
      while (i > 0 && move[i][0] > this.since) i--
      Object.assign(goal, POSES[move[i][1]])
      snap = move[i][2]
    } else {
      Object.assign(goal, POSES[name === 'roll' ? 'tuck' : name as keyof typeof POSES])
      if (CALM.has(name)) this.waits(m)
      else if (name === 'climb') this.climbs(m)
    }
    this.crouch *= Math.exp(-dt * 13)
    const k = 1 - Math.exp(-dt * snap)
    this.armed(name, m)
    for (const key of KEYS) pose[key] += (goal[key] - pose[key]) * k
    this.acts(name, dt, m)
    if (PLANTED.has(name)) {
      const low = this.planted()
      pose.hip = Math.max(low - 1.5, pose.hip + (low + (name === 'run' ? this.flight(m) : 0) - pose.hip) * (1 - Math.exp(-dt * 90)))
    }
    // Going down for a slide, he is never lower than the leg that folds under him.
    else if (name === 'slide') pose.hip = Math.max(pose.hip, this.planted())

    // A turn that is over is let out, not dropped.
    const old = pose.spin
    if (m.turn) pose.spin = m.turn
    else if (pose.spin) {
      const left = Math.atan2(Math.sin(pose.spin), Math.cos(pose.spin)) * Math.exp(-dt * 13)
      pose.spin = Math.abs(left) < 0.02 ? 0 : left
    }
    if (dt > 0) this.whirl = m.turn && old && !m.still ? Math.abs(pose.spin - old) / dt : 0
    if (this.grip) this.lastGrip = this.grip
    this.held += ((this.grip ? 1 : 0) - this.held) * (1 - Math.exp(-dt * (this.grip ? 26 : 13)))
    const down = this.doing ? null : this.touch
    this.laid += ((down ? 1 : 0) - this.laid) * (1 - Math.exp(-dt * (down ? 60 : 24)))
    this.moved()
    if (down) this.lay(down)

    const n = Math.min(12, Math.max(1, Math.ceil(dt / 0.006)))
    for (let i = 0; i < n; i++) {
      this.giveV += (-this.give * 980 - this.giveV * 33) * (dt / n)
      this.give += this.giveV * (dt / n)
    }
    if (m.still) this.give = 0
    this.pivot += ((m.floor === null ? 25 : 0) - this.pivot) * (1 - Math.exp(-dt * 30))
    this.lie = null
    this.at = [m.x, m.y]
    this.swing(dt, m)
    this.cloth(dt, m)
    this.trace(m.still, dt)
  }

  /** A stride: how long it is, how far he leans into it, and what the arms do about it. */
  private runs(dt: number, m: Motion) {
    const { goal } = this
    const speed = m.pace / Math.max(dt, 1e-4)
    const fast = Math.min(1, Math.max(0, (speed - 340) / 450))
    const heat = m.heat ?? 0
    this.cycle += m.pace / (104 + speed * 0.14)
    const a: [number, number, number] = [0, 0, 0]
    const b: [number, number, number] = [0, 0, 0]
    stride(this.cycle, a)
    stride(this.cycle + 0.5, b)
    const beat = Math.cos((this.cycle + 0.06) * TAU)
    const wide = 1 + fast * 0.1 + heat * 0.08
    Object.assign(goal, {
      dx: 0, lean: 0.2 + fast * 0.15 + heat * 0.12 + m.fear * 0.05, curl: 0.1, twist: -beat * 0.8, nod: 0.02 - heat * 0.06,
      legA: a[0] * wide, kneeA: a[1], footA: a[2], legB: b[0] * wide, kneeB: b[1], footB: b[2],
      arm: -0.12 - beat * (0.86 + m.fear * 0.2 + fast * 0.1), elbow: 1.55 - beat * 0.32, bagArm: -0.95 + beat * 0.2 - fast * 0.2 - heat * 0.12, bagElbow: 0.12 - beat * 0.08,
    })
    // The weight of a landing goes through the leg that is down.
    const c = this.crouch
    if (c > 0.02) {
      const w = POSES.land
      for (const key of ['lean', 'curl', 'nod', 'arm', 'elbow', 'bagArm'] as const) goal[key] += (w[key] - goal[key]) * c
      const near = this.cycle - Math.floor(this.cycle) < 0.5
      const [thigh, knee] = near ? ['legA', 'kneeA'] as const : ['legB', 'kneeB'] as const
      goal[thigh] += c * 0.75
      goal[knee] += c * 1.5
    }
  }

  /** Both feet are off the ground for part of every stride. */
  private flight(m: Motion): number {
    const p = (this.cycle * 2 - Math.floor(this.cycle * 2)) / 2
    if (p < DOWN) return 0
    return Math.sin(((p - DOWN) / (0.5 - DOWN)) * Math.PI) * (3.2 + (m.heat ?? 0) * 1.6) * (1 - this.crouch)
  }

  /** Waiting is also something he is good at: he breathes, and now and then he listens. */
  private waits({ still, look = 0 }: Motion) {
    const { goal, name } = this
    goal.nod -= look * 0.62
    goal.curl -= look * 0.16
    if (still) return
    const breath = Math.sin(this.t * (name === 'doze' ? 1.1 : 1.7))
    if (name === 'doze') {
      // Down it goes, a bit at a time, until he catches himself.
      const u = (this.since % 5.2) / 5.2
      goal.nod += u < 0.86 ? u * 0.34 : -0.3
      goal.curl += breath * 0.05
      return
    }
    if (name === 'sit') {
      // One leg after the other, and the shoes a little late.
      const [a, b] = [Math.sin(this.t * 2.6), Math.sin(this.t * 2.6 + 2.2)]
      goal.kneeA -= a * 0.34
      goal.kneeB -= b * 0.34
      goal.footA -= Math.sin(this.t * 2.6 - 0.7) * 0.22
      goal.footB -= Math.sin(this.t * 2.6 + 1.5) * 0.22
    }
    goal.lean += breath * 0.014
    goal.arm += breath * 0.03
    goal.bagArm += breath * 0.02
    const hears = Math.max(0, Math.sin(this.t * 0.62 - 1.2) * 6 - 5)
    goal.nod -= hears * 0.34
    goal.twist += hears * 0.4
  }

  /** Up a wall, foot over foot. */
  private climbs(m: Motion) {
    const { goal } = this
    if (Math.floor(m.y / 30) % 2) {
      ;[goal.legA, goal.legB] = [goal.legB, goal.legA]
      ;[goal.kneeA, goal.kneeB] = [goal.kneeB, goal.kneeA]
      ;[goal.footA, goal.footB] = [goal.footB, goal.footA]
      goal.arm -= 0.35
    }
  }

  /** With something in the near hand, the arm holds it rather than swinging. */
  private armed(name: PoseName, m: Motion) {
    const { goal } = this
    if (this.carry && !FREE.has(name)) {
      const beat = name === 'run' ? Math.cos((this.cycle + 0.06) * TAU) : 0
      const [arm, elbow] = this.carry === 'level' ? [1.05, 0.75] : this.carry === 'shoulder' ? [0.75, 1.75] : [-0.28 - beat * 0.14, 1.8 + beat * 0.1]
      goal.arm = arm
      goal.elbow = elbow
    } else if (m.armed && !this.grip) {
      // Against a wall it points up, by his cheek. Flying, it points where he is going.
      if (name === 'wall' || name === 'climb') [goal.arm, goal.elbow] = [1.2, 1.72]
    }
  }

  /** Throwing, firing and swinging, on top of whatever the body is doing. */
  private acts(name: PoseName, dt: number, m: Motion) {
    const { pose, doing } = this
    if (this.grip) this.doing = null
    const firing = doing?.act === 'aim' && !this.grip
    this.aimed += ((firing ? 1 : 0) - this.aimed) * (1 - Math.exp(-dt * (firing ? 55 : 9)))
    this.recoil = 0
    if (!this.doing || !doing) return
    const t = (doing.t += dt)
    const { long, at } = ACTS[doing.act]
    if (doing.act === 'aim') {
      // Dead level on the drawing with the flash. Then it goes through him all at once, and down again a little past level.
      const u = t - 0.019
      const r = (this.recoil = u < 0 ? 0 : Math.exp(-u * 15) * Math.cos(u * 12) * this.heft)
      // Level in the world, whichever way up the rest of him is.
      pose.elbow = 0.05 + Math.max(0, r) * 0.62
      pose.arm = Math.PI / 2 + this.sight + r * 0.26 + (m.turn || pose.spin) - pose.elbow
    } else {
      let i = 1
      while (i < at.length - 1 && at[i][0] < t) i++
      const u = Math.min(1, Math.max(0, (t - at[i - 1][0]) / (at[i][0] - at[i - 1][0])))
      pose.arm = at[i - 1][1] + (at[i][1] - at[i - 1][1]) * u
      pose.elbow = at[i - 1][2] + (at[i][2] - at[i - 1][2]) * u
    }
    if (doing.act === 'salute') {
      if (t >= long) this.doing = null
      return
    }
    // The whole of him gets behind it.
    const low = name === 'slide' || name === 'wall' || name === 'climb'
    const lunge = Math.max(0, 1 - t / long)
    const k = 1 - Math.exp(-dt * 60)
    pose.twist += (1 - pose.twist) * k
    if (!low) {
      pose.bagArm += ((doing.act === 'aim' ? -1.62 : -1.75) - pose.bagArm) * k
      pose.lean += (doing.act === 'aim' ? 0.16 : 0.34) * lunge * k
    }
    if (t >= long) {
      this.doing = null
      pose.arm = Math.atan2(Math.sin(pose.arm), Math.cos(pose.arm))
    }
  }

  /** Bends the near arm so that the hand is on something. */
  private lay([tx, ty]: P) {
    const { pose } = this
    const { near } = this.skeleton()
    const [dx, dy] = [tx * this.face - near.s[0], ty - near.s[1]]
    const far = Math.min(UPPER + FORE + 1.2, Math.max(4, Math.hypot(dx, dy)))
    const fore = FORE + 1.5
    const elbow = Math.acos(Math.min(1, Math.max(-1, (far * far - UPPER * UPPER - fore * fore) / (2 * UPPER * fore))))
    const arm = Math.atan2(dx, dy) - Math.atan2(fore * Math.sin(elbow), UPPER + fore * Math.cos(elbow))
    pose.arm += (arm - pose.arm) * this.laid
    pose.elbow += (elbow - pose.elbow) * this.laid
    this.moved()
  }

  /** How high the hips are when the lowest part of the legs is on the ground. */
  private planted(): number {
    const p = this.pose
    const low = (thigh: number, knee: number, foot: number) => {
      const ky = THIGH * Math.cos(thigh)
      const ay = ky + SHIN * Math.cos(thigh - knee)
      const flat = Math.cos(foot) * 2.5
      return Math.max(ky + 3, ay + flat - Math.sin(foot) * 3, ay + flat + Math.sin(foot) * 7.6)
    }
    return Math.max(low(p.legA, p.kneeA, p.footA), low(p.legB, p.kneeB, p.footB))
  }

  /** The bag on the end of the arm: it falls, the air drags at it, and the hand pulls it along. */
  private swing(dt: number, m: Motion): void {
    const [rx, ry] = this.placed(this.skeleton().far.h)
    const [hx, hy] = [m.x + rx, -m.y + ry]
    const old = this.sway
    if (!old || Math.abs(hx - old.hx) > 160 || Math.abs(hy - old.hy) > 160) {
      this.sway = { x: hx - 8, y: hy + 10, vx: 0, vy: 0, hx, hy }
    } else if (dt > 0) {
      const n = Math.min(12, Math.max(1, Math.ceil(dt / 0.005)))
      const h = dt / n
      const ground = m.floor === null ? Infinity : -m.floor - SACK.fat
      const [fx, fy] = [old.hx, old.hy]
      const [ux, uy] = [(hx - fx) / dt, (hy - fy) / dt]
      for (let i = 1; i <= n; i++) {
        const [ax, ay] = [fx + ((hx - fx) * i) / n, fy + ((hy - fy) * i) / n]
        const [px, py] = [old.x, old.y]
        old.vx -= (old.vx * SACK.air + (old.vx - ux) * SACK.wrist) * h
        old.vy += (SACK.g - old.vy * SACK.air - (old.vy - uy) * SACK.wrist) * h
        old.x += old.vx * h
        old.y = Math.min(ground, old.y + old.vy * h)
        const [dx, dy] = [old.x - ax, old.y - ay]
        const far = Math.sqrt(dx * dx + dy * dy) || 1
        old.x = ax + (dx / far) * SACK.long
        old.y = ay + (dy / far) * SACK.long
        old.vx = (old.x - px) / h
        old.vy = (old.y - py) / h
      }
      old.hx = hx
      old.hy = hy
    }
    const { x, y } = this.sway!
    let angle = Math.atan2(x - hx, y - hy) * this.face
    // On its back the runner drags it along the ground; otherwise it never goes over the shoulder.
    if (this.name === 'yank' && this.since < 0.34) angle = -2.5
    else if (this.name === 'sit' || this.name === 'doze') angle = -1.7
    else if (!this.pose.spin) angle = this.name === 'slide' ? Math.min(-1.15, Math.max(-1.5, angle)) : Math.min(1.2, Math.max(-1.95, angle))
    this.pose.sack = angle + this.pose.spin
  }

  /** The blindfold's tails, the tie and the jacket, each held where it is sewn on. */
  private cloth(dt: number, m: Motion): void {
    const s = this.skeleton()
    const calm = CALM.has(this.name)
    // There is always a little wind from ahead, or what goes up would drag its tails straight down.
    const wind = m.still ? 0 : (calm ? 130 + Math.sin(this.t * 0.9) * 60 : 170) * (m.wind ?? -1)
    const floor = m.floor === null ? Infinity : -m.floor - 1.5
    const hold = (strip: Strip, at: P) => {
      const [x, y] = this.placed(at)
      strip.follow(m.x + x, -m.y + y, dt, calm ? wind * 0.3 : wind, floor - 3.5)
    }
    const knot = this.on(this.pin(s.head, s.tilt), -6, -0.6)
    // On the way up the air comes along a little, so that they stream out behind him and not down across the bag.
    const up = m.still ? 0 : Math.min(0, -m.vy) * 0.6
    for (const tail of this.tails) tail.follow(m.x + knot[0], -m.y + knot[1], dt, wind, floor, up)
    hold(this.tie, s.high(2.6, -10.4))
    hold(this.skirts[0], s.low(-2.3, -5.4))
    hold(this.skirts[1], s.low(-0.8, -4.6))
    this.hair.follow(this.name, this.pin(s.head, s.tilt), dt, m)
  }

  /** Makes this frame's drawing, and keeps the last few: the colour plates are printed from those. */
  private trace(still: boolean, dt: number) {
    const { past } = this
    if (still) past.length = 0
    // The oldest one is drawn over, so nothing new has to be made.
    const keep = !still && dt > 0
    const now = keep || !this.now ? (past.length > 25 ? past.shift()! : blank()) : this.now
    ;[now.x, now.y] = this.at
    this.shapes(now)
    if (keep) past.push(now)
    this.now = now
  }

  // ------------------------------------------------------------ where things are

  /** Where the bag hangs, relative to the feet: the fuse is tied there. */
  bag(): [x: number, y: number] {
    const { f } = this.skeleton().far
    const { sack } = this.pose
    return this.placed([f[0] + Math.sin(sack) * 14, f[1] + Math.cos(sack) * 14])
  }

  /** The neck of the bag, where he has hold of it, relative to the feet. */
  neck(): P {
    return this.placed(this.skeleton().far.f)
  }

  /** Where the free hand is, relative to the feet, and which way the forearm points: 0 is straight down, ahead is positive. */
  hand(): [x: number, y: number, along: number] {
    const { near } = this.skeleton()
    return [...this.placed(near.f), (near.along - this.pose.spin) * this.face]
  }

  /** Where the front of the blindfold is, relative to the feet. */
  eyes(): P {
    const s = this.skeleton()
    return this.on(this.pin(s.head, s.tilt), 3.8, -1.5)
  }

  /** From the body's own measure to where it is drawn, relative to the feet. */
  private placed(at: P): P {
    const lie = (this.lie ??= this.lies())
    const [x, y] = [at[0], at[1] + lie.mid]
    return [(x * lie.c - y * lie.s) * lie.wide + lie.dx, (x * lie.s + y * lie.c - lie.mid + this.pivot) * lie.tall - this.pivot + lie.dy]
  }

  private lies() {
    const { spin } = this.pose
    const [dx, dy] = this.pull()
    const tall = 1 + this.give
    return { c: Math.cos(spin), s: Math.sin(spin), mid: this.middle(), wide: this.face / Math.sqrt(tall), tall, dx, dy }
  }

  /** How far the body is moved so that the hand is where it holds on. */
  private pull(): P {
    if (this.pulled) return this.pulled
    if (this.held < 0.01) return (this.pulled = [0, 0])
    const [x, y] = this.turned(...this.skeleton().near.f)
    return (this.pulled = [(this.lastGrip[0] - x * this.face) * this.held, (this.lastGrip[1] - y) * this.held])
  }

  /** The pose has changed: the bones have to be worked out again. */
  private moved() {
    this.bones = this.pulled = this.lie = null
  }

  /** What the body turns about: lower down when it is curled up. */
  private middle = () => Math.min(26, Math.max(15, this.pose.hip * 0.9))

  private turned(x: number, y: number): [number, number] {
    const { spin } = this.pose
    if (!spin) return [x, y]
    const [c, s, mid] = [Math.cos(spin), Math.sin(spin), this.middle()]
    return [x * c - (y + mid) * s, x * s + (y + mid) * c - mid]
  }

  private skeleton(): Bones {
    return (this.bones ??= this.boned())
  }

  private boned() {
    const p = this.pose
    const r = this.recoil
    const hip: P = [p.dx - r * 3.2, -p.hip]
    const joint = (from: P, angle: number, length: number): P => [from[0] + Math.sin(angle) * length, from[1] + Math.cos(angle) * length]
    // The kick of a gun goes up the back.
    const lean = p.lean - r * 0.07
    const top = p.lean + p.curl - r * 0.27
    /** A place on the lower or the upper half of the back: so far in front of it, so far below. */
    const on = (at: P, a: number) => (x: number, y: number): P => [at[0] + x * Math.cos(a) - y * Math.sin(a), at[1] + x * Math.sin(a) + y * Math.cos(a)]
    const low = on(hip, lean)
    const waist = low(0, -8)
    const high = on(waist, top)
    const twist = p.twist - r * 1.1
    const leg = (thigh: number, knee: number) => {
      const k = joint(hip, thigh, THIGH)
      return { k, a: joint(k, thigh - knee, SHIN), shin: thigh - knee }
    }
    const arm = (s: P, upper: number, elbow: number) => {
      const e = joint(s, upper, UPPER)
      const h = joint(e, upper + elbow, FORE)
      return { s, e, h, f: joint(h, upper + elbow, 1.5), along: upper + elbow }
    }
    const near = arm(high(twist * 1.9 - 1.7, -8.8), p.arm, p.elbow)
    const far = arm(high(1.2 - twist * 1.9, -8.8), p.bagArm, p.bagElbow)
    const tilt = top * 0.42 + p.nod + r * -0.05
    const head = joint(high(0.2, -11), Math.PI - top * 0.6 - tilt * 0.4, 6.7)
    return { hip, waist, low, high, lean, top, legA: leg(p.legA, p.kneeA), legB: leg(p.legB, p.kneeB), near, far, head, tilt }
  }

  // -------------------------------------------------------------------- drawing

  private pin(at: P, angle: number): Pin {
    const pin = nowhere()
    this.pinTo(pin, at, angle)
    return pin
  }

  private pinTo(pin: Pin, at: P, angle: number) {
    const [x, y] = this.placed(at)
    const a = angle + this.pose.spin
    pin.x = x
    pin.y = y
    pin.cos = Math.cos(a)
    pin.sin = Math.sin(a)
    pin.face = this.face
  }

  /** A place on something pinned to the body. */
  private on(pin: Pin, x: number, y: number): P {
    return [pin.x + (x * pin.cos - y * pin.sin) * pin.face, pin.y + x * pin.sin + y * pin.cos]
  }

  /** Works out every shape of this drawing. */
  private shapes({ soft, hard }: Drawing) {
    const s = this.skeleton()
    const { pose: p, t } = this
    const [ox, oy] = [this.at[0], -this.at[1]]
    const { low, high } = s
    for (const part of SOFT) soft[part].wipe()
    this.pinTo(hard.farHand, s.far.h, -s.far.along)
    this.pinTo(hard.nearHand, s.near.h, -s.near.along)
    this.pinTo(hard.farShoe, s.legB.a, p.footB)
    this.pinTo(hard.nearShoe, s.legA.a, p.footA)
    this.pinTo(hard.head, s.head, s.tilt)
    Object.assign(hard.knot, hard.head)
    const hip = this.placed(s.hip)
    const leg = (to: Pen, { k, a }: { k: P; a: P }) => {
      const knee = this.placed(k)
      limb(to, hip, 4.4, knee, 3.1)
      limb(to, knee, 3.1, this.placed(a), 2)
    }
    const sleeve = (to: Pen, arm: Bones['near']) => {
      const elbow = this.placed(arm.e)
      limb(to, this.placed(arm.s), 3.1, elbow, 2.4)
      limb(to, elbow, 2.4, this.placed(arm.h), 1.9)
    }
    const flat = (to: Pen, ...of: P[]) => {
      const at: number[] = []
      for (const q of of) {
        const [x, y] = this.placed(q)
        at.push(x, y)
      }
      outline(to, at)
    }
    for (const tail of this.tails) tail.trace(soft.tails, ox, oy, t)
    this.skirts[1].trace(soft.lining, ox, oy, t)
    sleeve(soft.farArm, s.far)
    leg(soft.farLeg, s.legB)
    leg(soft.nearLeg, s.legA)
    this.skirts[0].trace(soft.coat, ox, oy, t)
    flat(soft.coat, high(-1.8, -12.4), high(-6.6, -10.4), high(-5.8, -7), high(-4.1, -0.4), low(-4.7, -3), low(-4.9, 1.8), low(-0.4, 3.4), low(5.5, 2.3), low(4.5, -6.6), high(6.5, -5.2), high(6.1, -9.6), high(3.9, -12.2))
    flat(soft.shirt, high(-0.6, -12.6), high(4.2, -12), high(4.9, -9), low(3.5, -6.2), high(1.5, -5))
    this.tie.trace(soft.tie, ox, oy, t)
    sleeve(soft.nearArm, s.near)
    this.hair.trace(soft.hair)
  }

  /** The whole of an earlier drawing in the ink that is on: filled, or only its edge. */
  private whole(g: CanvasRenderingContext2D, { soft, hard }: Drawing, edge: boolean) {
    g.beginPath()
    for (const part of FLAT) soft[part].play(g)
    if (edge) g.stroke()
    else g.fill()
    for (const part of PINNED) press(g, hard[part], HARD[part], edge, !edge)
  }

  /** In one ink he is a flat shape: a colour plate that has slipped. */
  draw(g: CanvasRenderingContext2D, ink: string = NEAR): void {
    if (!this.now) this.trace(true, 0)
    const { soft, hard } = this.now!
    if (ink !== NEAR) {
      g.fillStyle = ink
      return this.whole(g, this.now!, false)
    }
    // In front of the bang he needs more of an edge than usual.
    if (this.name === 'flung') this.clear(g)
    const s = this.skeleton()
    g.lineJoin = 'round'
    g.strokeStyle = PAPER
    g.lineWidth = EDGE
    const put = (part: Soft, fill: string, edge = true) => {
      g.fillStyle = fill
      g.beginPath()
      soft[part].play(g)
      if (edge) g.stroke()
      g.fill()
    }
    const lay = (part: Hard, fill: string) => {
      g.fillStyle = fill
      press(g, hard[part], HARD[part], true)
    }
    this.whirls(g)
    put('tails', BRAND.red)
    // Far side first: the lining of the jacket, the arm with the bag, then the leg behind.
    put('lining', BRAND.violet)
    lay('farHand', FAR)
    put('farArm', FAR)
    this.sack(g)
    lay('farShoe', FAR)
    put('farLeg', FAR)
    this.sprung(g, s)
    lay('nearShoe', NEAR)
    put('nearLeg', NEAR)
    lay('head', NEAR)
    lay('knot', BRAND.red)
    press(g, hard.head, 'band', false)
    put('coat', NEAR)
    put('shirt', PAPER, false)
    this.lapel(g, s)
    put('tie', BRAND.red)
    this.thrown(g, s)
    // The hair falls over his shoulder, unless the arm is up in front of it, and the blindfold goes round it all.
    const hair = () => this.hair.draw(g, soft.hair, soft.tails, () => {
      lay('knot', BRAND.red)
      press(g, hard.head, 'band', false)
    })
    const up = this.pose.arm > 1.15
    if (up) hair()
    lay('nearHand', NEAR)
    put('nearArm', NEAR)
    if (!up) hair()
  }

  /** The arm of a throw is too quick to see: for two drawings there is only where it has been. */
  private thrown(g: CanvasRenderingContext2D, { near }: Bones) {
    const { doing } = this
    if (doing?.act !== 'throw' || doing.t > 0.075) return
    const [x, y] = this.placed(near.s)
    const to = Math.PI / 2 - near.along + this.pose.spin
    const first = doing.t < 0.04
    this.sweep(g, x, y, first ? 21 : 19, first ? 10 : 5, to - (first ? 2.3 : 1.3), to, NEAR)
  }

  /** Going round fast enough, the ends of him leave rings. */
  private whirls(g: CanvasRenderingContext2D) {
    if (this.whirl < 9) return
    const [x, y] = this.placed([0, -this.middle()])
    const { spin } = this.pose
    this.sweep(g, x, y, 25, 6, spin - 2.6, spin - 0.7, BRAND.violet)
    this.sweep(g, x, y, 23, 5, spin + 0.6, spin + 2.3, NEAR)
  }

  /** The leg that has just let go of something is still nearly there. */
  private sprung(g: CanvasRenderingContext2D, { legA }: Bones) {
    if (!this.from || this.since > 0.06) return
    const [x, y] = this.placed(legA.a)
    const [fx, fy] = [this.from[0] - this.at[0], this.from[1] + this.at[1]]
    const far = Math.hypot(fx - x, fy - y)
    if (far < 6 || far > 90) return
    const [nx, ny] = [(-(fy - y) / far) * 3.4, ((fx - x) / far) * 3.4]
    g.fillStyle = NEAR
    g.beginPath()
    outline(g, [x + nx, y + ny, fx, fy, x - nx, y - ny])
    g.stroke()
    g.fill()
  }

  /** A crescent about (x, y): thick where the thing is, nothing where it came from. */
  private sweep(g: CanvasRenderingContext2D, x: number, y: number, r: number, fat: number, from: number, to: number, ink: string) {
    const out: number[] = []
    const back: number[] = []
    for (let i = 0; i <= 9; i++) {
      const u = i / 9
      const a = from + (to - from) * u
      const [c, s, q] = [Math.cos(a) * this.face, Math.sin(a), r - fat * u ** 0.8]
      out.push(x + c * r, y + s * r)
      back.unshift(x + c * q, y + s * q)
    }
    g.fillStyle = ink
    g.beginPath()
    outline(g, out.concat(back))
    g.stroke()
    g.fill()
  }

  /** The cut of the jacket: a notch in the lapel, and where it buttons. */
  private lapel(g: CanvasRenderingContext2D, { high, low }: Bones) {
    g.lineWidth = 0.9
    g.beginPath()
    g.moveTo(...this.placed(high(-1.7, -10.4)))
    for (const q of [high(-1.9, -7.6), high(0, -7.6), low(3.4, -6), low(3.6, 2)]) g.lineTo(...this.placed(q))
    g.stroke()
    g.lineWidth = EDGE
  }

  /** The bag: a sack the colour of the stick, tied at the neck. What is in it is never said. */
  private sack(g: CanvasRenderingContext2D) {
    const pin = this.pin(this.skeleton().far.f, -this.pose.sack)
    g.fillStyle = BRAND.red
    g.lineWidth = 2.6
    press(g, pin, this.spent ? 'rags' : 'bag', true)
    g.lineWidth = EDGE
    if (!this.spent) {
      // Shade down one side, light down the other, as on the sticks.
      g.fillStyle = BRAND.violet
      press(g, pin, 'shade', false)
      g.fillStyle = NEAR
      press(g, pin, 'light', false)
    }
    g.fillStyle = NEAR
    press(g, pin, 'cord', false)
  }

  /** Knocks a gap out of whatever has been printed behind him, so that he stays the clearest thing there. */
  clear(g: CanvasRenderingContext2D): void {
    if (!this.now) return
    g.strokeStyle = PAPER
    g.lineWidth = 6
    g.lineJoin = 'round'
    this.whole(g, this.now, true)
  }

  /** An earlier drawing of him, so far back along the way he came: a colour plate, printed late. */
  echo(g: CanvasRenderingContext2D, ink: string, back: number): void {
    const { past } = this
    let left = back
    for (let i = past.length - 1; i > 0; i--) {
      const [a, b] = [past[i], past[i - 1]]
      const far = Math.hypot(a.x - b.x, a.y - b.y)
      if (far < left && i > 1) {
        left -= far
        continue
      }
      const u = Math.min(1, left / (far || 1))
      const [dx, dy] = [a.x + (b.x - a.x) * u - this.at[0], this.at[1] - a.y - (b.y - a.y) * u]
      g.translate(dx, dy)
      g.fillStyle = ink
      this.whole(g, b, false)
      g.translate(-dx, -dy)
      return
    }
  }
}

/** Twice what a list of corners goes round, and below 0 if it goes round the other way. */
function area(at: readonly number[]): number {
  const n = at.length
  let all = 0
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n
    all += at[i] * at[j + 1] - at[j] * at[i + 1]
  }
  return all
}

/** Adds a shape to a path, always the same way round. */
function outline(to: Pen, at: readonly number[]) {
  const n = at.length
  if (area(at) >= 0) {
    to.moveTo(at[0], at[1])
    for (let i = 2; i < n; i += 2) to.lineTo(at[i], at[i + 1])
  } else {
    to.moveTo(at[n - 2], at[n - 1])
    for (let i = n - 4; i >= 0; i -= 2) to.lineTo(at[i], at[i + 1])
  }
  to.closePath()
}

/** A tapered piece between two joints. */
function limb(to: Pen, a: P, ra: number, b: P, rb: number) {
  const angle = Math.atan2(b[1] - a[1], b[0] - a[0])
  to.moveTo(a[0] + Math.cos(angle + Math.PI / 2) * ra, a[1] + Math.sin(angle + Math.PI / 2) * ra)
  to.arc(a[0], a[1], ra, angle + Math.PI / 2, angle - Math.PI / 2)
  to.arc(b[0], b[1], rb, angle - Math.PI / 2, angle + Math.PI / 2)
  to.closePath()
}
