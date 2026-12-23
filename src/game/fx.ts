import { BANG_S, bang, bank, boot, coil, crack, crown, flat, gem, half, puff, tally, tone, twang } from './bang'
import { INK, SHADE_W, type Prints, type Shade } from './prints'

/**
 * What flies about: cut paper, sparks, lumps of candle, dust, smoke, stars and
 * words. All of it flat ink, all of it gone in a second or so, and none of it
 * able to touch the runner. The shapes themselves are in bang.ts.
 */

interface Loose {
  x: number
  y: number
  vx: number
  vy: number
  turn: number
  spin: number
  age: number
  life: number
}
interface Chip extends Loose {
  w: number
  h: number
  ink: string
  /** Sparks are drawn as slivers, everything else as cut paper. */
  streak: boolean
}
type P = readonly [x: number, y: number]
interface Lump extends Loose {
  /** Its corners, about its own middle, and the parts of it on the dark side of the candle. */
  at: P[]
  dark: P[]
  edge: P[]
  shade: Shade
  /** The piece with the cream edge on it. */
  cap: boolean
  /** Half its thickness: how far above the road its middle comes to rest. */
  low: number
  landed: boolean
}
interface Timed {
  x: number
  y: number
  age: number
  life: number
}
interface Ring extends Timed {
  from: number
  to: number
  /** 1 is round, less lies flat on the ground. */
  flat: number
  ink: string
  dot: number
}
interface Puff extends Timed {
  r: number
  vx: number
  vy: number
  seed: number
  ink: string
  shade: string
}
interface Bank extends Timed {
  r: number
  dir: number
  seed: number
  ink: string
}
/** A bang, or what stands in for one at the big moments. */
export type FlashKind = 'star' | 'half' | 'flat' | 'gem' | 'coil' | 'crown' | 'twang' | 'tally'
interface Flash extends Timed {
  kind: FlashKind
  r: number
  seed: number
  inks: readonly [string, string]
  /** Which side a wall is on, how many strokes to strike, or how wide the candle is. */
  n: number
  /** The other end of a fuse gone tight. */
  to: P
}
/** Left on a wall for a moment. */
interface Mark extends Timed {
  crack: Path2D | null
  side: number
  /** The wall it is on. */
  l: number
  r: number
}
interface Word {
  text: string
  small: string
  /** The small print goes on the same line: it is a number. */
  row: boolean
  ink: string
  size: number
  age: number
  life: number
  /** How far it has been pushed up by what was said since. */
  lift: number
}

/** What the camera sees, in units, y counting down: where the runner is, and where words can go. */
export interface Eye {
  x: number
  y: number
  left: number
  wide: number
  /** The first line the score leaves free. */
  top: number
  /** The road, as far as the camera is concerned. */
  base: number
  /** How high the spark is. */
  spark: number
  /** An upright screen has no room behind the runner, and plenty above. */
  tall: boolean
}

const MANY = { chips: 190, lumps: 72, rings: 7, puffs: 26, banks: 14, flashes: 7, marks: 5 } as const
const FLASH_S: Record<FlashKind, number> = { star: BANG_S, half: BANG_S, flat: 0.34, gem: 0.4, coil: 0.36, crown: 0.38, twang: 0.32, tally: 0.45 }
/** What shows under an ink when the second plate is a little off. */
const UNDER: Record<string, string> = { [INK.cream]: INK.red, [INK.amber]: INK.violet, [INK.red]: INK.cream }

const push = <V,>(list: V[], one: V, most: number) => {
  if (list.length >= most) list.shift()
  list.push(one)
}
/** The part of a shape to the right of x. */
const rightOf = (at: P[], x: number): P[] => {
  const out: P[] = []
  at.forEach((a, i) => {
    const b = at[(i + 1) % at.length]
    if (a[0] >= x) out.push(a)
    if (a[0] >= x !== b[0] >= x) out.push([x, a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0])])
  })
  return out
}
const trace = (g: CanvasRenderingContext2D, at: P[]) => {
  g.beginPath()
  for (const [x, y] of at) g.lineTo(x, y)
  g.closePath()
}

export class Effects {
  private chips: Chip[] = []
  private lumps: Lump[] = []
  private rings: Ring[] = []
  private puffs: Puff[] = []
  private banks: Bank[] = []
  private flashes: Flash[] = []
  private marks: Mark[] = []
  private words: Word[] = []
  /** Where the words stand now, so that they never jump. */
  private line: number | null = null
  eye: Eye = { x: 0, y: 0, left: 0, wide: 1000, top: -1e9, base: 0, spark: 0, tall: false }
  /** The road as last drawn, for things to bounce off. */
  road: readonly { l: number; r: number; top: number; by: number }[] = []
  /** What the spark has passed is falling, and takes the marks on it along. */
  burnt = -1e9
  /** At the end the debris is part of the picture, and drawn with it. */
  apart = false

  constructor(private readonly still: boolean) {}

  clear() {
    this.chips = []
    this.lumps = []
    this.rings = []
    this.puffs = []
    this.banks = []
    this.flashes = []
    this.marks = []
    this.hush()
    this.apart = false
    this.burnt = -1e9
  }

  // ------------------------------------------------------------------- making

  /**
   * Says something. Words don't stay where a thing happened, which is behind the
   * runner before they can be read: they are stamped where there is nothing to
   * see, the newest at the bottom, and what was there before moves up.
   */
  pop(text: string, small: string, _x: number, _y: number, ink: string, size = 17) {
    const last = this.words[this.words.length - 1]
    // A number by itself takes the place of the one before it.
    if (!text && last && !last.text) this.words.pop()
    // Two at a time is all anybody reads.
    if (this.words.length > 1) for (const w of this.words.slice(0, -1)) w.age = Math.max(w.age, w.life - OUT_S)
    this.words.push({ text, small, row: /^[+×]/.test(small), ink, size: size * 1.3, age: 0, life: size >= 20 ? 0.95 : 0.66, lift: 0 })
  }

  hush() {
    this.words = []
    this.line = null
  }

  /** A puff off the road, and some grit. */
  dust(x: number, y: number, n: number, ink: string) {
    if (n > 3) this.bank(x + 4, y, 12 + n * 1.6, -1, ink)
    for (let i = 0; i < n; i++) this.chip(x + (Math.random() - 0.7) * 16, y - 2, -40 - Math.random() * 130, -40 - Math.random() * 130, 2 + Math.random() * 2.5, ink, 0.3 + Math.random() * 0.25)
  }

  /** A low bank of dust that runs along the road: `dir` is which way. */
  bank(x: number, y: number, r: number, dir: number, ink: string = INK.cream) {
    if (!this.still) push(this.banks, { x, y, r, dir, seed: Math.random() * 9, age: 0, life: 0.24 + r * 0.0035, ink }, MANY.banks)
  }

  /** Scraps of paper in every direction. */
  scraps(x: number, y: number, n: number, inks: readonly string[], force: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2
      const v = force * (0.3 + Math.random() * 0.7)
      this.chip(x, y, Math.cos(a) * v + 120, Math.sin(a) * v - force * 0.35, 4 + Math.random() * 6, inks[i % inks.length], 0.7 + Math.random() * 0.8)
    }
  }

  chip(x: number, y: number, vx: number, vy: number, size: number, ink: string, life: number, streak = false) {
    push(this.chips, { x, y, vx, vy, turn: Math.random() * 6, spin: (Math.random() - 0.5) * 16, w: size, h: size * (0.5 + Math.random() * 0.5), age: 0, life, ink, streak }, MANY.chips)
  }

  /** A ring of dots running outwards. */
  ring(x: number, y: number, to: number, ink: string, flat = 1, life = 0.42, dot = 4) {
    if (this.still) return
    push(this.rings, { x, y, from: to * 0.2, to, flat, ink, dot, age: 0, life }, MANY.rings)
  }

  /** A candle breaks up along its cracks. `force` 0 just lets it fall apart. */
  shatter(x: number, y: number, w: number, h: number, shade: Shade, force: number, fromX = x + w / 2, fromY = y + h / 2) {
    const cols = w > 62 ? 2 : 1
    const rows = Math.max(2, Math.min(4, Math.round(h / 48)))
    const [cw, ch] = [w / cols, h / rows]
    // The corners the pieces share: on the outline they only slide along it.
    const node: P[][] = Array.from({ length: rows + 1 }, (_, r) =>
      Array.from({ length: cols + 1 }, (_, c) => [x + c * cw + (c % cols ? (Math.random() - 0.5) * cw * 0.5 : 0), y + r * ch + (r % rows ? (Math.random() - 0.5) * ch * 0.7 : 0)] as const),
    )
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const all = [node[r][c], node[r][c + 1], node[r + 1][c + 1], node[r + 1][c]]
        const [cx, cy] = [all.reduce((n, p) => n + p[0], 0) / 4, all.reduce((n, p) => n + p[1], 0) / 4]
        const at = all.map(([px, py]) => [px - cx, py - cy] as const)
        const far = Math.max(40, Math.hypot(cx - fromX, cy - fromY))
        const v = force * Math.min(1, 120 / far) * (0.7 + Math.random() * 0.6)
        push(
          this.lumps,
          {
            x: cx, y: cy, vx: ((cx - fromX) / far) * v + (Math.random() - 0.5) * 60, vy: ((cy - fromY) / far) * v - force * 0.55 - Math.random() * 60, turn: 0,
            spin: (Math.random() - 0.5) * (2 + force * 0.02), age: 0, life: 0.9 + Math.random() * 0.5,
            at, dark: rightOf(at, x + w - Math.min(SHADE_W, w * 0.55) - cx), edge: rightOf(at, x + w - 8 - cx), shade, cap: r === 0, low: Math.min(cw, ch) * 0.36, landed: false,
          },
          MANY.lumps,
        )
      }
  }

  /** A few pieces out of the side of a wall, all going the same way. */
  splinters(x: number, y: number, n: number, dir: number, shade: Shade) {
    for (let i = 0; i < n; i++) {
      const r = 7 + Math.random() * 11
      const at = Array.from({ length: 4 }, (_, j) => {
        const a = (j / 4 + Math.random() * 0.17) * Math.PI * 2
        return [Math.cos(a) * r, Math.sin(a) * r * 0.8] as const
      })
      push(
        this.lumps,
        {
          x: x + dir * 6, y: y + (Math.random() - 0.5) * 46, vx: dir * (120 + Math.random() * 330), vy: -120 - Math.random() * 420, turn: Math.random() * 6, spin: (Math.random() - 0.5) * 18, age: 0, life: 0.8 + Math.random() * 0.5,
          at, dark: rightOf(at, r * 0.1), edge: rightOf(at, r * 0.55), shade, cap: false, low: r * 0.6, landed: false,
        },
        MANY.lumps,
      )
    }
  }

  /** A small bang, three sheets of spikes and then the dots they were printed with. */
  bang(x: number, y: number, r: number, inks: readonly [string, string] = [INK.cream, INK.red]) {
    this.flash('star', x, y, r, 1, inks)
  }

  flash(kind: FlashKind, x: number, y: number, r: number, n = 1, inks: readonly [string, string] = [INK.cream, INK.red], to: P = [x, y]) {
    push(this.flashes, { kind, x, y, r, n, inks, to, seed: Math.random() * 9, age: 0, life: FLASH_S[kind] }, MANY.flashes)
  }

  /** Balls of smoke, going up. */
  smoke(x: number, y: number, n: number, r: number, inks: readonly string[]) {
    if (this.still) return
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random()
      const ink = inks[i % inks.length]
      push(
        this.puffs,
        { x: x + Math.cos(a) * r * 0.8, y: y + Math.sin(a) * r * 0.5, r: r * (0.6 + Math.random() * 0.6), vx: Math.cos(a) * r * 2.4, vy: Math.sin(a) * r - r * 1.7, age: -Math.random() * 0.09, life: 0.5 + Math.random() * 0.4, seed: Math.random() * 9, ink, shade: ink === INK.violet ? INK.violetDeep : INK.far3 },
        MANY.puffs,
      )
    }
  }

  /** The print of a shoe on a wall, or the crack it left. `side` is where the wall is. */
  mark(x: number, y: number, side: number, wall: { l: number; r: number }, hard: boolean) {
    push(this.marks, { x, y, side, ...wall, crack: hard ? crack(Math.random() * 9, 86) : null, age: 0, life: 2.6 }, MANY.marks)
  }

  // ---------------------------------------------------------------- moving on

  /** The height of the road under x, y counting down. */
  below(x: number): number {
    for (const o of this.road) if (x >= o.l && x <= o.r) return -o.top + o.by
    return Infinity
  }

  update(dt: number) {
    const fall = (c: Loose, g: number) => {
      c.age += dt
      c.vy += g * dt
      c.x += c.vx * dt
      c.y += c.vy * dt
      c.turn += c.spin * dt
    }
    for (const c of this.chips) {
      fall(c, c.streak ? 500 : 1100)
      c.vx *= 1 - dt * 1.4
      // Paper falls no faster than paper does.
      if (!c.streak && c.vy > 260) c.vy = 260
    }
    for (const c of this.lumps) {
      const was = c.y
      fall(c, 1900)
      if (c.vy <= 0 || this.still) continue
      const floor = this.below(c.x) - c.low
      if (c.y < floor || was > floor + 14) continue
      // It weighs something: down, once up again, and then it lies there.
      c.y = floor
      if (!c.landed && c.low > 9) this.bank(c.x, floor + c.low, 9 + c.low * 0.7, Math.sign(c.vx) || 1, INK.grey)
      // And not for long: what lies on the road looks like something to jump over.
      if (!c.landed) c.life = Math.min(c.life, c.age + 0.36)
      c.landed = true
      c.vy = c.vy > 150 ? c.vy * -0.36 : 0
      c.vx *= 0.62
      c.spin = c.vy ? -c.spin * 0.5 : 0
    }
    for (const p of this.puffs) {
      p.age += dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.vx *= 1 - dt * 3.4
      p.vy = p.vy * (1 - dt * 3) - 40 * dt
    }
    for (const list of [this.rings, this.flashes, this.banks, this.marks]) for (const p of list) p.age += dt
    const alive = (p: { age: number; life: number }) => p.age < p.life
    this.chips = this.chips.filter(alive)
    this.lumps = this.lumps.filter(alive)
    this.rings = this.rings.filter(alive)
    this.puffs = this.puffs.filter(alive)
    this.flashes = this.flashes.filter(alive)
    this.banks = this.banks.filter(alive)
    this.marks = this.marks.filter(m => alive(m) && m.x > this.burnt)
    this.settle(dt)
  }

  /** Moves older words out of the way of newer ones. */
  private settle(dt: number) {
    this.words = this.words.filter(w => (w.age += dt) < w.life)
    let up = 0
    for (let i = this.words.length - 1; i >= 0; i--) {
      const w = this.words[i]
      // Its own small print hangs under it, and wants room too.
      const goal = up && w.small && !w.row ? up + 21 : up
      w.lift = this.still ? goal : goal + (w.lift - goal) * Math.exp(-dt * 34)
      up = goal + w.size * 1.02 + 5
    }
    if (!this.words.length) this.line = null
  }

  // ------------------------------------------------------------------ drawing

  /** Behind the runner and everything that can be tripped over. */
  under(g: CanvasRenderingContext2D, prints: Prints) {
    for (const m of this.marks) this.marked(g, m)
    for (const r of this.rings) this.dotted(g, r)
    if (!this.apart) this.debris(g, prints)
    for (const b of this.banks) bank(g, b.x, b.y, b.r, b.dir, b.age / b.life, b.seed, b.ink)
    for (const p of this.puffs) if (p.age >= 0) puff(g, p.x, p.y, p.r, p.age / p.life, p.seed, p.ink, p.shade)
    for (const f of this.flashes) this.flashed(g, prints, f)
  }

  private flashed(g: CanvasRenderingContext2D, prints: Prints, f: Flash) {
    const { x, y, r, age, seed } = f
    if (f.kind === 'star') bang(g, prints, x, y, r, age, seed, f.inks, this.still)
    else if (f.kind === 'half') half(g, prints, x, y, r, age, seed, f.n, f.inks)
    else if (f.kind === 'flat') flat(g, prints, x, y, r, age, seed)
    else if (f.kind === 'gem') gem(g, x, y, r, this.still ? 0.03 : age)
    else if (f.kind === 'coil') coil(g, x, y, r, this.still ? 0.08 : age)
    else if (f.kind === 'crown') crown(g, prints, x, y, r, f.n, this.still ? 0.08 : age, seed)
    else if (f.kind === 'twang') twang(g, x, y, f.to[0], f.to[1], this.still ? 0.01 : age)
    // Round the runner, wherever that is by now.
    else tally(g, this.eye.x, this.eye.y - 31, r, f.n, age, this.still)
  }

  /** What is left of the candles that broke. */
  debris(g: CanvasRenderingContext2D, prints: Prints) {
    if (!this.lumps.length) return
    g.lineJoin = 'round'
    const soot = tone(g, prints, INK.paper, 0.4, 4.4)
    for (const c of this.lumps) {
      // It goes the way everything here goes: smaller, in two steps.
      const u = c.age / c.life
      const k = u < 0.82 ? 1 : u < 0.91 ? 0.66 : 0.34
      g.save()
      g.translate(c.x, c.y)
      g.rotate(c.turn)
      if (k < 1) g.scale(k, k)
      trace(g, c.at)
      g.strokeStyle = INK.paper
      g.lineWidth = 3.4
      g.stroke()
      g.fillStyle = INK[c.shade]
      g.fill()
      if (c.dark.length > 2) {
        trace(g, c.dark)
        g.fillStyle = soot
        g.fill()
      }
      if (c.edge.length > 2) {
        trace(g, c.edge)
        g.fillStyle = c.shade === 'violet' ? INK.violetDeep : INK.violet
        g.fill()
      }
      if (c.cap) {
        g.strokeStyle = INK.cream
        g.lineWidth = 3.4
        g.beginPath()
        g.moveTo(c.at[0][0], c.at[0][1] + 1.7)
        g.lineTo(c.at[1][0], c.at[1][1] + 1.7)
        g.stroke()
      }
      g.restore()
    }
  }

  private marked(g: CanvasRenderingContext2D, m: Mark) {
    g.save()
    // Nothing on a wall goes further than the wall.
    g.beginPath()
    g.rect(m.l, m.y - 140, m.r - m.l, 280)
    g.clip()
    if (m.crack) {
      g.save()
      g.translate(m.x, m.y)
      g.scale(m.side, 1)
      g.fillStyle = INK.paper
      g.fill(m.crack)
      g.restore()
    }
    // Stamped on: too large for one frame, then the size of a shoe.
    const k = m.age < 0.035 && !this.still ? 1.75 : 1.2
    boot(g, m.x + m.side * 13, m.y + 4, m.side * 0.2, k)
    g.restore()
  }

  private dotted(g: CanvasRenderingContext2D, r: Ring) {
    // Twenty-odd drawings a second: enough to run, few enough to look drawn.
    const u = Math.min(1, Math.floor(r.age * 26) / 26 / r.life)
    const reach = r.from + (r.to - r.from) * (1 - (1 - u) ** 2.4)
    const n = Math.max(12, Math.min(34, Math.round(reach / 6)))
    g.fillStyle = r.ink
    g.beginPath()
    for (let row = 0; row < 3; row++) {
      const [at, dot] = [reach - row * r.dot * 1.9, r.dot * (1 - u) * (1 - row * 0.27)]
      if (at < 4 || dot < 0.35) continue
      for (let i = 0; i < n; i++) {
        const a = ((i + (row % 2) / 2) / n) * Math.PI * 2
        const [x, y] = [r.x + Math.cos(a) * at, r.y + Math.sin(a) * at * r.flat]
        g.moveTo(x + dot, y)
        g.arc(x, y, dot, 0, 7)
      }
    }
    g.fill()
  }

  /** In front of everything. `big` keeps the words readable on a small screen. */
  over(g: CanvasRenderingContext2D, prints: Prints, big = 1) {
    this.paper(g)
    this.say(g, prints, big)
  }

  /** All the scraps of one ink in one go. */
  private paper(g: CanvasRenderingContext2D) {
    const { chips } = this
    for (let i = 0; i < chips.length; i++) {
      const { ink } = chips[i]
      let j = 0
      while (chips[j].ink !== ink) j++
      if (j < i) continue
      g.fillStyle = ink
      g.beginPath()
      for (; j < chips.length; j++) {
        const c = chips[j]
        if (c.ink !== ink) continue
        const k = 1 - (c.age / c.life) ** 3
        if (c.streak) {
          // A sliver: broad in front, nothing at the back.
          const v = Math.hypot(c.vx, c.vy) || 1
          const [nx, ny] = [(-c.vy / v) * c.w * k * 0.75, (c.vx / v) * c.w * k * 0.75]
          g.moveTo(c.x + nx, c.y + ny)
          g.lineTo(c.x + (c.vx / v) * c.w * 1.4, c.y + (c.vy / v) * c.w * 1.4)
          g.lineTo(c.x - nx, c.y - ny)
          g.lineTo(c.x - c.vx * 0.05 * k, c.y - c.vy * 0.05 * k)
          continue
        }
        // It turns over as it falls, so it is wide, then thin, then wide.
        const [w, h] = [c.w * 0.5 * k, c.h * 0.5 * k * (0.25 + 0.75 * Math.abs(Math.cos(c.turn * 1.7)))]
        const [cos, sin] = [Math.cos(c.turn), Math.sin(c.turn)]
        g.moveTo(c.x - w * cos + h * sin, c.y - w * sin - h * cos)
        g.lineTo(c.x + w * cos + h * sin, c.y + w * sin - h * cos)
        g.lineTo(c.x + w * cos - h * sin, c.y + w * sin + h * cos)
        g.lineTo(c.x - w * cos - h * sin, c.y - w * sin + h * cos)
      }
      g.fill()
    }
  }

  /** The words: behind the runner's head where there is room for them, over it where there isn't. */
  private say(g: CanvasRenderingContext2D, prints: Prints, big: number) {
    if (!this.words.length) return
    const { eye } = this
    // Clear of the runner, and of the spark when a jump has carried it up there.
    const goal = Math.max(eye.top + 46 * big, eye.tall ? Math.min(eye.base - 300, eye.y - 175) : Math.min(eye.base - 150, eye.spark - 96))
    this.line = this.line === null ? goal : this.line + (goal - this.line) * 0.16
    const right = eye.tall ? 0 : eye.x - 58
    const room = eye.tall ? eye.wide * 0.72 : right - eye.left - 14
    for (const w of this.words) this.stamped(g, prints, w, eye.tall ? eye.left + 26 : right, this.line - w.lift * big, eye.tall ? 1 : -1, big, room)
  }

  /** One of them. `dir` is which way it runs from x. */
  private stamped(g: CanvasRenderingContext2D, prints: Prints, w: Word, x: number, y: number, dir: 1 | -1, big: number, room: number) {
    const { size, text, small, age } = w
    // Green on a green candle can't be read: there the green goes underneath.
    const [ink, under] = w.ink === INK.mint ? [INK.cream, INK.mint] : [w.ink, UNDER[w.ink] ?? INK.far3]
    const [head, tail] = [text || small, text ? small : '']
    const wide = prints.words(head, size, ink).w
    const more = tail && w.row ? prints.words(tail, size * 0.74, INK.cream).w + size * 0.2 : 0
    const fit = Math.min(1, room / ((wide + more) * big))
    const left = w.life - age
    // Down hard, back up a hair, and still. Then it is pulled off again.
    const sheet = this.still ? 3 : age < 0.034 ? 0 : age < 0.07 ? 1 : age < 0.105 ? 2 : left > OUT_S ? 3 : left > OUT_S / 2 ? 4 : 5
    const k = Math.min([1.5, 0.92, 1.05, 1, 1, 1][sheet] * fit, (room * 1.06) / ((wide + more) * big)) * big
    const slip = [0, 6, 3.4, 2.4, 6, 9][sheet] * (size / 26)
    const rim = size * 0.16
    g.save()
    g.translate(x - (sheet > 3 ? dir * 9 : 0), y)
    // A little uphill, and leaning into it.
    g.transform(1, -0.07, -0.13, 1, 0, 0)
    g.scale(k, k * (sheet === 4 ? 0.62 : sheet === 5 ? 0.2 : 1))
    const at = dir > 0 ? 0 : -wide - more
    prints.put(g, head, at - rim + slip, slip * 0.8, size, under, 'left', 800, true)
    if (sheet > 0) prints.put(g, head, at, 0, size, ink, 'left')
    if (tail && sheet > 1) {
      if (w.row) prints.put(g, tail, at + wide + size * 0.04, 0, size * 0.74, ink === INK.cream ? INK.amber : INK.cream, 'left', 800, true)
      else prints.put(g, tail, dir > 0 ? at : -3, 21, 15.5, INK.cream, dir > 0 ? 'left' : 'right', 600, true)
    }
    g.restore()
  }
}
/** How long a word takes to come off. */
const OUT_S = 0.08
