import type { Figure } from './figure'
import { INK } from './prints'
import type { Treats } from './treats'
import type { Candle, Run } from './types'

/**
 * Up only, for a while. The needle goes in, and the green runs out from the
 * runner over the whole road; candles as tall as the sky go up behind it. The
 * road is green exactly as far as the feeling will last, so nobody can say
 * they did not see the end coming.
 */

type G = CanvasRenderingContext2D

/** The green of a candle that has only gone up, a shade under the ones that lift. */
export const LEAF = '#1f9d46'
/** Two greens behind the road, far below the ones on it. */
const TALL = '#14472d'
const TALL_LIT = '#1d6340'
const TAPE = ['#2f8a56', '#7cc796', '#1d6340'] as const

/** How fast the green runs along the road, in units a second. */
const WAVE = 1700
/** The needle stays in for so long. */
const JAB_S = 0.36

const hash = (n: number) => {
  const v = Math.sin(n * 127.1 + 11.7) * 43758.5453
  return v - Math.floor(v)
}

/** The needle once it is empty. */
interface Needle {
  x: number
  y: number
  vx: number
  vy: number
  turn: number
  at: number
}

export class Euphoria {
  /** When it went in and wore off, and where. Below 0 when it hasn't. */
  private at = -9
  private from = 0
  private off = -9
  private offX = 0
  /** Where on the road it will run out. It stops moving once it can be seen. */
  private end = 0
  private fixed = false
  private needle: Needle | null = null
  /** Where the runner was, a few times a second. */
  private trail: { x: number; y: number }[] = []
  private noted = 0

  clear() {
    this.at = this.off = -9
    this.fixed = false
    this.needle = null
    this.trail = []
    this.noted = 0
  }

  start(x: number, t: number) {
    this.clear()
    this.at = t
    this.from = x
    this.end = x + 9e4
  }

  stop(x: number, t: number) {
    this.off = t
    this.offX = x
    this.trail = []
  }

  get on(): boolean {
    return this.at >= 0 && this.off < 0
  }

  update(run: Run, x: number, y: number, speed: number, right: number, t: number, dt: number) {
    if (!this.on) return
    const goes = run.high * Math.max(speed, run.pace)
    if (!this.fixed) {
      this.end = x + goes
      // From here on it can be seen, and what can be seen stays put.
      if (this.end < right + 40) this.fixed = true
    }
    if (t - this.noted > 0.07) {
      this.noted = t
      this.trail.push({ x, y })
      if (this.trail.length > 4) this.trail.shift()
    }
    const jab = t - this.at
    if (jab > JAB_S && !this.needle && jab < JAB_S + 0.2) this.needle = { x: x + 20, y: -y - 40, vx: speed * 0.55, vy: -470, turn: 0, at: t }
    if (this.needle) {
      const n = this.needle
      n.vy += 1500 * dt
      n.x += n.vx * dt
      n.y += n.vy * dt
      n.turn += 9 * dt
      if (t - n.at > 1.2) this.needle = null
    }
  }

  /** Whether this piece of the road is green now. */
  glad(c: Candle, t: number): boolean {
    if (c.kind !== 'solid' || c.role !== 'road' || c.label) return false
    if (c.glad) return true
    if (this.at < 0) return false
    const [l, r, reach] = [c.x, c.x + c.w, (t - this.at) * WAVE]
    if (l > Math.min(this.from + reach, this.end) || r < this.from - reach) return false
    // Sober: it drains away backwards.
    return this.off < 0 || r < this.offX - 30 - (t - this.off) * WAVE * 0.7
  }

  /** The place where it runs out, once that is in sight. */
  top(): number | null {
    return this.fixed && this.at >= 0 ? this.end : null
  }

  /** Behind the road, in pixels: candles as tall as the sky go up one after another, and the ticker tape with them. */
  behind(g: G, w: number, h: number, s: number, camX: number, t: number, still: boolean) {
    if (this.at < 0) return
    const k = still ? (this.off < 0 ? 1 : 0) : Math.min(1, (t - this.at) / 0.4) * (this.off < 0 ? 1 : Math.max(0, 1 - (t - this.off) / 0.3))
    if (k <= 0) return
    const pitch = 236 * s
    const gone = camX * 0.34 * s
    for (let i = Math.floor(gone / pitch) - 1; i * pitch - gone < w; i++) {
      const x = i * pitch - gone + hash(i) * 60 * s
      const fat = (74 + hash(i + 0.3) * 44) * s
      // Each comes up out of the ground as it comes in, and a little too far.
      const u = still ? 1 : Math.min(1, Math.max(0, (w * 0.98 - x) / (w * 0.2)))
      const up = u >= 1 ? 1 : 1 + 2.2 * (u - 1) ** 3 + 1.2 * (u - 1) ** 2
      const tall = h * (0.42 + hash(i + 0.6) * 0.44) * up * k
      if (tall < 4) continue
      const y = h * 0.98 - tall
      g.fillStyle = TALL
      g.fillRect(x, y, fat, tall)
      g.fillRect(x + fat * 0.45, y - 46 * s * up, fat * 0.1, 46 * s)
      g.fillStyle = TALL_LIT
      g.fillRect(x + fat * 0.08, y + 12 * s, fat * 0.06, tall * 0.6)
      const mid = x + fat * 0.54
      const wide = fat * 0.26
      const step = still ? 0 : Math.floor(t * 8 + i) % 4
      g.beginPath()
      for (let n = 0; n < 4; n++) {
        const cy = y + (34 + n * 30) * s
        const by = (n === 3 - step ? 13 : 7) * s
        g.moveTo(mid - wide, cy + wide * 0.62)
        g.lineTo(mid, cy)
        g.lineTo(mid + wide, cy + wide * 0.62)
        g.lineTo(mid + wide, cy + wide * 0.62 + by)
        g.lineTo(mid, cy + by)
        g.lineTo(mid - wide, cy + wide * 0.62 + by)
      }
      g.fill()
    }
    if (still) return
    // Tape. It goes up.
    const beat = Math.floor(t * 9)
    for (let i = 0; i < 30; i++) {
      const span = w + 60
      const x = span - ((camX * s * (0.4 + hash(i) * 0.3) + hash(i + 0.2) * span * 7) % span) - 30
      const y = h * 1.05 - (((t - this.at) * h * (0.16 + hash(i + 0.4) * 0.2) + hash(i + 0.7) * h * 1.1) % (h * 1.1))
      const flat = hash(i + beat * 0.37) > 0.5
      g.fillStyle = TAPE[i % 3]
      const [a, b] = [(9 + hash(i) * 7) * s * k, 4.4 * s * k]
      g.fillRect(x, y, flat ? a : b, flat ? b : a)
    }
  }

  /** What the runner looked like a moment ago, and the moment before that. */
  trails(g: G, figure: Figure, x: number, y: number, still: boolean) {
    if (still || !this.on) return
    const n = this.trail.length
    for (const [back, ink] of [[4, TALL_LIT], [3, LEAF], [2, INK.mint]] as const) {
      const p = this.trail[n - back]
      if (!p || x - p.x < 12 * (back - 1)) continue
      g.save()
      g.translate(p.x + (x - p.x) * 0.25, -(p.y + (y - p.y) * 0.25))
      figure.draw(g, ink)
      g.restore()
    }
  }

  /** The needle, while it is in, and after. */
  shot(g: G, treats: Treats, x: number, y: number, t: number) {
    const jab = t - this.at
    if (this.at >= 0 && jab < JAB_S) {
      g.save()
      // In with a jolt, then the plunger goes down by itself.
      g.translate(x + 26 - Math.min(1, jab / 0.05) * 8, -y - 38)
      g.rotate(0.62)
      treats.syringe(g, t, 1.25, 1 - Math.min(1, Math.max(0, jab - 0.05) / 0.24))
      g.restore()
    }
    const n = this.needle
    if (!n) return
    g.save()
    g.translate(n.x, n.y)
    g.rotate(n.turn)
    treats.syringe(g, 0, 1.15, 0)
    g.restore()
  }
}
