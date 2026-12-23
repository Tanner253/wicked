/**
 * The small tools behind the backdrop: flat boxes, cut shapes, halftone ramps,
 * the moon. Everything here is drawn once onto a kept picture, or is cheap
 * enough to be drawn on every frame.
 */

export type G = CanvasRenderingContext2D

export const hash = (n: number) => {
  const v = Math.sin(n * 127.1 + 11.7) * 43758.5453
  return v - Math.floor(v)
}

/** The flat ink between two others. */
export function mix(a: string, b: string, u: number): string {
  const part = (s: string, i: number) => parseInt(s.slice(i, i + 2), 16)
  return `#${[1, 3, 5].map(i => Math.round(part(a, i) + (part(b, i) - part(a, i)) * u).toString(16).padStart(2, '0')).join('')}`
}

export const sheet = (w: number, h: number): [HTMLCanvasElement, G] => {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.ceil(w))
  c.height = Math.max(1, Math.ceil(h))
  return [c, c.getContext('2d')!]
}

export function box(g: G, ink: string, x: number, y: number, w: number, h: number) {
  g.fillStyle = ink
  g.fillRect(x, y, w, h)
}

/** A cut shape, given as x, y, x, y, and so on. */
export function poly(g: G, ink: string, ...at: number[]) {
  g.fillStyle = ink
  g.beginPath()
  for (let i = 0; i < at.length; i += 2) g.lineTo(at[i], at[i + 1])
  g.closePath()
  g.fill()
}

export function disc(g: G, ink: string, x: number, y: number, rx: number, ry = rx, from = 0, to = 7) {
  g.fillStyle = ink
  g.beginPath()
  g.ellipse(x, y, rx, ry, 0, from, to)
  g.closePath()
  g.fill()
}

/** A bent bar with round or square ends: arms, ropes, palms, legs. */
export function bar(g: G, ink: string, wide: number, at: readonly number[], round = true) {
  g.strokeStyle = ink
  g.lineWidth = wide
  g.lineCap = round ? 'round' : 'butt'
  g.lineJoin = round ? 'round' : 'miter'
  g.beginPath()
  g.moveTo(at[0], at[1])
  if (at.length === 6) g.quadraticCurveTo(at[2], at[3], at[4], at[5])
  else for (let i = 2; i < at.length; i += 2) g.lineTo(at[i], at[i + 1])
  g.stroke()
}

export function shape(g: G, ink: string, path: Path2D) {
  g.fillStyle = ink
  g.fill(path)
}

/**
 * Halftone from nothing at the top to solid at the foot, or the other way
 * round. One narrow strip is dotted and then laid side by side.
 */
const ramps = new Map<string, HTMLCanvasElement>()
export function ramp(g: G, ink: string, x: number, y: number, w: number, h: number, pitch = 9, down = true, most = 1.02) {
  const k = g.getTransform().a
  const wide = pitch * 8
  const key = `${ink}|${h}|${pitch}|${down}|${most}|${k.toFixed(3)}`
  let art = ramps.get(key)
  if (!art) {
    const [c, p] = sheet(Math.round(wide * k), h * k)
    p.scale(c.width / wide, k)
    p.fillStyle = ink
    p.beginPath()
    for (let row = 0; row * pitch * 0.5 <= h; row++) {
      const u = (row * pitch * 0.5) / h
      // Just past half the pitch the dots close up and only the gaps are left.
      const r = pitch * 0.72 * Math.sqrt((down ? u : 1 - u) * most)
      if (r < 0.6) continue
      for (let col = row % 2; col <= 16; col += 2) {
        p.moveTo(col * pitch * 0.5 + r, row * pitch * 0.5)
        p.arc(col * pitch * 0.5, row * pitch * 0.5, r, 0, 7)
      }
    }
    p.fill()
    if (ramps.size > 14) ramps.delete(ramps.keys().next().value!)
    ramps.set(key, (art = c))
  }
  for (let at = 0; at < w; at += wide) {
    const part = Math.min(wide, w - at)
    g.drawImage(art, 0, 0, (part / wide) * art.width, art.height, x + at, y, part, h)
  }
}

export interface MoonLook {
  /** 0 for a thin one, up to 1. Left out: full. */
  phase?: number
  /** A piece bitten out of the edge. */
  bite?: boolean
  /** Cut in strips that have slipped. */
  slices?: readonly number[]
  /** Split, in this ink. */
  crack?: string
}

const SEAS: readonly (readonly [number, number, number])[] = [[-0.3, -0.25, 0.24], [0.22, 0.1, 0.3], [-0.12, 0.46, 0.16], [0.42, -0.44, 0.13]]

/** The moon, in dots: lit from one side, and always the same distance away. A few rows at a time. */
export function* moon(g: G, ink: string, x: number, y: number, r: number, look: MoonLook = {}): Generator<void, void> {
  const pitch = r / 25
  const { phase = -1, slices, bite, crack } = look
  g.fillStyle = ink
  const strips = slices ?? [0]
  for (const [i, slip] of strips.entries()) {
    g.save()
    if (slices) {
      g.beginPath()
      g.rect(x - r * 3, y - r + (i * r * 2) / strips.length, r * 6, (r * 2) / strips.length - r * 0.03)
      g.clip()
      g.translate(slip * r, 0)
    }
    // The rim is cut, so it stays round however coarse the dots are.
    const rim = new Path2D()
    rim.arc(x, y, r, 0, 7)
    if (phase > -1) rim.ellipse(x + r * 0.42 * (1 - phase), y - r * 0.12, r * 0.92, r * 0.92, 0, 0, 7)
    if (bite) for (const [bx, by, br] of [[0.9, -0.56, 0.36], [0.62, -0.98, 0.3], [1.04, -0.08, 0.26]]) {
      rim.rect(0, 0, 0, 0)
      rim.arc(x + bx * r, y + by * r, br * r, 0, 7)
    }
    g.clip(rim, bite || phase > -1 ? 'evenodd' : 'nonzero')
    g.beginPath()
    // With strips, only the rows that show in this one.
    const [r0, r1] = slices ? [Math.floor((i / strips.length) * 100 - 53), Math.ceil(((i + 1) / strips.length) * 100 - 47)] : [-54, 54]
    for (let row = r0; row <= r1; row++) {
      for (let col = -54 + (Math.abs(row) % 2); col <= 54; col += 2) {
        const [dx, dy] = [(col * 0.5) / 25, (row * 0.5) / 25]
        if (Math.hypot(dx, dy) > 1.04) continue
        if (phase > -1 && Math.hypot(dx - 0.42 * (1 - phase), dy + 0.12) < 0.92) continue
        if (bite && [[0.9, -0.56, 0.36], [0.62, -0.98, 0.3], [1.04, -0.08, 0.26]].some(([bx, by, br]) => Math.hypot(dx - bx, dy - by) < br)) continue
        let light = 0.6 - dx * 0.34 - dy * 0.34
        for (const [cx, cy, cr] of SEAS) if (Math.hypot(dx - cx, dy - cy) < cr) light -= 0.3
        const dot = pitch * 0.56 * Math.sqrt(Math.max(0.05, Math.min(1, light)))
        g.moveTo(x + dx * r + dot, y + dy * r)
        g.arc(x + dx * r, y + dy * r, dot, 0, 7)
      }
      if ((row - r0) % 14 !== 13) continue
      g.fill()
      yield
      g.beginPath()
    }
    g.fill()
    if (crack) {
      g.globalCompositeOperation = 'source-over'
      bar(g, crack, r * 0.085, [x + r * 0.34, y - r * 1.02, x + r * 0.04, y - r * 0.52, x + r * 0.24, y - r * 0.3, x - r * 0.1, y + r * 0.16, x + r * 0.16, y + r * 0.42, x - r * 0.12, y + r * 1.04], false)
      bar(g, crack, r * 0.05, [x + r * 0.24, y - r * 0.3, x + r * 0.62, y - r * 0.06, x + r * 0.7, y + r * 0.3], false)
    }
    g.restore()
  }
}

/** Small crosses, the way a poster does stars. */
export function stars(g: G, ink: string, w: number, h: number, n: number, seed = 0) {
  g.fillStyle = ink
  for (let i = 0; i < n; i++) {
    const [x, y, r] = [hash(i + seed) * w, hash(i + 0.4 + seed) * h, 1 + hash(i + 0.7) * 1.8]
    g.fillRect(x - r * 1.8, y - 0.6, r * 3.6, 1.2)
    g.fillRect(x - 0.6, y - r * 1.8, 1.2, r * 3.6)
  }
}
