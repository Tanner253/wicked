import { Figure, type PoseName } from './figure'
import { CALM } from './hair'

/**
 * John when nobody is running: he lives in the bubble in the corner of every
 * page, and this is what goes on in his head. It knows nothing about the page.
 * It is told where things are, and says where he is and what he does there.
 *
 * Everything is in his own units, from the bottom right corner of the screen:
 * x runs to the right, so all of the screen is below 0, and y runs up.
 */

export interface Spot {
  x: number
  y: number
}

/** Where things are. All of it may move while he is on his way. */
export interface Place {
  /** The ground inside the bubble, its top edge, and how wide it is to the side. */
  home: Spot
  rim: Spot
  round: number
  /** The bottom of the screen, or the top of whatever lies there. */
  ground: number
  wide: number
  /** The bubble has gone aside, for something that somebody may want, and there is only a sliver of it left. */
  aside: boolean
  /** The game's window is open: where he sits on it. With `on` false there is no room for his legs, and he stands. */
  seat: (Spot & { legs: boolean }) | null
  /** The visitor's pointer, if there is one. */
  eye: Spot | null
}

/** Something on the page to sit on: a top corner of it, and which way his legs go. */
export interface Perch extends Spot {
  side: 1 | -1
  /** It isn't there any more. */
  gone?: boolean
}

/** A bit of paper he has kicked up. */
export interface Puff extends Spot {
  vx: number
  vy: number
  r: number
  age: number
  life: number
}

/** A script: every frame it is given how long that took, and it runs until it is done. */
type Script = Generator<undefined, void, number>

const G = 2600
const RUN = 470
/** Seconds without a sign of the visitor before he goes this far. */
const QUIET = { flip: 2, spy: 2, rim: 4, lean: 7, out: 8, shot: 9, doze: 40 } as const
/** Between one big outing and the next. */
const REST_S = 34
/** Next to somebody who reads, a man who can't stand still is a nuisance: every move makes the next one wait longer, up to so many times. */
const CALMER = 0.25
const CALMEST = 5

type Idea = 'spy' | 'flip' | 'gun' | 'rim' | 'lean' | 'shot' | 'out'

export interface Ears {
  /** Looks for something on the page to sit on. Asked once for each outing. */
  perch: () => Perch | null
  /** He has fired at the pointer. */
  shot: (at: Spot) => void
}

export class John {
  readonly figure = new Figure()
  x = 0
  y = 0
  pose: PoseName = 'stand'
  turn = 0
  face: 1 | -1 = -1
  /** Behind the edge of the window he dives into: nothing of him shows below this. */
  cut: number | null = null
  /** In the game, or not here yet. */
  hidden = true
  armed = false
  /** 0 to 1: how close the round is to its end. The bag's fuse is lit. */
  lit = 0
  puffs: Puff[] = []
  /** Seconds since he fired. */
  shotAgo = 9
  /** Seconds since there was a sign of the visitor. */
  quiet = 0
  /** Fast enough to leave his colours behind. */
  speed = 0

  private vy = 0
  private floor: number | null = 0
  private look = 0
  private pace = 0
  private script: Script
  private last: Idea | null = null
  private rested = REST_S * 0.6
  private outings = 0
  /** Small moves since somebody last came near. */
  private moves = 0
  /** Out on the page, and somebody wants to use it. */
  private called = false
  private far = false
  /** How fast the page goes by, in units a second: above 0 he is falling through it. */
  private gale = 0
  private deep = 0
  private aloft = 0
  private aloftV = 0
  private greeted = 0

  constructor(
    public at: Place,
    private readonly ears: Ears,
    private readonly still: boolean,
    private readonly rnd: () => number = Math.random,
  ) {
    this.script = still ? this.poses() : this.arrives()
    if (still) this.hidden = false
  }

  /** Nothing about him needs more than a few drawings a second. */
  get calm(): boolean {
    return CALM.has(this.pose) && this.puffs.length === 0 && this.aloft < 0.5 && Math.abs(this.gale) < 60 && this.shotAgo > 0.6 && !this.lit
  }

  /** Fast asleep: he can be left exactly as he is. */
  get asleep(): boolean {
    return this.pose === 'doze' && !this.lit && this.quiet > QUIET.doze + 100
  }

  // ------------------------------------------------------------------ told to him

  /** The visitor did something. Whatever he was up to out there, he drops it. */
  stir() {
    this.quiet = 0
    if (this.far) this.called = true
  }

  /** The page has moved under him by this much, up being positive. */
  scrolled(by: number, dt: number) {
    if (this.still) return
    this.gale += (by / Math.max(dt, 0.008) - this.gale) * (1 - Math.exp(-dt * 9))
    // Hair and cloth are told that he fell through the page, which is what it looks like.
    this.deep += Math.max(-900 * dt, Math.min(900 * dt, by * 0.4))
  }

  /** The game's window has opened, or he comes back out of a run that waits. */
  toWindow() {
    const from = this.hidden
    this.run(from ? this.climbsOut() : this.takesSeat())
  }
  /** Somebody pressed RUN. */
  dive() {
    this.run(this.dives())
  }
  /** The window has closed: back into the bubble. */
  toBubble() {
    this.run(this.arrives())
  }
  /** The round is over. */
  news(paid: boolean) {
    if (this.hidden || this.at.seat || this.at.aside) return
    this.run(paid ? this.cheers() : this.slumps())
  }

  private run(script: Script) {
    this.turn = 0
    this.called = this.far = false
    this.armed = false
    if (this.still) {
      this.hidden = false
      this.cut = null
      this.script = this.poses()
    } else this.script = script
  }

  // ------------------------------------------------------------------ every frame

  step(dt: number) {
    const { figure } = this
    this.quiet += dt
    this.rested += dt
    this.shotAgo += dt
    this.greeted -= dt
    this.pace = 0
    const [ox, oy] = [this.x, this.y]
    if (this.script.next(dt).done) this.script = this.lives()
    if (dt > 0) this.speed = Math.hypot(this.x - ox, this.y - oy) / dt
    this.gale *= Math.exp(-dt * 7)
    for (const p of this.puffs) {
      p.age += dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.vx *= Math.exp(-dt * 6)
      p.vy *= Math.exp(-dt * 6)
    }
    if (this.puffs.length) this.puffs = this.puffs.filter(p => p.age < p.life)
    figure.face = this.face
    figure.carry = this.armed && this.shotAgo > 0.5 ? 'ready' : null
    figure.update(this.pose, dt, {
      x: this.x, y: this.y + this.aloft - this.deep, vy: this.vy + this.aloftV, pace: this.pace, turn: this.turn, floor: this.floor === null || this.aloft > 1 ? null : this.floor - this.deep,
      fear: this.lit, still: this.still, armed: this.armed, look: this.look, wind: this.face === 1 ? -1 : 1,
    })
  }

  /** How high his feet are, with what the scrolling does to them. */
  get feet(): number {
    return this.y + this.aloft
  }

  private kick(n: number, x = this.x, y = this.y) {
    if (this.still) return
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1
      this.puffs.push({ x: x + side * 4, y: y + 2, vx: side * (60 + this.rnd() * 130), vy: 20 + this.rnd() * 60, r: 2.4 + this.rnd() * 2.6, age: 0, life: 0.18 + this.rnd() * 0.16 })
    }
  }

  // ---------------------------------------------------------------- small moves

  /** He turns to whatever moves, and looks at it. */
  private watch(dt: number, turn = true) {
    const { eye } = this.at
    let up = 0
    if (eye && this.quiet < 6) {
      const dx = eye.x - this.x
      if (turn && Math.abs(dx) > 26) this.face = dx > 0 ? 1 : -1
      up = Math.max(-0.5, Math.min(0.95, Math.atan2(eye.y - this.y - 52, Math.max(30, Math.abs(dx)))))
    } else if (turn) this.face = -1
    this.look += (up - this.look) * (1 - Math.exp(-dt * 8))
  }

  /** For so long, as this, wherever that place has got to. */
  private *stays(long: number, pose: PoseName, on: () => Spot, turn = true, each?: () => boolean | void): Script {
    for (let t = 0; t < long; ) {
      const { x, y } = on()
      this.x = x
      this.y = this.floor = y
      this.vy = 0
      this.pose = pose
      const dt = yield
      t += dt
      this.watch(dt, turn)
      if (each?.()) return
    }
  }

  /** In the bubble. When the page goes by he falls with it, and lands when it stops. */
  private *waits(long: number): Script {
    let landed = 0
    for (let t = 0; t < long || this.aloft > 0; ) {
      const { home, aside } = this.at
      // Leaning out from behind the edge of the screen, he stands a little further back.
      this.x = home.x + (aside ? 5 : 0)
      this.y = this.floor = home.y
      this.vy = 0
      const dt = yield
      t += dt
      landed -= dt
      const falling = this.gale > 520 && !aside
      if (falling) this.aloftV += (Math.min(15, this.gale / 110) + Math.sin(this.quiet * 9) * 2 - this.aloft) * 120 * dt - this.aloftV * 14 * dt
      else if (this.aloft > 0) this.aloftV -= G * 0.5 * dt
      if (falling || this.aloft > 0) this.aloft += this.aloftV * dt
      if (this.aloft <= 0 && this.aloftV < 0) {
        if (this.aloftV < -60) {
          this.figure.land(620)
          this.kick(5)
          landed = 0.24
        }
        this.aloft = this.aloftV = 0
      }
      if (this.lit > 0.82 && !aside) {
        // Ten seconds left. He runs for it, and gets nowhere.
        this.pose = 'run'
        this.pace = (300 + this.lit * 160) * dt
        this.face = -1
        this.look = 0
        continue
      }
      this.pose = this.aloft > 1.5 ? 'drop' : landed > 0 ? 'land' : aside ? 'peek' : this.gale < -520 ? 'duck' : 'stand'
      this.watch(dt, !aside)
      if (aside) this.face = -1
      this.greets()
    }
  }

  /** Somebody comes close: two fingers off the brow. Once, not every time. */
  private greets() {
    const { eye, home, round } = this.at
    if (!eye || this.greeted > 0 || this.pose !== 'stand' || Math.hypot(eye.x - home.x, eye.y - home.y - 26) > round * 2.4) return
    this.greeted = 45
    this.moves = 0
    this.figure.act('salute')
  }

  private *runs(to: () => number, pace = RUN): Script {
    let v = 160
    for (;;) {
      const left = to() - this.x
      const dir = left > 0 ? 1 : -1
      if (Math.abs(left) < 6) return
      this.face = dir
      this.pose = 'run'
      this.floor = this.y
      const dt = yield
      v = Math.min(pace, v + 1700 * dt)
      const by = Math.min(Math.abs(left), v * dt)
      this.x += by * dir
      this.pace = by
      this.look *= Math.exp(-dt * 10)
    }
  }

  /** From where he is to there, `up` above the higher of the two. `round` is how often he goes round on the way: below 0 backwards. */
  private *jumps(to: () => Spot, up = 30, round = 0, quick = false): Script {
    const from = { x: this.x, y: this.y }
    const goal = to()
    if (Math.abs(goal.x - from.x) > 8) this.face = goal.x > from.x ? 1 : -1
    if (!quick) {
      // Down before up.
      for (let t = 0; t < 0.085; t += yield) this.pose = 'duck'
    }
    const top = Math.max(from.y, goal.y) + up
    const v0 = Math.sqrt(2 * G * (top - from.y))
    const long = v0 / G + Math.sqrt((2 * (top - goal.y)) / G)
    this.figure.leap(up > 40 ? 1.3 : 1)
    this.kick(4)
    this.floor = null
    for (let t = 0; t < long; ) {
      const dt = yield
      t = Math.min(long, t + dt)
      const u = t / long
      const now = to()
      this.x = from.x + (now.x - from.x) * u
      this.y = from.y + v0 * t - (G * t * t) / 2 + (now.y - goal.y) * u
      this.vy = v0 - G * t
      this.look *= Math.exp(-dt * 10)
      const w = (u - 0.14) / 0.66
      if (round && w > 0 && w < 1) {
        this.pose = 'roll'
        this.turn = round * Math.PI * 2 * (w < 0.5 ? 2 * w * w : 1 - 2 * (1 - w) ** 2) || 0.001
      } else {
        this.turn = 0
        this.pose = round && w >= 1 ? 'open' : t < 0.08 ? 'push' : this.vy > 300 ? 'up' : this.vy > -220 ? 'top' : u > 0.8 ? 'brace' : 'down'
      }
    }
    this.turn = 0
    const at = to()
    this.x = at.x
    this.y = this.floor = at.y
    this.figure.land(Math.min(900, Math.abs(this.vy)))
    this.kick(Math.abs(this.vy) > 500 ? 6 : 3)
    this.vy = 0
  }

  private *lands(on: () => Spot, long = 0.16): Script {
    yield* this.stays(long, 'land', on, false)
  }

  // ------------------------------------------------------------------ his life

  /** Reduced motion: he stands where he belongs, and that is all. */
  private *poses(): Script {
    for (;;) {
      const { seat, home, aside } = this.at
      const on = seat ?? home
      this.x = on.x + (aside && !seat ? 5 : 0)
      this.y = this.floor = on.y
      this.face = -1
      this.pose = seat?.legs ? 'sit' : aside && !seat ? 'peek' : 'stand'
      yield
    }
  }

  private *lives(): Script {
    this.hidden = false
    this.cut = null
    for (;;) {
      yield* this.waits((3.5 + this.rnd() * 5) * Math.min(CALMEST, 1 + this.moves * CALMER))
      const idea = this.idea()
      if (idea) {
        this.last = idea
        this.moves++
        yield* this.does(idea)
      }
    }
  }

  private idea(): Idea | null {
    const { quiet, lit, gale } = this
    const { aside, eye, seat } = this.at
    if (seat || lit || Math.abs(gale) > 200) return null
    const can: Idea[] = []
    if (aside && quiet > QUIET.spy) can.push('spy')
    if (!aside && quiet > QUIET.flip) can.push('flip', 'gun')
    if (!aside && quiet > QUIET.rim) can.push('rim', 'rim')
    if (!aside && quiet > QUIET.lean) can.push('lean')
    if (!aside && quiet > QUIET.shot && eye && eye.x < this.x - 130 && eye.y > this.y - 40) can.push('shot')
    // Each time he stays in for longer: it is a surprise, not a show.
    if (quiet > QUIET.out && this.rested > REST_S * (1 + this.outings * 0.6)) can.push('out', 'out', 'out')
    const fresh = can.filter(i => i !== this.last || i === 'spy')
    return fresh.length ? fresh[Math.floor(this.rnd() * fresh.length) % fresh.length] : null
  }

  private does(idea: Idea): Script {
    if (idea === 'spy') return this.spies()
    if (idea === 'flip') return this.flips()
    if (idea === 'gun') return this.checks()
    if (idea === 'rim') return this.sits()
    if (idea === 'lean') return this.leans()
    if (idea === 'shot') return this.shoots()
    return this.goes()
  }

  private readonly home = () => this.at.home
  private readonly rim = () => this.at.rim

  /** Behind the edge of the screen: gone altogether, and then a good look round the corner. */
  private *spies(): Script {
    const steps = [[0.35, 26], [0.5, 26], [0.3, -13], [1.6, -13], [0.35, 5]] as const
    let from = 5
    for (const [long, to] of steps) {
      for (let t = 0; t < long; ) {
        if (!this.at.aside) return
        const u = Math.min(1, t / long)
        this.x = this.at.home.x + from + (to - from) * u * u * (3 - 2 * u)
        this.y = this.floor = this.at.home.y
        this.pose = 'peek'
        this.face = -1
        const dt = yield
        t += dt
        this.watch(dt, false)
      }
      from = to
    }
  }

  private *flips(): Script {
    yield* this.jumps(this.home, 58, -1)
    yield* this.lands(this.home)
  }

  /** Out with it, a look along it, and away again. */
  private *checks(): Script {
    this.armed = true
    yield* this.stays(1.9, 'stand', this.home, false)
    this.armed = false
  }

  /** Up on the edge of the bubble, his legs over it. If nobody comes for a while, he drops off. */
  private *sits(): Script {
    this.far = true
    yield* this.jumps(this.rim, 16)
    yield* this.lands(this.rim, 0.1)
    this.face = -1
    const gone = () => this.called && Math.abs(this.gale) > 300
    yield* this.stays(7 + this.rnd() * 5, 'sit', this.rim, false, () => gone() || this.lit > 0.5 || this.at.aside)
    // Not before he has been out once.
    while (this.quiet > QUIET.doze * (this.outings ? 1 : 3) && !this.lit) yield* this.stays(1, 'doze', this.rim, false)
    this.far = this.called = false
    yield* this.jumps(this.home, 34, 1)
    yield* this.lands(this.home)
  }

  /** Down on the ground, his back against the bubble. */
  private *leans(): Script {
    const by = () => ({ x: this.at.home.x - this.at.round - 4, y: this.at.ground })
    this.far = true
    yield* this.jumps(by, 40)
    yield* this.lands(by)
    this.face = -1
    if (!this.called) yield* this.stays(6 + this.rnd() * 4, 'lean', by, false, () => this.called || this.lit > 0 || this.at.aside)
    this.far = this.called = false
    yield* this.jumps(this.home, 30, 1)
    yield* this.lands(this.home)
  }

  /** The pointer has been lying there for a while. */
  private *shoots(): Script {
    this.far = true
    yield* this.jumps(this.rim, 16)
    yield* this.lands(this.rim, 0.12)
    const { eye } = this.at
    if (eye && !this.called) {
      this.face = eye.x > this.x ? 1 : -1
      this.armed = true
      const aim = () => Math.max(-0.35, Math.min(1.25, Math.atan2(eye.y - this.y - 48, Math.abs(eye.x - this.x))))
      yield* this.stays(0.7, 'stand', this.rim, false, () => this.called)
      if (!this.called) {
        this.look = aim() * 0.8
        this.figure.sight = aim()
        this.figure.heft = 0.8
        this.figure.act('aim')
        this.shotAgo = 0
        this.ears.shot(eye)
        yield* this.stays(0.9, 'stand', this.rim, false)
      }
      this.figure.sight = 0
      this.armed = false
    }
    this.far = this.called = false
    yield* this.jumps(this.home, 30)
    yield* this.lands(this.home)
  }

  /** Out onto the page: up on something, or once round the screen. */
  private *goes(): Script {
    this.far = true
    this.rested = 0
    this.outings++
    const perch = this.ears.perch()
    const ground = () => this.at.ground
    yield* this.jumps(() => ({ x: this.at.home.x - this.at.round - 46, y: ground() }), 36)
    if (perch) yield* this.visits(perch, ground)
    else {
      // Out on the left, and back in on the right.
      const { wide } = this.at
      yield* this.runs(() => -wide - 70, RUN * 1.15)
      this.x = 74
      this.figure.rest()
      yield* this.runs(() => this.at.home.x + 40)
    }
    this.far = this.called = false
    yield* this.jumps(this.home, 26, perch ? 0 : 1)
    yield* this.lands(this.home)
  }

  private *visits(perch: Perch, ground: () => number): Script {
    const seat = () => perch
    // Far enough away to be a jump and not a lift.
    const off = Math.min(150, 70 + (perch.y - ground()) * 0.3)
    yield* this.runs(() => perch.x + off)
    if (!this.called) {
      yield* this.jumps(seat, 30, perch.y - ground() > 130 ? 1 : 0)
      yield* this.lands(seat, 0.12)
      this.face = perch.side
      yield* this.stays(9 + this.rnd() * 6, 'sit', seat, false, () => this.called || this.lit > 0 || perch.gone)
      yield* this.jumps(() => ({ x: Math.min(perch.x + off, this.at.home.x - this.at.round - 60), y: ground() }), 14, 1)
      // It goes on into a roll.
      const from = this.x
      for (let t = 0; t < 0.3; ) {
        this.pose = 'roll'
        this.face = 1
        const dt = yield
        t += dt
        this.turn = (Math.min(1, t / 0.3) * Math.PI * 2) || 0.001
        this.x = from + (t / 0.3) * 60
      }
      this.turn = 0
    }
    yield* this.runs(() => this.at.home.x - this.at.round - 34)
  }

  /** Paid: over the top, twice. */
  private *cheers(): Script {
    yield* this.jumps(this.home, 96, -2)
    yield* this.lands(this.home, 0.2)
    yield* this.jumps(this.home, 44, 1)
    yield* this.lands(this.home)
    this.figure.act('salute')
    yield* this.waits(2)
  }

  /** Nobody was: he sits down and looks at his shoes. */
  private *slumps(): Script {
    yield* this.jumps(this.rim, 12)
    yield* this.lands(this.rim, 0.1)
    this.face = -1
    yield* this.stays(5, 'doze', this.rim, false)
    yield* this.jumps(this.home, 20)
    yield* this.lands(this.home)
  }

  // ---------------------------------------------------------------- the window

  /** Dropped in from above, onto his feet. */
  private *arrives(): Script {
    this.hidden = false
    this.cut = null
    this.figure.rest()
    const high = 150
    let v = 0
    for (let up = high; up > 0; ) {
      const { home } = this.at
      this.x = home.x
      this.y = home.y + up
      this.vy = -v
      this.floor = null
      this.face = -1
      this.pose = up > 40 ? 'drop' : 'brace'
      const dt = yield
      v += G * 0.8 * dt
      up -= v * dt
    }
    this.y = this.floor = this.at.home.y
    this.vy = 0
    this.figure.land(v)
    this.kick(6)
    yield* this.lands(this.home, 0.2)
  }

  private readonly seat = (): Spot => this.at.seat ?? this.at.home

  private *takesSeat(): Script {
    yield* this.jumps(this.seat, 34, 1, true)
    yield* this.sitsOn()
  }

  private *sitsOn(): Script {
    yield* this.lands(this.seat, 0.1)
    this.face = -1
    for (;;) yield* this.stays(1, this.at.seat?.legs === false ? 'stand' : 'sit', this.seat, this.at.seat?.legs === false)
  }

  /** Up, and in over the edge, head first. */
  private *dives(): Script {
    const seat = this.at.seat
    if (seat && !this.hidden) {
      this.face = 1
      const [x, y] = [this.x, this.y]
      this.cut = seat.y
      this.figure.leap(1.3)
      this.floor = null
      const v0 = 560
      // All the way in: the edge hides what is behind it.
      for (let t = 0; this.y > this.seat().y - 92; ) {
        const dt = yield
        t += dt
        this.x = x + t * 190
        this.y = y + v0 * t - (G * t * t) / 2
        this.vy = v0 - G * t
        this.pose = this.vy > 120 ? 'up' : 'dive'
      }
    }
    this.hidden = true
    for (;;) yield
  }

  /** A run that waits: out he comes, back onto the edge. */
  private *climbsOut(): Script {
    const seat = this.seat()
    this.hidden = false
    this.cut = seat.y
    this.figure.rest()
    this.x = seat.x + 34
    this.y = seat.y - 62
    this.floor = null
    yield* this.jumps(this.seat, 26, 0, true)
    this.cut = null
    yield* this.sitsOn()
  }
}
