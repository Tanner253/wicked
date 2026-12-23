import { INK, burst } from './prints'

/**
 * The road, as printed: candle bodies with their dots, their worn patches and
 * the light off their top edge, cords, rugs and boards. Whatever takes many
 * strokes is printed once, on one large sheet, and stamped from then on.
 * Nothing in here knows about the rules of the game.
 */

type G = CanvasRenderingContext2D
export type Body = 'violet' | 'red' | 'mint' | 'amber'

/** From one row of dots to the next but one. Bodies are cut to whole rows, so the pieces meet. */
const P = 4.4
const HOT = P * 5
const MID = P * 40
const LOW = P * 16
const TALL = HOT + MID + LOW
const SHADE = 32
/** The strip of second ink down the right-hand side. */
const STRIP = 8
const NARROW = 96
const WIDE = 340
const NARROWS = 6
/** One twist of a cord on the sheet, and how wide it lies there with its edge. */
const TWIST = 11.5
const CORD_W = 24
const CORD_H = TWIST * 21
/** A small candle is seen from this many sides. */
const SIDES = 6
const DOT_W = 18
const DOT_H = 30
/** A ball of smoke on the sheet. There are three, one above the other. */
const PUFF = 88

/** The inks a candle is printed in, and what its shadow side is. */
const INKS: Record<Body, [ink: string, edge: string, under: string]> = {
  violet: [INK.violet, INK.violetDeep, INK.red],
  red: [INK.red, INK.violet, INK.violet],
  mint: [INK.mint, INK.violet, INK.violet],
  amber: [INK.amber, INK.red, INK.red],
}
/** A shade down from anything that matters: boards, posts. */
const BOARD = '#7d766a'
const BOARD_DARK = '#635d53'
export const POST = '#4a4741'

export const hash = (n: number) => {
  const v = Math.sin(n * 127.1 + 11.7) * 43758.5453
  return v - Math.floor(v)
}

/** The same numbers every time for the same seed. */
const dice = (seed: number) => {
  let n = seed * 13.7
  return (from = 0, to = 1) => from + hash((n += 1.37)) * (to - from)
}

const poly = (g: G, ink: string, ...at: number[]) => {
  g.fillStyle = ink
  g.beginPath()
  for (let i = 0; i < at.length; i += 2) g.lineTo(at[i], at[i + 1])
  g.closePath()
  g.fill()
}

const sheet = (w: number, h: number): [HTMLCanvasElement, G] => {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.ceil(w))
  c.height = Math.max(1, Math.ceil(h))
  // Kept in ordinary memory. It is drawn from hundreds of times and written to once, and a canvas that lives
  // on the graphics chip has to be fetched back for every one of those when the screen's own does not.
  return [c, c.getContext('2d', { willReadFrequently: true })!]
}

/** Places the ink never took: specks in clusters, and a scratch or two. */
function wear(g: G, ink: string, x: number, y: number, w: number, h: number, seed: number, much = 1) {
  const d = dice(seed)
  g.fillStyle = ink
  g.beginPath()
  const many = Math.round(((w * h) / 5200) * much)
  for (let i = 0; i < many; i++) {
    const [cx, cy, wide] = [x + d(0, w), y + d(0, h), d(5, 15)]
    for (let k = 0; k < 9; k++) {
      const [px, py, r] = [cx + (d() + d() - 1) * wide, cy + (d() + d() - 1) * wide * 1.6, d(0.3, 1.15)]
      g.moveTo(px - r, py)
      g.lineTo(px + d(-0.3, 0.3), py - r * d(0.6, 1.3))
      g.lineTo(px + r, py + d(-0.4, 0.4))
      g.lineTo(px + d(-0.3, 0.3), py + r)
    }
    if (i % 3) continue
    const [sx, sy, long, lean] = [x + d(0, w), y + d(0, h), d(10, 34), d(-5, 5)]
    g.moveTo(sx, sy)
    g.lineTo(sx + lean * 0.5 + 0.8, sy + long * 0.5)
    g.lineTo(sx + lean, sy + long)
    g.lineTo(sx + lean * 0.5, sy + long * 0.5)
  }
  g.fill()
}

/** A line that a tired pair of scissors has been along. */
function rough(g: G, x: number, y: number, w: number, h: number, seed: number, by = 1.4) {
  const d = dice(seed)
  g.beginPath()
  for (let i = 0; i <= 9; i++) g.lineTo(x + (w * i) / 9, y + d(-by, by) * 0.7)
  g.lineTo(x + w + d(-by, by), y + h * 0.4)
  for (let i = 9; i >= 0; i--) g.lineTo(x + (w * i) / 9, y + h + d(-by, by) * 0.7)
  g.lineTo(x + d(-by, by), y + h * 0.6)
  g.closePath()
}

interface Cell {
  x: number
  w: number
  made: boolean
}

export class Plates {
  private readonly art: HTMLCanvasElement
  private readonly pen: G
  private readonly cells = {} as Record<Body, Cell[]>
  private readonly rope: Cell
  private readonly dots: Cell
  private readonly puffs: Cell
  private readonly todo: (() => void)[] = []
  /** The part of the sheet being printed, from the top. */
  private strip = [0, TALL]
  private readonly keeps = new Map<string, HTMLCanvasElement>()
  /** Device pixels to a unit on the sheet. */
  readonly scale: number

  constructor(
    /** What it was asked for: past a point more pixels are not worth the memory. */
    readonly asked: number,
    readonly font: string,
    /** Two or more device pixels to one on the page. */
    private readonly fine = false,
  ) {
    this.scale = Math.min(2.3, asked)
    let x = 0
    const cell = (w: number, make: (c: Cell, go: number) => void, goes = 1): Cell => {
      const c = { x, w, made: false }
      x += w + 3
      // A big one is printed a strip at a time, so that no frame has to wait for it.
      for (let i = 0; i < goes; i++)
        this.todo.push(() => {
          this.strip = [(TALL * i) / goes, (TALL * (i + 1)) / goes]
          make(c, i)
          c.made = i === goes - 1
        })
      return c
    }
    // What is needed first is made first.
    this.cells.violet = Array.from({ length: NARROWS }, (_, i) => cell(NARROW, c => this.body0(c, 'violet', i), 2))
    this.cells.violet.push(cell(WIDE, c => this.body0(c, 'violet', 17), 4))
    this.rope = cell(CORD_W, c => this.braid0(c))
    this.dots = cell(DOT_W * SIDES, c => this.dots0(c))
    this.puffs = cell(PUFF, (c, i) => this.puffs0(c, i), 3)
    this.cells.red = [cell(WIDE, c => this.body0(c, 'red', 23), 4)]
    this.cells.mint = [cell(WIDE, c => this.body0(c, 'mint', 31), 4)]
    this.cells.amber = [cell(150, c => this.body0(c, 'amber', 41), 2)]
    ;[this.art, this.pen] = sheet(x * this.scale, TALL * this.scale)
  }

  /** Prints one more piece of the sheet, until it is all there. */
  more() {
    this.todo.shift()?.()
  }

  // ----------------------------------------------------------------- printing

  private on(c: Cell, draw: (g: G) => void) {
    const g = this.pen
    g.save()
    g.scale(this.scale, this.scale)
    g.translate(c.x, 0)
    g.beginPath()
    // Whole device pixels, or a seam would show where two strips meet.
    const [from, to] = this.strip.map(v => Math.round(v * this.scale) / this.scale)
    g.rect(0, from, c.w, to - from)
    g.clip()
    draw(g)
    g.restore()
  }

  private body0(c: Cell, body: Body, seed: number) {
    const [ink, edge] = INKS[body]
    this.on(c, g => {
      const w = c.w
      g.fillStyle = ink
      g.fillRect(0, 0, w, TALL)
      g.fillStyle = edge
      g.fillRect(w - STRIP, 0, STRIP, TALL)
      // Dots swell towards the right, and towards the foot, where the light does not get.
      g.fillStyle = INK.paper
      g.beginPath()
      const from = w - SHADE
      for (let row = 0; row * P * 0.5 <= TALL + P; row++) {
        const y = row * P * 0.5
        if (y < this.strip[0] - P || y > this.strip[1] + P) continue
        const foot = Math.max(0, (y - TALL + LOW) / LOW)
        for (let col = 0; col * P * 0.5 <= w + P; col++) {
          if ((row + col) % 2) continue
          // Counted from the right, so every width shares the same screen.
          const x = w - col * P * 0.5
          const side = x > w - STRIP ? 0.4 - (x - w + STRIP) * 0.03 : Math.max(0, (x - from) / (SHADE - STRIP))
          const dark = 1 - (1 - side * 0.98) * (1 - foot * foot * 0.62)
          const r = P * 0.52 * Math.sqrt(dark) * (x > w - STRIP ? 0.72 : 0.96)
          if (r < 0.42) continue
          g.moveTo(x + r, y)
          g.arc(x, y, r, 0, 7)
        }
      }
      g.fill()
      // The light off the top edge, in the same dots.
      g.fillStyle = INK.cream
      g.beginPath()
      for (let row = 2; row < 8; row++)
        for (let col = 0; col * P * 0.5 <= w; col++) {
          if ((row + col) % 2) continue
          const x = w - col * P * 0.5
          const r = (1.5 - (row - 2) * 0.24) * (x > from ? 1 - (x - from) / SHADE : 1)
          if (r < 0.36) continue
          g.moveTo(x + r, row * P * 0.5)
          g.arc(x, row * P * 0.5, r, 0, 7)
        }
      g.fill()
      wear(g, INK.paper, 0, HOT, w, TALL - HOT, seed + 3, body === 'violet' ? 1 : 0.8)
      wear(g, edge, 0, HOT, w, TALL - HOT, seed + 9, 0.5)
    })
  }

  /** Two strands laid round each other: cream on top, red where it turns under. */
  private braid0(c: Cell) {
    this.on(c, g => {
      const mid = CORD_W / 2
      const strand = (y: number, grow: number) => {
        g.beginPath()
        g.ellipse(mid, y, 9.7 + grow, 4.5 + grow, -0.62, 0, 7)
        g.fill()
      }
      g.fillStyle = INK.paper
      for (let y = -TWIST; y < CORD_H + TWIST; y += TWIST) strand(y, 2.4)
      g.fillRect(mid - 6, 0, 12, CORD_H)
      for (let y = -TWIST; y < CORD_H + TWIST; y += TWIST) {
        g.fillStyle = INK.cream
        strand(y, 0)
        g.save()
        g.beginPath()
        g.moveTo(mid + 3.4, y - 12)
        g.lineTo(mid + 14, y - 12)
        g.lineTo(mid + 14, y + 8)
        g.lineTo(mid + 0.6, y + 8)
        g.clip()
        g.fillStyle = INK.red
        strand(y, 0)
        g.restore()
        // The threads in it.
        g.strokeStyle = INK.paper
        g.lineWidth = 0.8
        g.beginPath()
        g.moveTo(mid - 7.6, y + 4.4)
        g.quadraticCurveTo(mid - 2, y + 2.6, mid + 2, y - 1.8)
        g.stroke()
      }
    })
  }

  /** A small candle, square in section, turning on its wick: a light side and a dark one. */
  private dots0(c: Cell) {
    this.on(c, g => {
      for (let i = 0; i < SIDES; i++) {
        const a = ((i + 0.35) / SIDES) * (Math.PI / 2)
        const [left, right] = [8.2 * Math.cos(a), 6.2 * Math.sin(a)]
        const x = DOT_W * (i + 0.5) - (left + right) / 2
        const y = DOT_H / 2
        g.fillStyle = INK.paper
        g.fillRect(x - 2, y - 8.6, left + right + 4, 17.2)
        g.fillRect(DOT_W * (i + 0.5) - 2.6, y - 13, 5.2, 26)
        g.fillStyle = INK.cream
        g.fillRect(DOT_W * (i + 0.5) - 1, y - 11.6, 2, 23.2)
        g.fillRect(x, y - 6.8, left, 13.6)
        g.fillStyle = INK.violet
        g.fillRect(x + left, y - 6.8, right, 13.6)
        g.fillStyle = INK.cream
        g.fillRect(x + left, y - 6.8, right, 3)
      }
    })
  }

  /** Clumps of smoke, dark. The first has the light of the spark along the side towards it. */
  private puffs0(c: Cell, i: number) {
    this.strip = [PUFF * i, PUFF * (i + 1)]
    this.on(c, g => {
      const cy = PUFF * (i + 0.5)
      const d = dice(i * 5 + 2)
      // Balls round a middle, run together into one shape.
      const balls = [[0, 0, 25], ...Array.from({ length: 7 }, (_, k) => {
        const a = (k / 7) * Math.PI * 2 + d(-0.3, 0.3)
        const r = d(11, 17)
        return [Math.cos(a) * (42 - r), Math.sin(a) * (42 - r), r]
      })]
      const inside = (x: number, y: number) => balls.some(([bx, by, r]) => (x - bx) ** 2 + (y - by) ** 2 < r * r)
      for (const [ink, grow] of [[INK.paper, 1.8], [INK.far3, 0]] as const) {
        g.fillStyle = ink
        g.beginPath()
        for (const [bx, by, r] of balls) {
          g.moveTo(PUFF / 2 + bx + r + grow, cy + by)
          g.arc(PUFF / 2 + bx, cy + by, r + grow, 0, 7)
        }
        g.fill()
      }
      // Dots only along the rim: how near it is, looking one way for the dark side and the other for the light.
      const pitch = 4.6
      for (const [ink, lx, ly, far] of [[INK.paper, -0.72, 0.7, 17], [i ? '#5b554d' : INK.red, 0.8, -0.6, i ? 7 : 9]] as const) {
        g.fillStyle = ink
        g.beginPath()
        for (let row = 0; row * pitch * 0.5 < PUFF; row++)
          for (let col = 0; col * pitch * 0.5 < PUFF; col++) {
            if ((row + col) % 2) continue
            const [x, y] = [col * pitch * 0.5 - PUFF / 2, row * pitch * 0.5 - PUFF / 2]
            if (!inside(x, y)) continue
            let near = 0
            for (let k = 1; k <= 5; k++) if (!inside(x + (lx * far * k) / 5, y + (ly * far * k) / 5)) near++
            const dot = pitch * 0.53 * Math.sqrt(near / 5)
            if (dot < 0.5) continue
            g.moveTo(PUFF / 2 + x + dot, cy + y)
            g.arc(PUFF / 2 + x, cy + y, dot, 0, 7)
          }
        g.fill()
      }
    })
  }

  // ----------------------------------------------------------------- stamping

  /** A candle's body. `h` should be whole rows of dots: see `rows`. */
  body(g: G, body: Body, x: number, y: number, w: number, h: number, seed = 0) {
    const all = this.cells[body]
    const c = all.length > 1 && w <= NARROW ? all[Math.floor(hash(seed + 0.7) * NARROWS)] : all[all.length - 1]
    if (!c.made) {
      g.fillStyle = INKS[body][0]
      g.fillRect(x, y, w, h)
      return
    }
    const low = Math.min(LOW, h / 2)
    let [at, left] = [y, h - low]
    // On a screen this fine nobody can tell, and it is three times as quick without a graphics chip.
    g.imageSmoothingEnabled = !this.fine
    for (let sy = 0; left > 0.05; sy = HOT) {
      const part = Math.min(left, sy ? MID : HOT + MID)
      this.cut(g, c, x, at, w, sy, part + 0.6)
      at += part
      left -= part
    }
    this.cut(g, c, x, y + h - low, w, TALL - low, low)
    g.imageSmoothingEnabled = true
  }

  /** Any stretch of a body, from the middle of the sheet: bands, planks, lumps. */
  band(g: G, body: Body, x: number, y: number, w: number, h: number) {
    const all = this.cells[body]
    this.cut(g, all[all.length - 1], x, y, w, HOT + P * 3, h)
  }

  puff(g: G, x: number, y: number, r: number, which: number) {
    const k = this.scale
    if (!this.puffs.made) return
    g.imageSmoothingEnabled = !this.fine
    g.drawImage(this.art, this.puffs.x * k, PUFF * (which % 3) * k, PUFF * k, PUFF * k, x - r, y - r, r * 2, r * 2)
    g.imageSmoothingEnabled = true
  }

  /** Nothing but the shaded side of a green one. */
  shade(g: G, x: number, y: number, w: number, h: number) {
    const c = this.cells.mint[0]
    g.drawImage(this.art, (c.x + c.w - SHADE) * this.scale, (HOT + P * 3) * this.scale, SHADE * this.scale, h * this.scale, x, y, w, h)
  }

  /** From the right-hand side of a plate. Where it isn't wide enough, its plain part goes on again. */
  private cut(g: G, c: Cell, x: number, y: number, w: number, sy: number, h: number) {
    const k = this.scale
    const main = Math.min(w, c.w)
    let at = x + w - main
    g.drawImage(this.art, (c.x + c.w - main) * k, sy * k, main * k, h * k, at, y, main, h)
    while (at > x + 0.1) {
      const part = Math.min(at - x, c.w - SHADE - 8)
      at -= part
      g.drawImage(this.art, (c.x + c.w - SHADE - 8 - part) * k, sy * k, part * k, h * k, at, y, part + 0.5, h)
    }
  }

  /** A braided cord straight down from (x, from). `skip` is where in the twist it starts, so pieces of one cord join up. */
  cord(g: G, x: number, from: number, to: number, w: number, skip = 0) {
    const k = w / 16
    if (!this.rope.made) {
      g.fillStyle = INK.cream
      g.fillRect(x - w / 2, from, w, to - from)
      return
    }
    let sy = (skip / k) % CORD_H
    for (let y = from; y < to - 0.05; ) {
      const part = Math.min(to - y, (CORD_H - sy) * k)
      g.drawImage(this.art, this.rope.x * this.scale, sy * this.scale, CORD_W * this.scale, (part / k) * this.scale, x - (CORD_W / 2) * k, y, CORD_W * k, part + 0.3)
      y += part
      sy = 0
    }
  }

  /** A small candle with its middle at (x, y). `turn` counts quarter turns. */
  dot(g: G, x: number, y: number, turn: number, size = 1) {
    const i = Math.floor((turn - Math.floor(turn)) * SIDES)
    if (this.dots.made) g.drawImage(this.art, (this.dots.x + i * DOT_W) * this.scale, 0, DOT_W * this.scale, DOT_H * this.scale, x - (DOT_W / 2) * size, y - (DOT_H / 2) * size, DOT_W * size, DOT_H * size)
  }

  /** Something drawn once and kept: a board, a rug. */
  kept(key: string, w: number, h: number, draw: (g: G) => void): HTMLCanvasElement {
    let made = this.keeps.get(key)
    if (!made) {
      const [c, g] = sheet(w * this.scale, h * this.scale)
      g.scale(this.scale, this.scale)
      draw(g)
      made = c
      if (this.keeps.size > 48) this.keeps.delete(this.keeps.keys().next().value!)
      this.keeps.set(key, made)
    }
    return made
  }

  /** How wide some words are, for the size of a board. Only asked when a board is made. */
  private readonly wides = new Map<string, number>()
  width(text: string, size: number, weight = 800): number {
    const key = `${text}|${size}|${weight}`
    let w = this.wides.get(key)
    if (w === undefined) {
      this.pen.font = `${weight} ${size}px ${this.font}`
      w = this.pen.measureText(text).width
      this.wides.set(key, w)
    }
    return w
  }
}

/** The nearest whole number of rows of dots. */
export const rows = (h: number) => Math.max(1, Math.round(h / P)) * P
export const underInk = (body: Body) => INKS[body][2]

// -------------------------------------------------------------------- boards

const letters = (g: G, font: string, text: string, x: number, y: number, size: number, ink: string, weight = 800) => {
  g.font = `${weight} ${size}px ${font}`
  g.fillStyle = ink
  g.textAlign = 'left'
  g.textBaseline = 'alphabetic'
  g.fillText(text, x, y)
}

export function nail(g: G, x: number, y: number) {
  g.fillStyle = INK.paper
  g.beginPath()
  g.arc(x, y, 2.6, 0, 7)
  g.fill()
  g.fillStyle = INK.cream
  g.fillRect(x - 1.4, y - 1.5, 1.7, 1.4)
}

export interface Board {
  art: HTMLCanvasElement
  /** Its size with the space round it, and where the nail is. */
  w: number
  h: number
  nx: number
  ny: number
}

/** Room round a board for its shadow and its rough edges. */
const PAD = 5

/** Planks, a sheet of paper or a tin plate, with words on. One nail holds it, so it can swing. */
export function board(p: Plates, text: string): Board {
  const size = 19
  const way = Math.floor(hash(text.length * 3.1 + text.charCodeAt(1)) * 3)
  const inner = p.width(text, size) + 28
  const tall = way === 1 ? 46 : 38
  const [w, h] = [inner + PAD * 2, tall + PAD * 2]
  const art = p.kept(`board|${text}`, w, h, g => {
    const seed = text.length + text.charCodeAt(0)
    const [x, y] = [PAD, PAD]
    // The shadow it is printed with.
    g.fillStyle = INK.paper
    g.translate(2.6, 2.6)
    rough(g, x, y, inner, tall, seed)
    g.fill()
    g.translate(-2.6, -2.6)
    g.fillStyle = BOARD
    if (way === 1) {
      // Paper, with a corner that has come away.
      g.beginPath()
      for (const [px, py] of [[0, 1], [0.32, 0], [0.7, 1.4], [1, 0], [1, 0.62 * tall], [1 - 13 / inner, tall], [0.6, tall - 1.6], [0.25, tall], [0, tall - 1]]) g.lineTo(x + px * inner, y + py)
      g.closePath()
      g.fill()
      poly(g, '#9d9689', x + inner, y + 0.62 * tall, x + inner - 13, y + tall, x + inner - 15, y + 0.58 * tall)
      g.fillStyle = BOARD_DARK
      g.fillRect(x + 7, y + 6, inner - 14, 1.6)
      g.fillRect(x + 7, y + tall - 8, inner - 26, 1.6)
    } else {
      rough(g, x, y, inner, tall, seed)
      g.fill()
      g.save()
      g.clip()
      g.fillStyle = BOARD_DARK
      if (way === 0) {
        // Two planks and their grain.
        g.fillRect(x, y + tall / 2 - 0.9, inner, 1.8)
        const d = dice(seed)
        for (let i = 0; i < 7; i++) g.fillRect(x + d(-10, inner), y + d(3, tall - 3), d(16, 50), 0.9)
        g.fillRect(x + 12, y, 1.4, tall / 2)
        g.fillRect(x + inner - 20, y + tall / 2, 1.4, tall / 2)
      } else {
        g.lineWidth = 1.6
        g.strokeStyle = BOARD_DARK
        g.strokeRect(x + 4, y + 4, inner - 8, tall - 8)
      }
      g.fillStyle = '#9d9689'
      g.fillRect(x, y - 1, inner, 2.4)
      g.restore()
    }
    letters(g, p.font, text, x + 14, y + tall / 2 + size * 0.36, size, INK.paper)
    wear(g, BOARD, x + 8, y + 8, inner - 16, tall - 16, seed + 5, 6)
    wear(g, INK.paper, x, y, inner, tall, seed, 2)
    if (way !== 1) for (const nx of [x + 6.5, x + inner - 6.5]) nail(g, nx, y + tall / 2)
  })
  return { art, w, h, nx: w / 2, ny: PAD + 6 }
}

/** The lesson's boards: cream, because they are worth reading, with the key as a key. */
export function lessonBoard(p: Plates, key: string, what: string): Board {
  const [kw, ww] = [p.width(key, 26), p.width(what, 16, 700)]
  const inner = Math.max(kw + 24, ww) + 30
  const tall = 82
  const [w, h] = [inner + PAD * 2, tall + PAD * 2]
  const art = p.kept(`lesson|${key}|${what}`, w, h, g => {
    const [x, y] = [PAD, PAD]
    g.translate(3.4, 3.4)
    g.fillStyle = INK.violet
    rough(g, x, y, inner, tall, 7)
    g.fill()
    g.translate(-3.4, -3.4)
    g.fillStyle = INK.cream
    rough(g, x, y, inner, tall, 7)
    g.fill()
    const cap = kw + 24
    const cx = x + (inner - cap) / 2
    g.fillStyle = INK.red
    g.beginPath()
    g.roundRect(cx, y + 12, cap, 40, 6)
    g.fill()
    g.fillStyle = INK.paper
    g.beginPath()
    g.roundRect(cx, y + 9, cap, 37, 6)
    g.fill()
    letters(g, p.font, key, cx + 12, y + 37, 26, INK.cream)
    letters(g, p.font, what, x + (inner - ww) / 2, y + 71, 16, INK.paper, 700)
    wear(g, INK.cream, cx, y + 9, cap, 37, 3, 3)
    wear(g, BOARD, x, y, inner, tall, 8, 1.4)
    for (const nx of [x + 7, x + inner - 7]) nail(g, nx, y + 7)
  })
  return { art, w, h, nx: w / 2, ny: PAD + 4 }
}

/** A board cut to a point, for where the road splits. */
export function arrow(p: Plates, ink: string, what: string, more: string, up: boolean): Board {
  const [w, h] = [208, 70]
  const art = p.kept(`arrow|${what}`, w, h, g => {
    const shape = (dx: number) => {
      g.beginPath()
      for (const [px, py] of [[6, 7], [70, 5.6], [160, 7], [197, 33], [161, 59], [80, 60.4], [7, 59], [16, 33]]) g.lineTo(px + dx, py + dx)
      g.closePath()
      g.fill()
    }
    g.fillStyle = up ? INK.violet : INK.paper
    shape(3.6)
    g.fillStyle = ink
    shape(0)
    g.fillStyle = INK.paper
    g.fillRect(24, 11, 128, 1.8)
    letters(g, p.font, what, 24, 37, 25, INK.paper)
    letters(g, p.font, more, 25, 52, 13, INK.paper, 700)
    // The chance of it: more of these is more.
    for (let i = 0; i < (up ? 3 : 1); i++) poly(g, INK.paper, 162 + i * 8, 25, 170 + i * 8, 33, 162 + i * 8, 41, 162 + i * 8, 36, 165 + i * 8, 33, 162 + i * 8, 30)
    wear(g, ink, 20, 14, 140, 42, 4, 2.4)
    wear(g, INK.paper, 6, 6, 170, 52, up ? 11 : 19, 1.6)
    nail(g, 52, 12)
  })
  return { art, w, h, nx: 52, ny: 12 }
}

/** A post in the ground: out of true, darker on its right, with a cut end. */
export function post(g: G, x: number, top: number, foot: number, w = 6) {
  g.fillStyle = INK.paper
  g.fillRect(x - w / 2 - 1.6, top - 1.6, w + 3.2, foot - top + 1.6)
  g.fillStyle = POST
  g.fillRect(x - w / 2, top, w, foot - top)
  g.fillStyle = BOARD_DARK
  g.fillRect(x - w / 2, top, w * 0.4, foot - top)
}

// ---------------------------------------------------------------------- rugs

export const RUG_H = 66

/** A rug as it hangs over the front of a box: a border, a field and what is woven into it. Three of them. */
export function rug(p: Plates, w: number, seed: number): HTMLCanvasElement {
  const way = Math.floor(hash(seed + 3.3) * 3)
  const wide = Math.round(w / 6) * 6
  return p.kept(`rug|${way}|${wide}`, wide, RUG_H, g => {
    const [field, trim, dark] = [[INK.red, INK.cream, INK.violet], [INK.violet, INK.cream, INK.red], [INK.red, INK.amber, INK.violetDeep]][way]
    const deep = RUG_H - 9
    g.fillStyle = INK.paper
    g.fillRect(0, 0, wide, deep + 1.6)
    // Threads along the bottom, some of them gone.
    const d = dice(seed)
    g.fillStyle = trim
    for (let x = 2.5; x < wide - 2; x += 3.6) if (hash(x) > 0.12) g.fillRect(x, deep - 1, 1.7, d(6, 9.4))
    g.fillStyle = field
    g.fillRect(1.6, 0, wide - 3.2, deep)
    // The border: a dark band with teeth along it, between two pale lines.
    g.fillStyle = dark
    g.fillRect(4.6, 0, 10, deep - 3)
    g.fillRect(wide - 14.6, 0, 10, deep - 3)
    g.fillRect(4.6, deep - 13, wide - 9.2, 10)
    g.fillStyle = trim
    g.fillRect(3.4, 0, 1.6, deep - 2)
    g.fillRect(wide - 5, 0, 1.6, deep - 2)
    g.fillRect(3.4, deep - 3.4, wide - 6.8, 1.6)
    g.fillRect(15, 0, 1.6, deep - 13.4)
    g.fillRect(wide - 16.6, 0, 1.6, deep - 13.4)
    g.fillRect(15, deep - 15, wide - 30, 1.6)
    g.beginPath()
    const n = Math.round((wide - 14) / 9)
    for (let i = 0; i < n; i++) {
      const x = 7 + ((wide - 14) * i) / n
      g.moveTo(x, deep - 5)
      g.lineTo(x + 4.2, deep - 11.4)
      g.lineTo(x + 8.4, deep - 5)
    }
    for (const x of [9.6, wide - 9.6]) for (let y = 4; y < deep - 17; y += 9) {
      g.moveTo(x - 3, y + 3.4)
      g.lineTo(x, y)
      g.lineTo(x + 3, y + 3.4)
      g.lineTo(x, y + 6.8)
    }
    g.fill()
    const [left, right, mid] = [20, wide - 20, (deep - 15) / 2]
    const gem = (x: number, y: number, r: number, ink: string, squash = 1) => poly(g, ink, x - r, y, x, y - r * squash, x + r, y, x, y + r * squash)
    if (way === 1) {
      // Bands of steps, as woven in the hills.
      const each = (right - left) / Math.max(2, Math.round((right - left) / 24))
      for (let x = left; x < right - 1; x += each) {
        for (const [k, ink] of [[1, trim], [0.68, INK.red], [0.34, INK.paper]] as const) {
          const half = (each / 2) * k
          g.fillStyle = ink
          for (let s = 0; s < 3; s++) g.fillRect(x + each / 2 - half + (half * s) / 3, mid - 17 * k + s * 0 + (s * 17 * k) / 3 - 1, 2 * (half - (half * s) / 3), 2 * (17 * k - (s * 17 * k) / 3) * 0.5 + 2)
        }
        gem(x + each / 2, mid + 12, 4, trim)
      }
    } else {
      // Medallions with a jewel in each, and something small between them.
      const each = (right - left) / Math.max(1, Math.round((right - left) / 46))
      for (let x = left + each / 2; x < right; x += each) {
        gem(x, mid, 20, trim, 0.98)
        gem(x, mid, 16, dark, 0.98)
        gem(x, mid, 10, way ? INK.red : trim, 0.98)
        gem(x, mid, 5.4, way ? trim : INK.red, 0.98)
        for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) gem(x + dx * 14, mid + dy * 14, 2.4, trim)
      }
      for (let x = left + each; x < right - 4; x += each) {
        gem(x, mid - 11, 4.4, trim)
        gem(x, mid + 11, 4.4, trim)
        gem(x, mid, 3, way ? INK.cream : INK.violet)
      }
    }
    wear(g, INK.paper, 2, 0, wide - 4, deep, seed + 2, 2.2)
  })
}

// ---------------------------------------------------------------- small parts

/** Arrows going up inside a body, `run` of a step along. They grow in at the bottom and out at the top. */
export function chevrons(g: G, ink: string, x: number, top: number, wide: number, tall: number, step: number, run: number) {
  const n = Math.max(2, Math.floor(tall / step))
  g.fillStyle = ink
  g.beginPath()
  for (let i = 0; i < n; i++) {
    const u = (i + run) / n
    const k = Math.min(1, u * 3.4, (1 - u) * 3.4)
    if (k < 0.06) continue
    const y = top + tall * (1 - u)
    const [half, rise, fat] = [wide * k, wide * 0.52 * k, 9 * k]
    g.moveTo(x - half, y + rise * 0.5)
    g.lineTo(x, y - rise * 0.5)
    g.lineTo(x + half, y + rise * 0.5)
    g.lineTo(x + half, y + rise * 0.5 + fat)
    g.lineTo(x, y - rise * 0.5 + fat)
    g.lineTo(x - half, y + rise * 0.5 + fat)
  }
  g.fill()
}

/** The end of something burning: two drawings, taken in turns. */
export function sputter(g: G, x: number, y: number, r: number, beat: number) {
  burst(g, x, y, r, 8, beat * 1.3 + 0.2, INK.amber, 0.4)
  burst(g, x, y, r * 0.52, 7, beat * 1.3 + 0.9, INK.cream, 0.5)
}

/** A round seal with a cut edge, about (0, 0). Made once. */
const seals = new Map<number, Path2D>()
export function seal(r: number): Path2D {
  let path = seals.get(r)
  if (!path) {
    path = new Path2D()
    const n = 15
    for (let i = 0; i < n * 2; i++) {
      const a = (i / (n * 2)) * Math.PI * 2
      const at = i % 2 ? r * 0.9 : r
      path.lineTo(Math.cos(a) * at, Math.sin(a) * at)
    }
    path.closePath()
    seals.set(r, path)
  }
  return path
}

// ------------------------------------------------------------------- candles

/** What every drawing here is made with. */
export interface Press {
  g: G
  p: Plates
  t: number
  still: boolean
}

/** What a candle looks like for as long as it lives. */
export interface Look {
  /** The road stops here, or drops: that corner is marked. */
  l: boolean
  r: boolean
  /** How far the cream slipped when it was printed. */
  slip: number
  /** How long the wick below it is. */
  long: number
  /** The first of its kind in a row. */
  first: boolean
}

const EDGE = 4.4
/** Paper round everything that stands in front. */
const KEY = 2.4

/** The top edge: where feet go. Always cream, always drawn last. */
export function edge(g: G, x: number, y: number, w: number, look: Look | null) {
  g.fillStyle = INK.cream
  g.fillRect(x + (look?.slip ?? 0) - 0.4, y, w + 0.8, EDGE)
  if (look?.l) g.fillRect(x - 0.4, y, 3.8, 15)
  if (look?.r) g.fillRect(x + w - 3.4, y, 3.8, 15)
}

/** The wick under a body. It bends when something shakes it. */
export function wick(g: G, x: number, y: number, long: number, ink: string, bend = 0) {
  if (Math.abs(bend) < 0.6) {
    g.fillStyle = INK.paper
    g.fillRect(x - 4.4, y, 8.8, long + 2)
    g.fillStyle = ink
    g.fillRect(x - 2.4, y - 1, 4.8, long)
    g.fillStyle = INK.paper
    g.fillRect(x + 0.8, y, 1.6, long)
    return
  }
  g.lineCap = 'butt'
  for (const [fat, as] of [[8.8, INK.paper], [4.8, ink]] as const) {
    g.strokeStyle = as
    g.lineWidth = fat
    g.beginPath()
    g.moveTo(x, y - 1)
    g.quadraticCurveTo(x - bend * 0.5, y + long * 0.55, x + bend, y + long)
    g.stroke()
  }
}

/** A body with paper round it and the other plate showing down its left side, where the two did not quite meet. */
export function body(at: Press, as: Body, x: number, y: number, w: number, h: number, seed: number) {
  const { g, p } = at
  // Only the rim of either shows, so only the rim is painted: the road is most of the screen.
  g.fillStyle = INK.paper
  g.fillRect(x - KEY, y, KEY + 1.5, h + KEY)
  g.fillRect(x + w - 1.5, y, KEY + 1.5, h + KEY)
  g.fillRect(x, y + h - 1.5, w, KEY + 1.5)
  // Every one of them slipped a little differently.
  const [dx, dy] = [0.5 + hash(seed + 0.2) * 1.6, hash(seed + 0.8) * 2.4 - 1]
  g.fillStyle = underInk(as)
  g.fillRect(x - dx, y + 9, dx + 1.5, h - 9 + Math.max(0, dy))
  if (dy > 0) g.fillRect(x, y + h - 1.5, w * 0.8, dy + 1.5)
  p.body(g, as, x, y, w, h, seed)
}

/** One that has only ever gone up: green, with a streak of light down it. The ones that lift have arrows on. */
export function leaf(at: Press, x: number, y: number, w: number, h: number, seed: number) {
  body(at, 'mint', x, y, w, h, seed)
  at.g.fillStyle = INK.cream
  at.g.fillRect(x + 6, y + 14, 2.2, Math.min(h - 24, 30 + hash(seed + 7) * 90))
}

/** A candle like any other. Some have a streak of light on them, some a stencil a shade darker. */
export function plain(at: Press, x: number, y: number, w: number, h: number, seed: number) {
  const { g } = at
  body(at, 'violet', x, y, w, h, seed)
  const kind = hash(seed + 7)
  if (kind > 0.52) {
    // The light down its side, gone in the middle where the ink was thin.
    const long = Math.min(h - 40, 34 + hash(seed) * 80)
    g.fillStyle = INK.cream
    g.fillRect(x + 6, y + 14, 2.2, long * 0.62)
    g.fillRect(x + 6, y + 18 + long * 0.62, 2.2, long * 0.3)
  } else if (kind < 0.2 && h > 90 && w > 50) {
    const [cx, cy] = [x + (w - 22) / 2 + 2, y + 46]
    g.fillStyle = INK.violetDeep
    if (kind < 0.07) for (let i = 0; i < 3; i++) g.fillRect(x + 9, cy - 12 + i * 11, w - 42, 5.4)
    else if (kind < 0.14) poly(g, INK.violetDeep, cx - 11, cy + 8, cx, cy - 11, cx + 11, cy + 8)
    else poly(g, INK.violetDeep, cx - 9, cy, cx, cy - 13, cx + 9, cy, cx, cy + 13)
  }
}

/** Orders to sell, laid like bricks, with what they are painted down the side. */
export function wall(at: Press, x: number, y: number, w: number, h: number, seed: number, label: string | null) {
  const { g, p } = at
  body(at, 'violet', x, y, w, h, seed)
  const course = 26.4
  g.fillStyle = INK.paper
  g.beginPath()
  for (let i = 1; i * course < h - 12; i++) {
    const by = y + 4 + i * course
    g.rect(x, by, w - STRIP, 2)
    for (const jx of i % 2 ? [0.3, 0.72] : [0.12, 0.52]) g.rect(x + jx * w, by - course + 2, 2, course - 2)
  }
  g.fill()
  // Worn pale where feet have been up it before.
  g.fillStyle = INK.cream
  g.beginPath()
  for (let i = 1; i * course < h - 40; i++) g.rect(x, y + 14 + i * course, 5 + hash(seed + i) * 8, 2.6)
  g.fill()
  if (!label) return
  const size = Math.min(34, (h - 70) / (label.length * 0.62))
  const [long, tall] = [p.width(label, size) + 24, size * 1.24]
  const art = p.kept(`wall|${label}|${Math.round(size)}`, long + 6, tall + 6, b => {
    b.fillStyle = INK.red
    b.fillRect(4.4, 4.4, long, tall)
    b.fillStyle = INK.paper
    rough(b, 1.6, 1.6, long, tall, label.length, 1)
    b.fill()
    letters(b, p.font, label, 13.6, 1.6 + tall / 2 + size * 0.355, size, INK.cream)
    wear(b, INK.paper, 8, 4, long - 12, tall - 6, label.length + 3, 5)
  })
  g.save()
  g.translate(x + w * 0.42, y + 30)
  g.rotate(Math.PI / 2)
  g.drawImage(art, 0, -tall / 2 - 3, long + 6, tall + 6)
  g.restore()
}

/**
 * A stick of dynamite to run over. `away` is how many seconds off the runner is:
 * its fuse has burned down by the time they get there. `lit` runs from 0 to 1
 * between the first foot on it and the bang, and is below 0 until then.
 */
export function dynamite(at: Press, x: number, y: number, w: number, h: number, seed: number, long: number, away: number, lit: number, label: string | null) {
  const { g, p, t, still } = at
  const beat = still ? 0 : Math.floor(t * 12)
  // The fuse hangs where a wick would.
  const left = lit >= 0 ? 0 : Math.max(0.08, Math.min(1, away / 1.2))
  const mid = x + w / 2
  if (lit < 0) {
    const fuse = (long + 18) * left
    g.save()
    g.translate(mid, y + h - 2)
    if (!still) g.rotate(Math.sin(t * 2.1 + seed) * 0.06)
    p.cord(g, 0, 0, fuse, 8)
    if (away < 1.2 && !still) sputter(g, 0, fuse + 2, 13 - left * 2 + (beat % 2) * 2.4, beat + seed)
    g.restore()
  }
  body(at, 'red', x, y, w, h, seed)
  // Under the edge, stripes: this will not hold.
  g.fillStyle = INK.paper
  g.beginPath()
  const step = 15
  for (let sx = x - 4; sx < x + w - 2; sx += step) {
    const [a, b] = [Math.max(x, sx), Math.min(x + w, sx + 7)]
    g.moveTo(a, y + 14)
    g.lineTo(Math.min(x + w, a + 8), y + EDGE)
    g.lineTo(Math.min(x + w, b + 8), y + EDGE)
    g.lineTo(b, y + 14)
  }
  g.rect(x, y + 14, w, 2.2)
  g.fill()
  g.fillStyle = INK.cream
  g.fillRect(x + 7, y + 20, 3, h - 30)
  for (const by of [y + 24, y + h - 27]) {
    g.fillStyle = INK.paper
    g.fillRect(x - 4, by - 2, w + 8, 15)
    p.band(g, 'red', x - 2, by, w + 4, 11)
    g.fillStyle = INK.cream
    g.fillRect(x + 7, by, 3, 11)
  }
  // Fire in the cracks.
  if (lit >= 0) splits(g, x, y, w, h, Math.min(1, lit * 1.5), seed, beat % 2 ? INK.amber : INK.cream)
  // On top of the cracks, or nobody gets to read it.
  if (label) {
    const size = Math.min(27, (w - 30) / (label.length * 0.66))
    const long2 = p.width(label, size)
    const art = p.kept(`red|${label}|${Math.round(size)}`, long2 + 8, size * 1.3, b => {
      letters(b, p.font, label, 5.4, size + 1.4, size, INK.paper)
      letters(b, p.font, label, 3.4, size, size, INK.cream)
      wear(b, INK.red, 4, 2, long2, size, 4, 6)
    })
    g.drawImage(art, mid - long2 / 2 - 4, y + 46, long2 + 8, size * 1.3)
  }
}

/** Cracks running down from where it was trodden on, dark, or with fire in them. */
export function splits(g: G, x: number, y: number, w: number, h: number, k: number, seed: number, fire: string | null) {
  const ways = Math.max(3, Math.round(w / 34))
  const trace = (fat: number, ink: string, most = 6) => {
    g.strokeStyle = ink
    g.lineWidth = fat
    g.lineJoin = 'miter'
    g.lineCap = 'butt'
    g.beginPath()
    for (let j = 0; j < ways; j++) {
      let [cx, cy] = [x + (w * (j + 0.4 + hash(seed + j) * 0.4)) / ways, y + 4]
      g.moveTo(cx, cy)
      const n = Math.min(most, Math.ceil(6 * k))
      for (let i = 0; i < n; i++) {
        cx = Math.max(x + 3, Math.min(x + w - 3, cx + (hash(seed + j * 7 + i) - 0.5) * 38))
        cy = Math.min(y + h - 5, cy + Math.min(26, (h / 6) * (0.6 + hash(seed + i + j) * 0.8)))
        g.lineTo(cx, cy)
        // Every other turn it forks.
        if (i % 2 && fat > 1) {
          g.lineTo(Math.max(x + 2, Math.min(x + w - 2, cx + (hash(seed + i * 3 + j) - 0.5) * 30)), cy + 9)
          g.moveTo(cx, cy)
        }
      }
    }
    g.stroke()
  }
  trace(fire ? 5.4 : 3.2, INK.paper)
  if (!fire) return
  trace(2.6, fire)
  trace(5, fire, 2)
}

/** A green one: arrows going up it, faster once it is on its way. `p` is how far up it is, below 0 while it waits. */
export function rising(at: Press, x: number, y: number, w: number, h: number, seed: number, p: number, lag: number) {
  const { g, t, still } = at
  const going = p >= 0 && p < 1
  if (going && !still) {
    // Streaks left hanging under it.
    const beat = Math.floor(t * 24)
    g.fillStyle = INK.mint
    g.beginPath()
    const n = Math.round(w / 26)
    for (let i = 0; i < n; i++) {
      const [sx, fat] = [x + 8 + ((w - 24) * (i + hash(i + 0.3) * 0.5)) / n, i % 3 ? 5 : 11]
      g.moveTo(sx, y + h + 6)
      g.lineTo(sx + fat, y + h + 6)
      g.lineTo(sx + fat / 2, y + h + 6 + lag * 0.4 + (60 + hash(i + beat) * 100) * (1 - p))
    }
    g.fill()
  }
  body(at, 'mint', x, y, w, h, seed)
  const mid = x + (w - 14) / 2
  const wide = Math.min(30, w * 0.24)
  const run = still ? 0.5 : going ? (t * 5) % 1 : (t * 1.5) % 1
  chevrons(g, INK.paper, mid, y + 24, wide, Math.min(h - 44, 96), 21, run)
}

/** How something springs past where it is going and comes back to it. `u` runs from 0 to 1. */
export const over = (u: number, by = 1.5) => 1 + (by + 1) * (u - 1) ** 3 + by * (u - 1) ** 2

const DARK_MINT = '#1c5c38'

/**
 * The god candle. It waits with rays behind it, like something on an altar.
 * Then it goes: a pillar out through the top of the sheet, and others up beside it.
 * `age` is seconds since it was trodden on, or below 0.
 */
export function pillar(at: Press, x: number, y: number, w: number, deep: number, seed: number, age: number): number {
  const { g, t, still } = at
  const mid = x + w / 2
  if (age < 0) {
    const beat = still ? 0 : Math.floor(t * 5)
    g.fillStyle = DARK_MINT
    g.beginPath()
    for (let i = 0; i < 9; i++) {
      const a = -Math.PI * (0.1 + (0.8 * i) / 8)
      const r = (i + beat) % 2 ? 190 : 140
      g.moveTo(mid + Math.cos(a) * 66 - Math.sin(a) * 3, y + Math.sin(a) * 44 + Math.cos(a) * 3)
      g.lineTo(mid + Math.cos(a - 0.05) * r, y + Math.sin(a - 0.05) * r)
      g.lineTo(mid + Math.cos(a + 0.05) * r, y + Math.sin(a + 0.05) * r)
      g.lineTo(mid + Math.cos(a) * 66 + Math.sin(a) * 3, y + Math.sin(a) * 44 - Math.cos(a) * 3)
    }
    g.fill()
    const h = rows(deep - y)
    body(at, 'mint', x, y, w, h, seed)
    g.fillStyle = INK.cream
    g.fillRect(x + 7, y + 14, 3, h - 26)
    chevrons(g, INK.cream, x + (w - 10) / 2, y + 16, 27, h - 30, 24, still ? 0.5 : (t * 2.6) % 1)
    return y
  }
  const TOP = still ? 360 : 860
  const rise = (after: number, most: number) => (still ? most : most * Math.max(0, over(Math.min(1, Math.max(0, age - after) / 0.36), 0.9)))
  // The others, behind it.
  if (!still)
    for (const [dx, k, after, fat] of [[-132, 0.34, 0.1, 40], [-70, 0.62, 0.05, 52], [w + 14, 0.7, 0.06, 52], [w + 76, 0.44, 0.12, 44], [w + 130, 0.24, 0.17, 36]] as const) {
      const up = rise(after, TOP * k)
      if (up < 8) continue
      wick(g, x + dx + fat / 2, y - up - 46, 50, INK.mint)
      body(at, 'mint', x + dx, y - up, fat, rows(up + 60), seed + dx)
      edge(g, x + dx, y - up, fat, null)
    }
  const crouch = age < 0.05 && !still
  const top = crouch ? y + 9 : y - rise(0.04, TOP)
  const [bx, bw] = crouch ? [x - 5, w + 10] : [x, w]
  if (!crouch && !still) wick(g, mid, top - 120, 122, INK.mint)
  const h = rows(deep - top)
  body(at, 'mint', bx, top, bw, h, seed)
  // A white-hot core, narrower with every beat.
  const beat = Math.floor(age * 14)
  const core = still ? 0 : [34, 26, 30, 20, 22, 14, 14, 9][beat] ?? 6
  if (core) {
    g.fillStyle = INK.cream
    g.fillRect(mid - core / 2 - 5, top + 10, core, h - 14)
    if (beat < 7) for (let sy = (1 - ((age * 3.4) % 1)) * 173; sy < h - 10; sy += 173) g.fillRect(bx, top + sy, bw - 8, 9 - beat)
  }
  chevrons(g, INK.paper, mid - 5, top + 20, 27, Math.min(h - 40, 420), 30, still ? 0.5 : (age * (age < 0.6 ? 7 : 2.6)) % 1)
  if (!still && beat < 4) {
    burst(g, mid, y + 26, [210, 260, 200, 120][beat], 15, seed + beat, INK.mint, 0.4)
    burst(g, mid, y + 26, [150, 170, 110, 60][beat], 13, seed + beat + 0.4, INK.cream, 0.42)
  }
  // Air going up past it.
  if (!still && age < 0.55) {
    g.fillStyle = INK.cream
    for (let i = 0; i < 10; i++) {
      const lx = x - 170 + hash(i + beat * 0.7) * (w + 340)
      const long = 90 + hash(i + 0.4) * 170
      g.fillRect(lx, y - ((hash(i * 1.7) * 700 + age * 1900) % 900), i % 2 ? 2 : 3.4, long * (1 - age / 0.55))
    }
  }
  return top
}

/** What is under a dead cat: a slab on a spring. `age` as above. Gives back where the top of the slab is. */
export function coil(at: Press, x: number, y: number, w: number, deep: number, age: number): number {
  const { g, still } = at
  const gone = age < 0 ? 0 : still ? 1 : Math.min(1, age / 0.03)
  const up = age < 0 ? 0 : still ? 130 : age < 0.035 ? -9 : 175 * (1 - Math.exp(-(age - 0.035) * 4.6) * Math.cos((age - 0.035) * 21))
  const top = y - up
  const foot = deep - 34
  const lean = age > 0 && !still ? Math.sin(age * 17) * 9 * Math.exp(-age * 2.4) : 0
  const turns = 5
  const [l, r] = [x + 18, x + w - 18]
  const each = (foot - top - 16) / turns
  const zig = (front: boolean, fat: number, ink: string) => {
    g.strokeStyle = ink
    g.lineWidth = fat
    g.beginPath()
    for (let i = 0; i < turns; i++) {
      const [a, b] = [top + 16 + i * each, top + 16 + (i + 0.5) * each]
      const tilt = (n: number) => lean * (1 - (n - top) / (foot - top))
      if (front) {
        g.moveTo(l + tilt(a), a)
        g.lineTo(r + tilt(b), b)
      } else {
        g.moveTo(r + tilt(b), b)
        g.lineTo(l + tilt(b + each * 0.5), b + each * 0.5)
      }
    }
    g.stroke()
  }
  g.lineCap = 'round'
  zig(false, 11, INK.paper)
  zig(false, 6.4, BOARD_DARK)
  zig(true, 16, INK.paper)
  zig(true, 11, INK.cream)
  g.translate(0, 2.6)
  zig(true, 3, INK.violet)
  g.translate(0, -2.6)
  g.lineCap = 'butt'
  // The foot it stands on, and the slab.
  g.fillStyle = INK.paper
  g.fillRect(x + 4, foot - 2, w - 8, 38)
  at.p.body(g, 'violet', x + 6.4, foot, w - 12.8, rows(33), 2)
  g.fillStyle = INK.paper
  g.fillRect(x + lean - KEY, top - 1, w + KEY * 2, 22)
  at.p.band(g, 'violet', x + lean, top + 3, w, 15)
  g.fillStyle = INK.cream
  g.fillRect(x + lean, top, w, EDGE + 1)
  if (gone && !still && age < 0.16) burst(g, x + w / 2, y + 8, 96 - age * 300, 13, 2 + Math.floor(age * 18), INK.cream, 0.45)
  return top
}

/** An empty box, which is what the rug was for. */
export function crate(at: Press, x: number, y: number, w: number, h: number) {
  const { g, p } = at
  g.fillStyle = INK.paper
  g.fillRect(x - KEY, y, w + KEY * 2, h + KEY)
  g.fillStyle = '#45404a'
  g.fillRect(x, y, w, h)
  // Slats, with nothing between them.
  g.fillStyle = INK.paper
  g.beginPath()
  for (let sy = y + 20; sy < y + h - 8; sy += 24) g.rect(x + 8, sy, w - 16, 12)
  g.fill()
  g.fillStyle = '#5a5460'
  g.fillRect(x, y, 7, h)
  g.fillRect(x + w - 7, y, 7, h)
  const text = 'NOT LOCKED'
  const size = 15
  const long = p.width(text, size)
  if (h < 98) return
  const art = p.kept('crate', long + 18, 24, b => {
    b.fillStyle = INK.paper
    rough(b, 1, 1, long + 16, 22, 3, 0.8)
    b.fill()
    b.fillStyle = BOARD
    rough(b, 2.6, 2.6, long + 12.8, 18.8, 5, 0.8)
    b.fill()
    letters(b, p.font, text, 9, 17.4, size, INK.paper)
    wear(b, BOARD, 6, 4, long, 16, 4, 7)
  })
  g.save()
  g.translate(x + w / 2, y + 82)
  g.rotate(-0.05)
  g.drawImage(art, -(long + 18) / 2, -12, long + 18, 24)
  g.restore()
}

/** The rug itself. `age` is how long ago it was pulled, or below 0: then it goes like a whip, front end first. */
export function rugOver(at: Press, x: number, y: number, w: number, seed: number, age: number) {
  const { g, p, still } = at
  const art = rug(p, w + 12, seed)
  const [rx, rw] = [x - 6, w + 12]
  if (age <= 0 || still) {
    if (age > 0.4) return
    g.drawImage(art, rx, y, rw, RUG_H)
    edge(g, rx, y, rw, null)
    return
  }
  const n = 24
  const each = rw / n
  const k = art.width / rw
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n
    // Each part starts when the part in front of it has.
    const a = Math.max(0, age - (1 - u) * 0.07)
    const wave = Math.min(1, a * 9)
    const dx = 760 * a + 2300 * a * a
    const dy = -wave * (24 + 560 * a) + Math.sin(u * 7.4 - age * 30) * 17 * wave
    const next = Math.sin((u + 1 / n) * 7.4 - age * 30) * 17 * wave - Math.sin(u * 7.4 - age * 30) * 17 * wave
    const flat = 1 - 0.42 * wave
    g.save()
    g.transform(1, next / each, 0, 1, rx + i * each + dx, y + dy)
    g.drawImage(art, i * each * k, 0, each * k, art.height, 0, 0, each * 1.12 + dx * 0.02, RUG_H * flat)
    // Once it is off the ground nobody can stand on it, so it loses the cream.
    if (wave < 0.4) {
      g.fillStyle = INK.cream
      g.fillRect(0, 0, each * 1.12, EDGE)
    }
    g.restore()
  }
}

/** A second storey: a candle on its side, joined to the next by its wick. `prize` when only a clean kick gets up there. */
export function plank(at: Press, x: number, y: number, w: number, h: number, seed: number, look: Look, prize: boolean) {
  const { g, p } = at
  const ink = prize ? INK.amber : INK.violet
  const mid = y + h * 0.56
  g.fillStyle = INK.paper
  g.fillRect(x - KEY, y, w + KEY * 2, h + KEY)
  g.fillRect(look.l ? x - 15 : x - 5, mid - 4.6, w + (look.l ? 15 : 5) + (look.r ? 15 : 5), 9.2)
  g.fillStyle = ink
  if (look.l) g.fillRect(x - 13, mid - 2.4, 13, 4.8)
  g.fillRect(x + w, mid - 2.4, look.r ? 13 : 7, 4.8)
  g.fillStyle = underInk(prize ? 'amber' : 'violet')
  g.fillRect(x - 1.5, y + 7, w, h - 5.4)
  if (prize) p.band(g, 'amber', x, y, w, h)
  else p.body(g, 'violet', x, y, w, h, seed)
  edge(g, x, y, w, look)
}

/** A board where it hangs: turned about its nail. */
export function hung(g: G, b: Board, x: number, y: number, turn: number, k = 1) {
  g.save()
  g.translate(x, y)
  g.rotate(turn)
  g.drawImage(b.art, -b.nx * k, -b.ny * k, b.w * k, b.h * k)
  g.restore()
}

/** A lump of a candle that has come apart: broken across the bottom, the top, or both. */
export function lump(at: Press, as: Body | null, x: number, y: number, w: number, h: number, seed: number, head: boolean, foot: boolean) {
  const { g, p } = at
  const ink = as ? INK[as] : '#45404a'
  g.fillStyle = INK.paper
  g.fillRect(x - KEY, y - (head ? 0 : 2), w + KEY * 2, h + 4)
  if (as) p.body(g, as, x, y, w, rows(h), seed)
  else {
    g.fillStyle = ink
    g.fillRect(x, y, w, h)
  }
  g.fillStyle = ink
  g.beginPath()
  const n = 4
  for (const [on, by, way] of [[!head, y + 0.5, -1], [!foot, y + rows(h) - 0.5, 1]] as const) {
    if (!on) continue
    for (let i = 0; i < n; i++) {
      const tall = (4 + hash(seed + i * 3 + way) * 11) * way
      g.moveTo(x + (w * i) / n, by)
      g.lineTo(x + (w * (i + 0.3 + hash(seed + i) * 0.4)) / n, by + tall)
      g.lineTo(x + (w * (i + 1)) / n, by)
    }
  }
  g.fill()
  if (head) edge(g, x, y, w, null)
}

export const BANNER_W = 172
export const BANNER_H = 50
/** Across the finish: amber, with squares above and below the words. */
export function banner(p: Plates, text: string): HTMLCanvasElement {
  return p.kept(`banner|${text}`, BANNER_W, BANNER_H, g => {
    g.fillStyle = INK.paper
    rough(g, 5, 5, 163, 41, 5)
    g.fill()
    g.fillStyle = INK.amber
    rough(g, 2.4, 2.4, 162, 41, 5)
    g.fill()
    g.fillStyle = INK.paper
    for (let i = 0; i < 27; i++) {
      g.fillRect(3 + i * 6, 3 + (i % 2) * 3.4, 6, 3.4)
      g.fillRect(3 + i * 6, 36 + (i % 2) * 3.4, 6, 3.4)
    }
    const size = 21
    letters(g, p.font, text, 2 + (162 - p.width(text, size)) / 2, 30.4, size, INK.paper)
    wear(g, INK.amber, 20, 12, 120, 22, 6, 5)
    nail(g, 8, 23)
    nail(g, 159, 23)
  })
}
