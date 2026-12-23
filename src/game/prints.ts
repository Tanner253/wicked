import { BRAND } from '@/lib/brand'

/**
 * The printing: inks, halftone and paper, made once and stamped from then on.
 * Everything is flat ink. Shade is made of dots, as on the poster.
 */

export const INK = {
  paper: BRAND.paper,
  cream: BRAND.cream,
  red: BRAND.red,
  violet: BRAND.violet,
  violetDeep: '#7b34c6',
  mint: '#30d158',
  amber: '#ffbd4a',
  grey: '#9d9689',
  /** Barely off the paper. */
  far3: '#34343a',
} as const

export type Shade = 'red' | 'violet' | 'mint'

const PITCH = 4.4
export const SHADE_W = 30
const SHADE_H = PITCH * 48

const sheet = (w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] => {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w))
  c.height = Math.max(1, Math.round(h))
  return [c, c.getContext('2d')!]
}

export class Prints {
  private readonly shades: Record<Shade, HTMLCanvasElement>
  private readonly signs = new Map<string, { art: HTMLCanvasElement; w: number; h: number }>()

  constructor(
    /** Device pixels to a unit, so the dots are sharp. */
    readonly scale: number,
    readonly font: string,
  ) {
    this.shades = { red: this.shade(INK.violet), violet: this.shade(INK.violetDeep), mint: this.shade(INK.violet) }
  }

  /** Dots that swell from nothing to nearly solid, then an edge in the second ink. */
  private shade(edge: string) {
    const [c, g] = sheet(SHADE_W * this.scale, SHADE_H * this.scale)
    g.scale(c.width / SHADE_W, c.height / SHADE_H)
    g.fillStyle = edge
    g.fillRect(SHADE_W - 8, 0, 8, SHADE_H)
    g.fillStyle = INK.paper
    for (let row = -2; row * PITCH * 0.5 < SHADE_H + PITCH; row++)
      for (let col = 0; col * PITCH * 0.5 < SHADE_W + PITCH; col++) {
        if ((row + col) % 2) continue
        const x = col * PITCH * 0.5
        const dark = x < SHADE_W - 8 ? x / (SHADE_W - 8) : 0.42 - (x - SHADE_W + 8) * 0.03
        const r = PITCH * 0.52 * Math.sqrt(dark) * (x < SHADE_W - 8 ? 0.95 : 0.7)
        if (r < 0.35) continue
        g.beginPath()
        g.arc(x, row * PITCH * 0.5, r, 0, 7)
        g.fill()
      }
    return c
  }

  /** Stamps the shaded right-hand side of a body, x being its right edge. */
  stamp(g: CanvasRenderingContext2D, kind: Shade, right: number, y: number, h: number, w = SHADE_W) {
    const art = this.shades[kind]
    const sx = (1 - w / SHADE_W) * art.width
    for (let at = 0; at < h; at += SHADE_H) {
      const part = Math.min(SHADE_H, h - at)
      g.drawImage(art, sx, 0, art.width - sx, (part / SHADE_H) * art.height, right - w, y + at, w, part)
    }
  }

  /** Words, drawn once and kept: text is slow to draw afresh on every frame. */
  words(text: string, asked: number, ink: string, weight = 800, edged = false): { art: HTMLCanvasElement; w: number; h: number } {
    // The camera zooms a hair on every frame. Sizes go in steps, or each frame would letter its words afresh.
    const size = asked < 40 ? Math.round(asked * 2) / 2 : Math.round(asked / 3) * 3
    const key = `${text}|${size}|${ink}|${weight}|${edged}`
    let made = this.signs.get(key)
    if (!made) {
      const k = this.scale
      const [c, g] = sheet(1, 1)
      const font = `${weight} ${size}px ${this.font}`
      g.font = font
      // Edged words are cut out of the paper with a rim, to be read over anything.
      const rim = edged ? size * 0.16 : 0
      const w = g.measureText(text).width + size * 0.12 + rim * 2
      const h = size * 1.24
      c.width = Math.ceil(w * k)
      c.height = Math.ceil(h * k)
      g.scale(k, k)
      g.font = font
      g.fillStyle = ink
      g.textBaseline = 'alphabetic'
      if (edged) {
        g.strokeStyle = INK.paper
        g.lineWidth = rim * 2
        g.lineJoin = 'round'
        g.strokeText(text, size * 0.04 + rim, size * 0.96)
      }
      g.fillText(text, size * 0.04 + rim, size * 0.96)
      made = { art: c, w, h }
      if (this.signs.size > 160) this.signs.delete(this.signs.keys().next().value!)
      this.signs.set(key, made)
    }
    return size === asked ? made : { art: made.art, w: (made.w * asked) / size, h: (made.h * asked) / size }
  }

  /** Puts words with their middle at x and their baseline at y. */
  put(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, ink: string, align: 'left' | 'mid' | 'right' = 'mid', weight = 800, edged = false) {
    const { art, w, h } = this.words(text, size, ink, weight, edged)
    g.drawImage(art, align === 'left' ? x : align === 'right' ? x - w : x - w / 2, y - size * 0.96, w, h)
  }
}

/** A star of flat spikes, as on the poster when the stick goes off. The same seed gives the same star. */
export function burst(g: CanvasRenderingContext2D, x: number, y: number, r: number, count: number, seed: number, ink: string, inner = 0.42) {
  g.fillStyle = ink
  g.beginPath()
  for (const [px, py] of spikes(x, y, r, count, seed, inner)) g.lineTo(px, py)
  g.closePath()
  g.fill()
}

/** The corners of such a star. */
export function spikes(x: number, y: number, r: number, count: number, seed: number, inner = 0.42): [x: number, y: number][] {
  const rnd = (n: number) => {
    const v = Math.sin(seed * 91.7 + n * 12.9898) * 43758.5453
    return v - Math.floor(v)
  }
  return Array.from({ length: count * 2 }, (_, i) => {
    const a = (i / (count * 2)) * Math.PI * 2 + (rnd(i) - 0.5) * 0.16 + seed
    const len = i % 2 ? r * inner * (0.8 + rnd(i + 50) * 0.4) : r * (0.5 + rnd(i + 90) * 0.5)
    return [x + Math.cos(a) * len, y + Math.sin(a) * len]
  })
}
