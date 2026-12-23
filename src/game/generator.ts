import { Rng } from '@/demo/rng'
import * as T from './tune'
import type { Block, BlockKind, Candle, CandleKind, Course, Hint, Item, PhaseId, PhaseMark, PowerKind, Skin } from './types'
import { OPENINGS, PHASES, RED_LABELS, SIGNS, WALL_LABELS, type PhaseDef } from './words'

/**
 * Lays the course, a pattern at a time, for ever. Lengths are worked out in
 * seconds at the speed the runner will have there, so a stretch asks the same
 * of the hands at every speed; what speeds up is how soon the next one comes.
 * generator.test.ts plays long courses to prove that each can be passed.
 */

const BODY_H = [104, 200] as const
/** Between two candles: enough to see, too little to fall through. */
const SEAM = 6
/** How far a level stretch strays from level. Nobody trips over this. */
const WOBBLE = 5.5

export interface CourseOptions {
  seed: number
  /** Teach the moves first. */
  lesson?: boolean
  /** Behind the title: nothing that hangs from the sky or climbs into the words. */
  low?: boolean
  /** For the tests: a fixed speed, and how hard it is from the start. */
  speed?: (x: number) => number
  hardness?: (x: number) => number
}

type PatternId =
  | 'hop' | 'hops' | 'duck' | 'ducks' | 'hopduck' | 'duckhop' | 'tangle' | 'gap' | 'gaps' | 'islands' | 'step' | 'stairs' | 'wall' | 'chimney' | 'swing' | 'swings'
  | 'reds' | 'support' | 'green' | 'greenjump' | 'god' | 'rug' | 'rugs' | 'drop' | 'strikes' | 'stoploss' | 'fork' | 'plunge' | 'bounce' | 'routes' | 'pump'
  | 'orders' | 'charge' | 'planes' | 'brawl' | 'above' | 'steps' | 'kegs' | 'press' | 'airdrop' | 'ramp' | 'tower'

/** How hard it must have got before a pattern turns up. */
const FROM: Record<PatternId, number> = {
  hop: 0, duck: 0, gap: 0, step: 0, green: 0, hops: 0.04, hopduck: 0.08, reds: 0.03, duckhop: 0.1, gaps: 0.08, wall: 0.06, rug: 0.08, drop: 0.05, swing: 0.1, god: 0.08, stairs: 0.1, fork: 0.06,
  ducks: 0.14, stoploss: 0.16, strikes: 0.14, support: 0.12, islands: 0.2, chimney: 0.22, tangle: 0.3, rugs: 0.26, greenjump: 0.3, swings: 0.34,
  plunge: 0.06, bounce: 0, routes: 0.05, pump: 0.05, orders: 0, charge: 0.03, planes: 0.02, brawl: 0.1, above: 0.1, steps: 0.12, kegs: 0.12, press: 0.1, airdrop: 0.03, ramp: 0.03, tower: 0.03,
}

const MIX: Record<PhaseId, Partial<Record<PatternId, number>>> = {
  open: { ramp: 1, hop: 3, duck: 3, gap: 3, step: 2, green: 1, reds: 1, fork: 1, god: 1, orders: 3, charge: 2, planes: 2, brawl: 2 },
  night: { ramp: 1, steps: 1, duck: 4, hop: 2, gaps: 2, gap: 2, drop: 2, reds: 1, god: 1, planes: 3, charge: 2, brawl: 2 },
  weekend: { ramp: 1, above: 1, green: 3, step: 3, gap: 2, hop: 3, wall: 1, fork: 2, god: 1, orders: 3, planes: 2, brawl: 2 },
  crab: { kegs: 2, hops: 3, hopduck: 3, duckhop: 3, ducks: 2, tangle: 3, stoploss: 2, hop: 1, duck: 1, gap: 1, fork: 1, god: 1, orders: 4, brawl: 3 },
  bull: { ramp: 4, above: 3, pump: 5, green: 2, god: 2.5, orders: 3, brawl: 2, step: 1, stairs: 3, wall: 3, greenjump: 4, chimney: 2, gap: 1, fork: 1, hop: 1 },
  crash: { plunge: 1, drop: 1 },
  bear: { kegs: 3, reds: 4, drop: 4, support: 3, gaps: 2, hop: 1, duck: 1, swing: 1, god: 1, charge: 7, brawl: 3 },
  chop: { above: 2, kegs: 3, strikes: 4, wall: 2, chimney: 2, islands: 2, drop: 1, green: 1, tangle: 1, duckhop: 1, god: 1.5, greenjump: 2, orders: 3, planes: 2, brawl: 2 },
  rug: { steps: 3, rug: 4, rugs: 4, reds: 2, support: 1, gap: 1, hop: 1, fork: 1, god: 1, planes: 5, brawl: 2 },
  thin: { gaps: 3, islands: 4, swing: 4, swings: 3, gap: 1, chimney: 1, god: 1, planes: 2, brawl: 1 },
  bots: { steps: 3, duck: 2, ducks: 3, hopduck: 3, duckhop: 2, tangle: 2, stoploss: 1, gap: 1, god: 1, planes: 5, brawl: 3 },
  margin: { press: 1 },
  euphoria: { ramp: 6, pump: 5, god: 4, green: 3, greenjump: 3, stairs: 2, step: 1, gap: 1, orders: 1 },
}

/** What tends to follow what. Anything not named is as likely as the rest; a bull run mostly ends one way. */
const NEXT: Partial<Record<PhaseId, Partial<Record<PhaseId, number>>>> = {
  bull: { crash: 9, chop: 1.5 },
  crash: { crab: 2, thin: 2, bull: 3, euphoria: 1.5, bear: 0.6 },
  bear: { bull: 6, bear: 0 },
  crab: { bull: 2.5, chop: 2 },
  euphoria: { crash: 2.5, crab: 2 },
}
/** Over how many units one pace becomes the next. */
const EASE = 420

/** The speed anywhere on a course: ever faster, times the pace of the stretch. The faster it is already, the less a stretch adds. */
export function pacing(phases: readonly PhaseMark[]): (x: number) => number {
  let i = 0
  return x => {
    while (i < phases.length - 1 && phases[i + 1].x <= x) i++
    while (i > 0 && phases[i].x > x) i--
    const now = phases[i]
    if (!now) return T.speedAt(x)
    const u = i > 0 ? Math.min(1, (x - now.x) / EASE) : 1
    const pace = i > 0 ? phases[i - 1].pace + (now.pace - phases[i - 1].pace) * u * u * (3 - 2 * u) : now.pace
    const v = T.speedAt(x)
    return v * (1 + (pace - 1) * (pace > 1 ? 1 - (0.55 * (v - T.SPEED_MIN)) / (T.SPEED_MAX - T.SPEED_MIN) : 1))
  }
}

const LOW: readonly PatternId[] = ['hop', 'hops', 'gap', 'gaps', 'islands', 'step', 'reds', 'support', 'rug', 'rugs', 'orders', 'orders']

export class CourseMaker {
  readonly course: Course
  private readonly tame: boolean
  private readonly rng: Rng
  private readonly hardness: (x: number) => number
  /** Where the next candle goes, and how high the last one stands. */
  private x = 0
  private top = 0
  private count = 0
  private ids = 0
  private phase: PhaseDef = OPENINGS[0]
  private phaseEnds = 0
  /** Which stretch is sure to be the euphoric one: the one before the margin call, or the one after. */
  private readonly highAt: number
  /** Patterns until the next airdrop, and how many there have been. */
  private toDrop = 6
  private packs = 0
  /** Seconds of course laid so far, and when the great stick is next due. */
  private clock = 0
  private towerAt = Infinity
  /** The chart has just gone up to here: what follows is printed green, until something else happens. */
  private glad = false
  /** Patterns that must come next, in this order. */
  private script: PatternId[] = []
  /** Patterns until the road next splits in two. */
  private toRoutes = 7
  private recent: PatternId[] = []
  private toPower = 4
  private toSign = 2
  /** Where this pattern's pieces start in each list. */
  private mark = { candles: 0, blocks: 0, items: 0, ropes: 0 }

  constructor(options: CourseOptions) {
    this.rng = new Rng(options.seed)
    this.tame = options.low ?? false
    this.hardness = options.hardness ?? T.hardAt
    const phases: PhaseMark[] = []
    this.course = { candles: [], blocks: [], ropes: [], items: [], signs: [], roofs: [], phases, speed: options.speed ?? pacing(phases) }
    this.phase = options.lesson ? OPENINGS[0] : this.rng.pick(OPENINGS)
    phases.push({ ...this.phase, x: 0 })
    this.phaseEnds = 4200
    this.toRoutes = this.rng.pick([5, 6, 7])
    this.highAt = this.rng.pick([1, 3])
    this.towerAt = this.rng.between(44, 62)
    this.flat(620)
    if (options.lesson) this.lesson()
    else if (!this.tame) this.script = [this.rng.pick(['hop', 'duck', 'gap', 'green'] as const), this.rng.pick(['orders', 'charge', 'planes'] as const)]
    this.finish()
  }

  /** Lays patterns until the course reaches at least this far. */
  extend(to: number): void {
    while (this.x < to) {
      this.turnPhase()
      const id = this.choose()
      this.lay(id)
    }
  }

  /** For the tests: one named pattern, then a rest. */
  lay(id: PatternId): void {
    const { x, v } = this
    this.recent = [id, ...this.recent].slice(0, 3)
    this.glad = false
    this[id]()
    this.rest()
    this.finish()
    this.clock += (this.x - x) / v
  }

  static readonly patterns = Object.keys(FROM) as PatternId[]

  get end(): number {
    return this.x
  }

  // ---------------------------------------------------------------- choosing

  private get v() {
    return this.course.speed(this.x)
  }
  private get d() {
    return Math.min(1, this.hardness(this.x))
  }

  private turnPhase() {
    if (this.x < this.phaseEnds || this.script.length > 0) return
    const nth = this.course.phases.length
    const likely = NEXT[this.phase.id] ?? {}
    // Out of the blue a crash is rare.
    const odds = PHASES.map(p => (p.id === this.phase.id || (p.id === 'chop' && this.d < 0.12) || ((p.id === 'margin' || p.id === 'euphoria') && nth < 3) || (p.id === 'euphoria' && nth + 1 === this.highAt) ? 0 : likely[p.id] ?? (p.id === 'crash' ? 0.35 : p.id === 'bull' ? 3 : p.id === 'euphoria' ? 1.6 : p.id === 'bear' ? 0.8 : 1)))
    let at = this.rng.next() * odds.reduce((a, b) => a + b, 0)
    this.phase = PHASES[odds.findIndex(w => w > 0 && (at -= w) <= 0)] ?? PHASES[0]
    // Everybody who gets this far sees it once. After that it comes when it comes.
    const sure = this.tame ? null : nth === 2 ? 'margin' : nth === this.highAt ? 'euphoria' : null
    if (sure) this.phase = PHASES.find(p => p.id === sure)!
    if (this.phase.id === 'euphoria') return this.needle()
    this.course.phases.push({ ...this.phase, x: this.x + 60 })
    if (this.phase.id === 'crash') {
      // It is over as fast as it came, and then it bounces. Once.
      this.script = ['plunge', this.rng.pick(['drop', 'plunge'] as const), 'plunge', 'bounce']
      this.phaseEnds = 0
    } else if (this.phase.id === 'margin') {
      this.script = ['press']
      this.phaseEnds = 0
    } else this.phaseEnds = this.x + this.v * this.rng.between(12, 18)
    this.ground(0.6)
  }

  /** Euphoria. The needle is right in the way: nobody decides to be euphoric. The sheet turns green where it goes in, and is over about when it wears off: the runner is quicker than the road says. */
  private needle() {
    this.ground(0.6)
    const x = this.flat(0.5 * this.v) + 0.2 * this.v
    this.course.items.push({ id: 0, x, y: this.top + 36, kind: 'euphoria' })
    this.phaseEnds = x + this.v * this.rng.between(T.HIGH_S + 0.4, T.HIGH_S + 1.6)
    this.course.phases.push({ ...this.phase, x })
  }

  private choose(): PatternId {
    if (this.tame) return this.rng.pick(LOW.filter(id => FROM[id] <= this.d + 0.1 && id !== this.recent[0]))
    const next = this.script.shift()
    if (next) return next
    if (--this.toRoutes <= 0 && this.d >= FROM.routes) {
      this.toRoutes = this.rng.pick([9, 10, 11, 12])
      return 'routes'
    }
    if (--this.toDrop <= 0 && this.d >= FROM.airdrop && this.phase.id !== 'crash') {
      this.toDrop = this.rng.pick([9, 10, 11, 12])
      return 'airdrop'
    }
    // Once in a minute or so, and never on top of another occasion.
    if (this.clock >= this.towerAt && this.d >= FROM.tower && this.phase.id !== 'crash' && this.phase.id !== 'euphoria') {
      this.towerAt = this.clock + this.rng.between(62, 84)
      this.toDrop = Math.max(this.toDrop, 3)
      return 'tower'
    }
    const pool = (Object.entries(MIX[this.phase.id]) as [PatternId, number][]).filter(([id]) => FROM[id] <= this.d && id !== this.recent[0])
    const weigh = ([id, w]: [PatternId, number]) => w * (this.recent.includes(id) ? 0.35 : 1)
    let at = this.rng.next() * pool.reduce((sum, p) => sum + weigh(p), 0)
    for (const p of pool) if ((at -= weigh(p)) <= 0) return p[0]
    return 'hop'
  }

  // ------------------------------------------------------------ laying things

  private candle(w: number, rise = 0, kind: CandleKind = 'solid', extra: Partial<Candle> = {}): Candle {
    this.top += rise
    const { rng } = this
    const c: Candle = {
      id: 0, x: this.x, w, top: this.top, bottom: this.top - rng.between(...BODY_H), kind, role: 'road', n: this.count++, lift: 0, to: null, label: null,
      ...(kind === 'solid' && this.phase.id !== 'euphoria' && (this.glad || this.phase.id === 'bull') && { glad: true }), ...extra,
    }
    this.course.candles.push(c)
    this.x += w + SEAM
    return c
  }

  private hang(x: number, w: number, bottom: number, role: 'hang' | 'ledge' = 'hang', top = bottom + 900, label: string | null = null, above = false) {
    this.course.candles.push({ id: 0, x, w, top, bottom, kind: 'solid', role, n: -1, lift: 0, to: null, label, ...(above && { above }) })
  }

  /** Easy running for so long, wandering up and down like a chart does. */
  private ground(seconds: number, slope = this.slope()) {
    const to = this.x + seconds * this.v
    while (this.x < to) this.candle(this.rng.between(44, 72), Math.max(-16, Math.min(16, this.rng.between(-14, 14) + slope)))
  }

  /** Running for so many units that is level to the feet, but uneven to look at. Hurdles and low bars only stand on this. */
  private flat(units: number): number {
    const { rng, x: from, top } = this
    const n = Math.max(1, Math.round(units / 60))
    const shares = Array.from({ length: n }, () => rng.between(0.78, 1.22))
    const whole = shares.reduce((a, b) => a + b, 0)
    shares.forEach((share, i) => {
      this.top = top
      this.candle(((units - SEAM * n) * share) / whole, i > 0 && i < n - 1 ? rng.between(-WOBBLE, WOBBLE) : 0)
    })
    this.top = top
    return from
  }

  /** The lowest and highest top of the road between two places. */
  private under(x: number, w: number): [low: number, high: number] {
    let [low, high] = [Infinity, -Infinity]
    const { candles } = this.course
    for (let i = candles.length - 1; i >= this.mark.candles; i--) {
      const c = candles[i]
      if (c.role !== 'road' || c.x > x + w || c.x + c.w < x) continue
      ;[low, high] = [Math.min(low, c.top), Math.max(high, c.top)]
    }
    return low === Infinity ? [this.top, this.top] : [low, high]
  }

  private slope() {
    return this.phase.id === 'bull' ? 8 : this.phase.id === 'euphoria' ? 12 : this.phase.id === 'bear' ? -8 : this.phase.id === 'crash' ? -12 : this.glad ? 7 : 4
  }

  private rest() {
    // In a crash there is no time to catch a breath.
    this.ground((0.66 - 0.4 * this.d) * this.rng.between(0.85, 1.35) * (this.phase.id === 'crash' ? 0.5 : 1))
    if (--this.toPower <= 0) this.power()
    else if (--this.toSign <= 0) {
      this.toSign = this.rng.pick([1, 2, 2, 3])
      this.board(this.rng.pick(SIGNS))
    }
  }

  private block(kind: BlockKind, skin: Skin, x: number, w: number, y: number, h: number): Block {
    const b = { id: 0, x, w, y, h, kind, skin }
    this.course.blocks.push(b)
    return b
  }

  private low(x: number, skin: Skin = this.rng.pick(['wick', 'wick', 'wick', 'trap', 'gas', 'fud'] as const)) {
    const [w, h] = skin === 'trap' ? [40, 26] : skin === 'gas' ? [28, 38] : skin === 'fud' ? [38, 38] : [12, 44]
    const [low, high] = this.under(x, w)
    this.block('low', skin, x, w, low, h + high - low)
  }

  private high(x: number, w: number, skin?: Skin) {
    const as = skin ?? (this.phase.id === 'bots' ? 'sandwich' : this.rng.pick(['wick', 'wick', 'resistance', 'sandwich'] as const))
    this.block('high', as, x, w, this.under(x, w)[1] + 33, as === 'sandwich' ? 96 : as === 'resistance' ? 64 : 900)
  }

  private dot(x: number, y: number) {
    this.course.items.push({ id: 0, x, y, kind: 'dot' })
  }

  /** What makes the hard way worth it. */
  private bar(x: number, y: number) {
    this.course.items.push({ id: 0, x, y, kind: 'bar' })
  }

  /** Dots along the path a full jump from (x, y) takes. */
  private arc(x: number, y: number, n = 5, vy: number = T.JUMP_V, from = 0.12, to = 0.6) {
    for (let i = 0; i < n; i++) {
      const t = from + ((to - from) * i) / Math.max(1, n - 1)
      const up = vy / T.RISE_G
      const dy = t < up ? vy * t - (T.RISE_G * t * t) / 2 : (vy * vy) / 2 / T.RISE_G - (T.FALL_G * (t - up) * (t - up)) / 2
      this.dot(x + t * this.v, y + dy + 26)
    }
  }

  private row(x: number, y: number, n: number, gap = 34) {
    for (let i = 0; i < n; i++) this.dot(x + i * gap, y)
  }

  private board(text: string, hint: Hint | null = null, x = this.x - 90) {
    this.course.signs.push({ x, y: this.top, text, hint })
  }

  /** So much higher all at once, and glad about it. */
  private up(by: number) {
    this.top += by
    this.glad = true
  }

  /** Something to help, or not, up at the height of an easy jump. */
  private power(kind?: PowerKind) {
    const { rng } = this
    this.toPower = rng.pick([3, 4, 5])
    const from = this.flat(0.5 * this.v)
    const as = kind ?? rng.pick<PowerKind>(['diamond', 'cat', 'cat', 'leverage', 'leverage', 'copium', 'copium', 'wallet', 'pistol', 'shotgun', 'shotgun', 'launcher', 'laser', 'hammer'])
    const arms = as === 'pistol' || as === 'shotgun' || as === 'launcher' || as === 'laser' || as === 'hammer'
    this.course.items.push({ id: 0, x: from + 0.3 * this.v, y: this.top + (as === 'leverage' ? 150 : arms ? 60 : 112), kind: as, drop: arms || rng.chance(0.4) })
    this.flat(0.35 * this.v)
  }

  /** Puts what was just laid in order and numbers it, left to right. */
  private finish() {
    const { course, mark } = this
    const tidy = <P extends { id: number; x: number }>(list: P[], from: number) => {
      const tail = list.splice(from).sort((a, b) => a.x - b.x)
      for (const p of tail) {
        p.id = ++this.ids
        list.push(p)
      }
      return list.length
    }
    mark.candles = tidy(course.candles, mark.candles)
    mark.blocks = tidy(course.blocks, mark.blocks)
    mark.items = tidy(course.items as Item[], mark.items)
    mark.ropes = tidy(course.ropes, mark.ropes)
  }

  // ---------------------------------------------------------------- patterns

  private hop() {
    const x = this.flat(0.8 * this.v)
    this.low(x + 0.42 * this.v)
    if (this.rng.chance(0.4)) this.arc(x + 0.12 * this.v, this.top)
  }

  private hops() {
    const n = this.d > 0.45 && this.rng.chance(0.5) ? 3 : 2
    const beat = this.rng.between(0.66, 0.84) + (1 - this.d) * 0.1
    const x = this.flat((0.7 + beat * (n - 1)) * this.v)
    for (let i = 0; i < n; i++) this.low(x + (0.35 + i * beat) * this.v, i === 0 ? undefined : 'wick')
  }

  private duck() {
    const x = this.flat(0.85 * this.v)
    const w = this.rng.between(24, 0.16 * this.v)
    this.high(x + 0.36 * this.v, w)
    this.row(x + 0.36 * this.v - 30, this.top + 14, 3)
  }

  private ducks() {
    const n = this.d > 0.5 && this.rng.chance(0.4) ? 3 : 2
    const beat = this.rng.between(0.5, 0.72)
    const x = this.flat((0.75 + beat * (n - 1)) * this.v)
    for (let i = 0; i < n; i++) this.high(x + (0.34 + i * beat) * this.v, this.rng.between(22, 0.12 * this.v))
  }

  private hopduck() {
    const beat = this.rng.between(0.62, 0.8) + (1 - this.d) * 0.12
    const x = this.flat((0.85 + beat) * this.v)
    this.low(x + 0.36 * this.v)
    this.high(x + (0.36 + beat) * this.v, this.rng.between(22, 0.12 * this.v))
  }

  private duckhop() {
    const beat = this.rng.between(0.46, 0.66) + (1 - this.d) * 0.14
    const x = this.flat((0.8 + beat) * this.v)
    const w = this.rng.between(22, 0.1 * this.v)
    this.high(x + 0.34 * this.v, w)
    this.low(x + (0.34 + beat) * this.v + w)
  }

  /** Low, high, low, or the other way round. */
  private tangle() {
    const start = this.rng.chance(0.5)
    const n = this.d > 0.6 ? 4 : 3
    const beat = this.rng.between(0.62, 0.74) + (1 - this.d) * 0.1
    const x = this.flat((0.75 + beat * (n - 1)) * this.v)
    for (let i = 0; i < n; i++) {
      const at = x + (0.36 + i * beat) * this.v
      if ((i % 2 === 0) === start) this.low(at, 'wick')
      else this.high(at, 24)
    }
  }

  /** Wicks that stab out of nowhere just ahead: up out of the candle, or down out of the sky. */
  private strikes() {
    const n = this.d > 0.5 ? 3 : 2
    const beat = this.rng.between(0.7, 0.86)
    const x = this.flat((0.8 + beat * (n - 1)) * this.v)
    for (let i = 0; i < n; i++) {
      const at = x + (0.4 + i * beat) * this.v
      if (this.rng.chance(0.5)) this.block('low', 'strike', at, 14, this.under(at, 14)[0], 48)
      else this.block('high', 'strike', at, 16, this.under(at, 16)[1] + 33, 900)
    }
  }

  /** A hurdle with a stop loss floating over it: hop low, vault it, but don't jump for all you're worth. */
  private stoploss() {
    const x = this.flat(1.75 * this.v)
    const at = x + 0.42 * this.v
    this.low(at, 'wick')
    this.block('stop', 'stop', at - 22, 56, this.top + 142, 56)
    if (this.rng.chance(0.5)) this.course.items.push({ id: 0, x: at + 6, y: this.top + 246, kind: 'leverage' })
    else this.bar(at + 6, this.top + 236)
  }

  /** Something that comes at the runner, and reaches them when they get to `at`. */
  private rushing(kind: BlockKind, skin: Skin, at: number, w: number, y: number, h: number) {
    const k = 0.44 - 0.2 * this.d
    const from = 1.6 * this.v
    this.block(kind, skin, at + (k * from) / (1 + k), w, y, h).rush = { k, from }
  }
  /** How far beyond where it is met something rushing starts from, in seconds. */
  private get run() {
    const k = 0.44 - 0.2 * this.d
    return (1.6 * k) / (1 + k)
  }

  /** Orders to sell, stacked up on the road. Too tall to hop: jump it properly, or blow it up. */
  private orders() {
    const two = this.d > 0.3 && this.rng.chance(0.5)
    const x = this.flat((two ? 2.05 : 1.15) * this.v)
    for (const at of two ? [0.5, 1.42] : [0.5]) {
      this.pile(x + at * this.v)
      this.arc(x + (at - 0.36) * this.v, this.top, 3, T.JUMP_V, 0.24, 0.5)
    }
  }
  private pile(x: number) {
    const [low, high] = this.under(x, 34)
    this.block('low', 'orders', x, 34, low, 90 + high - low)
  }

  /** A bear, coming the other way. */
  private charge() {
    const n = this.d > 0.5 && this.rng.chance(0.4) ? 3 : this.d > 0.12 && this.rng.chance(0.6) ? 2 : 1
    const beat = this.rng.between(0.74, 0.92) + (1 - this.d) * 0.14
    const x = this.flat((0.75 + beat * (n - 1) + this.run) * this.v)
    for (let i = 0; i < n; i++) {
      const at = x + (0.62 + i * beat) * this.v
      this.rushing('low', 'bear', at, 62, this.under(at - 60, 200)[0], 42)
    }
  }

  /** Paper hands throwing planes. Most fly at head height. */
  private planes() {
    const n = this.d > 0.45 ? 4 : this.d > 0.12 ? 3 : 2
    const beat = this.rng.between(0.52, 0.66) + (1 - this.d) * 0.12
    const x = this.flat((0.8 + beat * (n - 1) + this.run) * this.v)
    for (let i = 0; i < n; i++) {
      const at = x + (0.62 + i * beat) * this.v
      // One in a while goes over, and only bothers whoever jumps.
      this.rushing('high', 'plane', at, 40, this.under(at - 60, 200)[1] + (n > 2 && i === 1 && this.rng.chance(0.5) ? 128 : 36), 22)
    }
  }

  /** Something to fight with, and a road full of things to use it on. */
  private brawl() {
    const { rng } = this
    const n = this.d > 0.5 ? 6 : this.d > 0.25 ? 5 : 4
    const what: ('orders' | 'bear' | 'plane' | 'crate')[] = []
    for (let i = 0; i < n; i++) what.push(rng.pick((['orders', 'bear', 'plane', 'crate'] as const).filter(w => w !== what[i - 1])))
    const after = { orders: 0.92, bear: 0.8, plane: 0.7, crate: 0.78 }
    const slack = (1 - this.d) * 0.12
    const all = what.reduce((sum, w) => sum + after[w] + slack, 0)
    const x = this.flat((1.05 + all + this.run) * this.v)
    this.course.items.push({ id: 0, x: x + 0.32 * this.v, y: this.top + 60, kind: rng.pick<PowerKind>(['launcher', 'launcher', 'laser', 'hammer', 'hammer', 'wallet']), drop: true })
    let at = x + 0.95 * this.v
    for (const w of what) {
      if (w === 'orders') this.pile(at)
      else if (w === 'crate') this.low(at, rng.pick(['fud', 'gas'] as const))
      else if (w === 'bear') this.rushing('low', 'bear', at, 62, this.under(at - 60, 200)[0], 42)
      else this.rushing('high', 'plane', at, 40, this.under(at - 60, 200)[1] + 36, 22)
      at += (after[w] + slack) * this.v
    }
    this.toPower = Math.max(this.toPower, 3)
  }

  /** A gap this many seconds wide, with the way over it marked. */
  private leap(seconds: number, rise = 0) {
    this.arc(this.x - 0.07 * this.v, this.top)
    this.x += seconds * this.v
    this.top += rise
  }

  private gap() {
    this.flat(0.36 * this.v)
    this.leap(this.rng.between(0.32, 0.42 + 0.1 * this.d), this.rng.between(-20, 40))
    this.flat(0.4 * this.v)
  }

  private gaps() {
    this.flat(0.34 * this.v)
    const n = this.d > 0.4 ? 3 : 2
    for (let i = 0; i < n; i++) {
      this.leap(this.rng.between(0.34, 0.42 + 0.08 * this.d), this.rng.between(-40, 34))
      this.flat(this.rng.between(0.46, 0.58) * this.v)
    }
  }

  /**
   * Single candles with nothing between them. A gap and the candle after it come to more than a held jump, or a good
   * one would fly over the lot.
   */
  private islands() {
    this.flat(0.34 * this.v)
    const n = this.d > 0.5 && this.rng.chance(0.5) ? 4 : 3
    for (let i = 0; i < n; i++) {
      this.leap(this.rng.between(0.36, 0.42))
      this.candle((this.rng.between(0.48, 0.54) - 0.06 * this.d) * this.v, this.rng.between(-44, 24))
    }
    this.leap(0.3, -10)
    this.flat(0.42 * this.v)
  }

  private step() {
    this.flat(0.45 * this.v)
    this.up(this.rng.between(62, 112))
    this.flat(0.5 * this.v)
  }

  private stairs() {
    this.flat(0.4 * this.v)
    const n = this.rng.pick([2, 3, 3])
    for (let i = 0; i < n; i++) {
      this.up(this.rng.between(56, 96))
      this.flat(this.rng.between(0.5, 0.62) * this.v)
    }
  }

  /** Too high to jump: up it, and kick off it. The tallest are for when the chart still leaves time to climb them. */
  private wall() {
    const tall = this.d > 0.4 && this.v < 640 && this.rng.chance(0.45)
    this.face(tall ? this.rng.between(310, 330) : this.rng.between(236, 300))
  }

  private face(h: number) {
    this.flat(0.62 * this.v)
    const base = this.top
    for (let i = 0; i < 3; i++) this.dot(this.x - 24, base + 118 + (i * (h - 90)) / 3)
    this.top += h
    this.candle(92, 0, 'solid', { bottom: base - this.rng.between(90, 170), label: this.rng.pick(WALL_LABELS), glad: false })
    // Through the resistance, and now it is support.
    this.glad = true
    this.flat(0.62 * this.v)
  }

  /** A wall with planks hung over the top of it. A clean kick goes up there, a late one underneath. */
  private above() {
    const { rng, v } = this
    const h = rng.between(236, 262)
    this.flat(0.62 * v)
    const base = this.top
    this.top += h
    const c = this.candle(92, 0, 'solid', { bottom: base - 120, label: 'RESISTANCE' })
    const [lip, from, long] = [this.top, c.x + 0.24 * v, 1.5 * v]
    this.flat(0.24 * v + long - 92)
    const n = Math.round(long / 96)
    for (let k = 0; k < n; k++) this.hang(from + (k * long) / n, long / n - SEAM, lip + 82, 'ledge', lip + 116, null, true)
    this.block('high', 'wick', from + 0.7 * v, 18, lip + 33, 49)
    for (const at of [0.5, 0.85, 1.2]) this.bar(from + at * v, lip + 116 + 40)
    this.top -= 80
    this.flat(0.9 * v)
  }

  /** A long hole with a road at the bottom, and three planes to cross it on. */
  private steps() {
    const { v } = this
    const beat = 0.6
    this.flat(0.5 * v)
    const [edge, base, k] = [this.x, this.top, 0.24]
    this.top -= 96
    this.flat((0.5 + 3 * beat) * v)
    this.top = base - 60
    this.flat(0.8 * v)
    for (let i = 0; i < 3; i++) {
      const from = 1.6 * v
      this.block('high', 'plane', edge + (0.56 + i * beat) * v + (k * from) / (1 + k), 40, base + 14, 22).rush = { k, from }
    }
  }

  /** Three kegs on one fuse, and a bear who gets to the middle one when the runner would. */
  private kegs() {
    const beat = 0.72 + (1 - this.d) * 0.1
    const x = this.flat((0.9 + 2 * beat + this.run) * this.v)
    const chain = ++this.ids
    for (let i = 0; i < 3; i++) {
      const at = x + (0.55 + i * beat) * this.v
      this.block('low', 'keg', at, 28, this.under(at, 28)[0], 38).chain = chain
    }
    this.rushing('low', 'bear', x + (0.55 + beat) * this.v - 17, 62, this.under(x + (0.55 + beat) * this.v - 60, 200)[0], 42)
  }

  /** The set piece: the roof comes down five times, and takes one way of moving away each time. */
  private press() {
    const { v } = this
    const beat = 1.45 - 0.2 * this.d
    this.flat(0.4 * v)
    const [x0, base] = [this.x, this.top]
    const at = (i: number, s: number) => x0 + (i * beat + s) * v
    // Two holes in the road: one for a jump, one for a tap.
    this.flat((beat * 0.78) * v)
    this.x += 0.32 * v
    this.top = base
    const from = this.x
    this.flat(at(2, beat * 0.62) - from)
    this.x += 0.2 * v
    this.top = base
    this.flat(at(4, 1.2) - this.x + 0.5 * v)
    this.low(at(0, 0.42), 'wick')
    this.low(at(1, 0.42), 'wick')
    this.low(at(1, 1.08), 'gas')
    this.low(at(2, 0.34), 'trap')
    this.block('high', 'wick', at(3, 0.45), 18, base + 33 + WOBBLE, 51)
    this.block('high', 'wick', at(3, 1.0), 18, base + 33 + WOBBLE, 51)
    this.course.roofs.push({ x0: x0 - 200, x1: at(4, 1.2), base, jolts: [300, 200, 130, 84 + WOBBLE, 34 + WOBBLE].map((room, i) => ({ x: at(i, 0), room })) })
  }

  /**
   * A candle hangs down in front of a wall: kick from one to the other and out at the top. Once the chart goes
   * faster than hands can do that, it is only a wall.
   */
  private chimney() {
    if (this.v > 520) return this.wall()
    this.flat(0.66 * this.v)
    const base = this.top
    const h = this.rng.between(330, 366)
    const shaft = this.rng.between(76, 86)
    this.hang(this.x - SEAM - shaft - 60, 60, base + 160)
    for (let i = 0; i < 4; i++) this.dot(this.x - SEAM - shaft / 2 + (i % 2 ? 20 : -20), base + 110 + i * 50)
    this.top += h
    this.candle(88, 0, 'solid', { bottom: base - this.rng.between(90, 160) })
    this.glad = true
    this.flat(0.66 * this.v)
  }

  private rope(x: number, up: number): number {
    const len = 190
    this.course.ropes.push({ id: 0, x, y: this.top + up, len })
    return x
  }

  /** `net`: with a road down in the hole, for somebody who has never seen a rope before. */
  private swing(net = false) {
    this.flat(0.42 * this.v)
    const x = this.rope(this.x + 0.31 * this.v, 308)
    this.arc(this.x - 0.04 * this.v, this.top, 3, T.JUMP_V, 0.1, 0.26)
    this.row(x + 150 + 0.1 * this.v, this.top + 268, 4, 0.06 * this.v)
    const over = x + 146 + 0.44 * this.v
    if (net) {
      this.top -= 96
      this.flat(over - this.x)
      this.top += 40
    }
    this.x = over
    this.flat(0.6 * this.v)
  }

  private swings() {
    this.flat(0.42 * this.v)
    const a = this.rope(this.x + 0.31 * this.v, 308)
    const b = this.rope(a + 150 + 0.36 * this.v, 392)
    this.row(a + 160 + 0.06 * this.v, this.top + 286, 3, 0.07 * this.v)
    this.x = b + 146 + 0.44 * this.v
    this.top += 40
    this.flat(0.66 * this.v)
  }

  /** Red ones drop away as they are stepped on. */
  private reds() {
    this.flat(0.3 * this.v)
    const n = 3 + Math.floor(this.rng.next() * (1.6 + 2 * this.d))
    for (let i = 0; i < n; i++) {
      this.candle(Math.max(84, this.rng.between(0.24, 0.34) * this.v), this.rng.between(-24, 20), 'red')
      this.x += this.rng.between(0.08, 0.16 + 0.08 * this.d) * this.v
    }
    this.flat(0.4 * this.v)
  }

  private support() {
    this.flat(0.4 * this.v)
    this.candle(this.rng.between(0.6, 0.72) * this.v, 0, 'red', { label: this.rng.pick(RED_LABELS) })
    this.x += this.rng.between(0.08, 0.2) * this.v
    this.flat(0.45 * this.v)
  }

  /** Green ones rise, and carry whoever is on them. */
  private green() {
    this.flat(0.35 * this.v)
    const lift = this.rng.between(90, 160)
    const c = this.candle(0.42 * this.v, 0, 'green', { lift })
    this.row(c.x + c.w * 0.5, this.top + lift + 120, 4, 0.07 * this.v)
    this.up(lift)
    this.flat(0.5 * this.v)
  }

  /** Jump while it is still rising and it throws the runner further than legs can. */
  private greenjump() {
    this.flat(0.35 * this.v)
    const lift = this.rng.between(110, 140)
    const c = this.candle(0.4 * this.v, 0, 'green', { lift })
    this.arc(c.x + c.w * 0.55, this.top + lift * 0.7, 5, T.JUMP_V + 200, 0.1, 0.7)
    this.x += this.rng.between(0.46, 0.52) * this.v
    this.up(lift - 10)
    this.flat(0.6 * this.v)
  }

  private god() {
    this.flat(0.35 * this.v)
    const from = this.top
    const c = this.candle(96, 0, 'god')
    const [h, rise] = [430, this.rng.between(60, 130)]
    const over = 1.24 * this.v
    // Whatever lies below is flown over, and still counts.
    const until = this.x + over
    this.top -= 150
    while (this.x < until) this.candle(this.rng.between(44, 72), this.rng.between(-40, 40), this.rng.chance(0.5) ? 'red' : 'solid')
    this.top = from + rise
    this.glad = true
    const x = this.flat(0.95 * this.v)
    c.to = { x: x + 0.24 * this.v, y: this.top, h }
    for (let i = 1; i < 12; i++) {
      const p = i / 12
      this.dot(c.x + 20 + (c.to.x - c.x - 20) * p, from + rise * p + 4 * h * p * (1 - p) + 26)
    }
  }

  private rug() {
    this.flat(0.4 * this.v)
    this.candle(Math.max(110, 0.32 * this.v), 0, 'rug')
    this.leap(this.rng.between(0.18, 0.28))
    this.flat(0.42 * this.v)
  }

  private rugs() {
    this.flat(0.4 * this.v)
    const n = this.d > 0.55 ? 4 : 3
    for (let i = 0; i < n; i++) {
      this.candle(0.5 * this.v, this.rng.between(-14, 14), 'rug')
      this.x += this.rng.between(0.26, 0.34) * this.v
    }
    this.flat(0.42 * this.v)
  }

  private drop() {
    this.flat(0.4 * this.v)
    const h = this.rng.between(190, 290)
    for (let i = 0; i < 3; i++) this.dot(this.x + (0.12 + i * 0.07) * this.v, this.top - i * 50)
    this.top -= h
    this.flat(0.95 * this.v)
  }

  /** Two ways through: under the ledge, or up on it for whatever is there. */
  private fork() {
    this.flat(0.5 * this.v)
    const [base, from] = [this.top, this.x]
    const long = this.rng.between(1.3, 1.6) * this.v
    this.flat(long)
    const n = Math.max(2, Math.round(long / 110))
    for (let i = 0; i < n; i++) this.hang(from + (i * long) / n, long / n - SEAM, base + 82, 'ledge', base + 118)
    this.row(from + 0.3 * this.v, base + 150, 4)
    if (this.toPower <= 3) {
      this.toPower = 6
      this.course.items.push({ id: 0, x: from + long * 0.72, y: base + 168, kind: this.rng.pick<PowerKind>(['diamond', 'cat', 'leverage', 'copium']) })
    } else this.row(from + 0.75 * this.v, base + 150, 5)
    this.block('high', 'wick', from + 0.55 * this.v, 18, base + 33, 49)
    if (this.d > 0.3) this.block('high', 'wick', from + 1.05 * this.v, 18, base + 33, 49)
    this.flat(0.4 * this.v)
  }

  /** The floor goes: red ones, one below the other, with nothing in between. */
  private plunge() {
    this.flat(0.3 * this.v)
    const n = 4 + Math.floor(this.rng.next() * (1.5 + 2.5 * this.d))
    for (let i = 0; i < n; i++) {
      const c = this.candle(Math.max(84, this.rng.between(0.24, 0.33) * this.v), i ? this.rng.between(-78, -34) : -20, 'red')
      if (i % 2) this.row(c.x + c.w * 0.3, c.top + 30, 2, 0.06 * this.v)
      this.x += this.rng.between(0.07, 0.15 + 0.06 * this.d) * this.v
    }
    this.top -= this.rng.between(20, 60)
    this.flat(0.5 * this.v)
  }

  /** The dead cat: it throws the runner up, and comes down lower than it started. */
  private bounce() {
    this.flat(0.45 * this.v)
    const from = this.top
    const c = this.candle(118, 0, 'spring')
    const [h, fall] = [250, this.rng.between(50, 100)]
    const until = this.x + 0.92 * this.v
    this.top -= 170
    while (this.x < until) this.candle(this.rng.between(44, 72), this.rng.between(-30, 30), this.rng.chance(0.4) ? 'red' : 'solid')
    this.top = from - fall
    const x = this.flat(1.05 * this.v)
    c.to = { x: x + 0.2 * this.v, y: this.top, h }
    for (let i = 1; i < 9; i++) {
      const p = i / 9
      this.dot(c.x + 20 + (c.to.x - c.x - 20) * p, from - fall * p + 4 * h * p * (1 - p) + 26)
    }
  }

  /** A crate on a parachute, and a clear stretch for what falls out of it once it is open: along the ground, over a jump, and again. */
  private airdrop() {
    const { rng, v } = this
    const x = this.flat(3.75 * v)
    const pack = ++this.packs
    const drop = (at: number, up: number, kind: Item['kind']) => this.course.items.push({ id: 0, x: x + at * v, y: this.top + up, kind, drop: true, pack })
    drop(0.6, 104, 'airdrop')
    const row = (at: number, n: number) => {
      for (let i = 0; i < n; i++) drop(at + (i * 36) / v, 30, 'dot')
    }
    /** Along a full jump that leaves the ground at `at`, with the best of it at the top. */
    const over = (at: number, best: Item['kind']) => {
      for (let i = 0; i < 5; i++) drop(at + 0.13 + i * 0.115, 26 + [97, 142, 176, 147, 85][i], i === 2 ? best : 'dot')
    }
    // Where a jump into it comes down.
    row(1.24, 4)
    if (this.d > 0.4) this.low(x + 2.06 * v, 'wick')
    over(1.7, 'bar')
    row(2.44, 4)
    if (this.d > 0.25) this.low(x + 3.2 * v, 'wick')
    over(2.84, rng.pick<PowerKind>(['diamond', 'wallet', 'leverage', 'shotgun', 'launcher', 'laser']))
    this.glad = true
  }

  /** The road goes up, and then it goes up faster. There is room on it for one thing in the way. */
  private ramp() {
    const { rng } = this
    this.glad = true
    this.flat(0.25 * this.v)
    const climb = (seconds: number, to: number) => {
      const [from, end] = [this.x, this.x + seconds * this.v]
      while (this.x < end) {
        const u = (this.x - from) / (end - from)
        const c = this.candle(rng.between(46, 60), Math.min(T.STEP - 2, 3 + to * u * u + rng.between(-3, 3)))
        if (Math.floor(u * 9) % 3 === 1) this.dot(c.x + c.w / 2, c.top + 34)
      }
    }
    climb(0.85, 10)
    const x = this.flat(0.8 * this.v)
    if (rng.chance(0.5)) this.low(x + 0.42 * this.v)
    else this.high(x + 0.4 * this.v, 24)
    climb(1, 15)
    this.flat(0.4 * this.v)
  }

  /**
   * The stick from the logo, as tall as a house and already lit. The feet go
   * straight up the side of it. At the top it goes off, and throws the runner
   * over the moon and down on a long green stretch with nothing in the way.
   */
  private tower() {
    const { v } = this
    const from = this.flat(1.35 * v)
    const base = this.top
    this.board('THIS WAY UP', null, from + 0.45 * v)
    this.row(this.x - 0.5 * v, base + 30, 4, 0.09 * v)
    for (let i = 0; i < 5; i++) this.dot(this.x - 22, base + 96 + i * 66)
    const at = this.x
    const { w, h, up } = T.TOWER
    const c: Candle = { id: 0, x: at, w, top: base + h, bottom: base, kind: 'tower', role: 'road', n: -1, lift: 0, to: null, label: null }
    this.course.candles.push(c)
    // What it stands on, and what the chart does while the runner is away.
    this.flat(w + 40)
    this.glad = true
    const long = 2 * Math.sqrt((2 * up) / T.FALL_G) * v
    this.top -= 60
    while (this.x < at + long - 0.3 * v) this.candle(this.rng.between(44, 72), Math.min(16, this.rng.between(-6, 26)))
    this.top = Math.max(this.top + 40, base + 90)
    const x = this.flat(3.3 * v)
    c.to = { x: at + long, y: this.top, h: up }
    const top = base + h
    for (let i = 1; i < 24; i++) {
      const p = i / 24
      const y = top + (this.top - top) * p + 4 * up * p * (1 - p) + 26
      if (i % 6) this.dot(at + long * p, y)
      else this.bar(at + long * p, y)
    }
    const s = x + 0.75 * v
    this.row(s, this.top + 30, 5, 0.07 * v)
    this.arc(s + 0.42 * v, this.top)
    this.bar(s + 0.8 * v, this.top + 160)
    this.row(s + 1.15 * v, this.top + 30, 4, 0.07 * v)
    this.arc(s + 1.5 * v, this.top)
    this.bar(s + 1.88 * v, this.top + 160)
  }

  /** Green after green after green, each a jump from the last. */
  private pump() {
    this.flat(0.3 * this.v)
    const n = this.d > 0.4 ? 4 : 3
    for (let i = 0; i < n; i++) {
      const lift = this.rng.between(56, 84)
      // Wide enough to land on and be carried up, and so close that whoever misses one can kick up the side of the next:
      // this is where everybody is meant to be winning.
      const c = this.candle(this.rng.between(0.55, 0.61) * this.v, 0, 'green', { lift })
      this.top += lift
      this.arc(c.x + c.w - 0.06 * this.v, this.top, 3, T.JUMP_V, 0.14, 0.42)
      this.x += this.rng.between(0.25, 0.3) * this.v
      this.top += this.rng.between(-18, 16)
    }
    this.glad = true
    this.flat(0.55 * this.v)
  }

  /**
   * The road splits for a few seconds. Up on the planks: gaps, wicks, and most
   * of what there is to pick up. Below: a slide or two, and not much else.
   * Falling off the high way lands on the low one.
   */
  private routes() {
    const { rng, v } = this
    this.flat(0.62 * v)
    const [base, from] = [this.top, this.x]
    const deck = base + 116
    const pieces = this.d > 0.45 ? 4 : 3
    const plan: { x: number; w: number }[] = []
    let at = 0.12 * v
    for (let i = 0; i < pieces; i++) {
      const w = rng.between(0.6, 0.72) * v
      plan.push({ x: from + at, w })
      at += w + rng.between(0.3, 0.36) * v
    }
    const long = at + 0.05 * v
    this.flat(long)
    plan.forEach(({ x, w }, i) => {
      const n = Math.max(2, Math.round(w / 92))
      for (let k = 0; k < n; k++) this.hang(x + (k * w) / n, w / n - SEAM, base + 82, 'ledge', deck)
      const last = i === plan.length - 1
      if (i > 0 && (!last || this.d > 0.3)) this.block('low', 'wick', x + w * 0.52, 12, deck, 44)
      if (!last) for (let k = 0; k < 3; k++) this.dot(x + w + (0.02 + k * 0.12) * v, deck + 104 + (k === 1 ? 26 : 0))
      if (i === 0) this.row(x + w * 0.42, deck + 30, 3)
      else this.bar(x + w * (last ? 0.84 : 0.52) + 6, deck + (last ? 40 : 128))
      // Under the planks, never right after a gap somebody may have come down through.
      if (i % 2 === 0) this.block('high', 'wick', x + w * 0.62, 18, base + 33, 49)
    })
    if (this.toPower <= 4) {
      this.toPower = 6
      const end = plan[plan.length - 1]
      this.course.items.push({ id: 0, x: end.x + end.w + 0.1 * v, y: deck + 96, kind: rng.pick<PowerKind>(['leverage', 'leverage', 'diamond']) })
    }
    this.course.signs.push({ x: from - 0.52 * v, y: base, text: '', hint: 'routes' })
    this.flat(0.5 * v)
  }

  // ------------------------------------------------------------------ lesson

  /** The first run ever: each move once, with a board that names it. */
  private lesson() {
    const say = (hint: Hint, ahead: number) => this.board('', hint, this.x + ahead * this.v)
    say('jump', 0.1)
    this.low(this.flat(1.5 * this.v) + 0.86 * this.v, 'wick')
    say('slide', 0.1)
    this.high(this.flat(1.6 * this.v) + 0.9 * this.v, 40, 'resistance')
    say('hold', 0.1)
    this.flat(0.95 * this.v)
    this.leap(0.44)
    this.flat(0.7 * this.v)
    say('vault', 0.1)
    this.low(this.flat(1.7 * this.v) + 0.95 * this.v, 'gas')
    say('kick', 0.1)
    this.flat(0.4 * this.v)
    this.face(245)
    say('swing', 0.1)
    this.flat(0.5 * this.v)
    this.swing(true)
    say('fire', 0.1)
    this.pile(this.flat(2 * this.v) + 1.1 * this.v)
    this.phaseEnds = Math.max(this.phaseEnds, this.x + 2600)
  }
}

export type { PatternId }
