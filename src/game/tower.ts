import { INK, burst, type Prints } from './prints'
import * as T from './tune'
import type { Candle, Run } from './types'

/**
 * The stick from the logo, as tall as a house, standing on the chart with its
 * fuse lit. It is the poster's own print, with a piece taken out of the middle
 * to make it the right height. The runner goes up the side of it, the fuse
 * runs out just as they get to the top, and then there is nothing but sky: a
 * new sheet, nearly black, with the moon on it.
 */

type G = CanvasRenderingContext2D

/** Where things are in the picture of the stick: the lid, the ends of what is taken out, the foot, and its sides. */
const ART = { lid: 95, rim: 66, cutFrom: 352, foot: 1084, left: 8, wide: 216, w: 232 } as const

/** How far above the road the sheet of the sky begins. A phone held upright sees nearly this far up. */
const HIGH = 1010
const SKY = '#101013'
const MOON_R = 250
/** Everything big is printed on so many sheets a second. */
const SHEET_S = 0.055

const hash = (n: number) => {
  const v = Math.sin(n * 127.1 + 11.7) * 43758.5453
  return v - Math.floor(v)
}

/** Where the fuse goes, from the lid up, about the middle of the lid. */
const FUSE: readonly (readonly [number, number])[] = Array.from({ length: 25 }, (_, i) => {
  const u = i / 24
  const [a, b, c, d] = [(1 - u) ** 3, 3 * u * (1 - u) ** 2, 3 * u * u * (1 - u), u ** 3]
  return [-8 * a - 20 * b + 4 * c + 34 * d, -18 * a - 62 * b - 92 * c - 112 * d]
})

/** What is seen of the world just now, in units, with y down. */
export interface Window {
  l: number
  r: number
  t: number
  b: number
  /** Where the runner is. */
  x: number
  y: number
}

export class Tower {
  private readonly stick = new Image()
  private plate: { art: HTMLCanvasElement; scale: number; w: number; h: number } | null = null
  private moon: HTMLCanvasElement | null = null
  /** What everything was last printed with. */
  private done: Prints | null = null
  /** When it went off, where the lid was, where the road was and where the flight ends. */
  private gone: { at: number; x: number; y: number; base: number; toX: number; toY: number } | null = null

  constructor(private readonly flame: HTMLImageElement) {
    this.stick.src = '/brand/intro-stick.webp'
  }

  clear() {
    this.gone = null
  }

  /** Off it goes. `x`, `y` the middle of the lid. */
  blow(c: Candle, t: number) {
    this.gone = { at: t, x: c.x + c.w / 2, y: -c.top, base: -c.bottom, toX: c.to!.x, toY: -c.to!.y }
  }

  // -------------------------------------------------------------- standing there

  /** Prints everything ahead of time, one thing a frame, so that no run stops to wait for it. */
  prepare(prints: Prints) {
    if (this.done === prints) return
    if (!this.moon) this.moon = this.moonPlate()
    else if (!this.plate || this.plate.scale !== prints.scale) this.print(prints)
    else {
      for (const word of ['GOT', 'WICKED']) for (const ink of [INK.cream, INK.red]) prints.words(word, 100, ink)
      this.done = prints
    }
  }

  private print(prints: Prints) {
    const { stick } = this
    const { scale } = prints
    if (!stick.naturalWidth) return
    const k = T.TOWER.w / ART.wide
    const [w, tall] = [ART.w * k, (ART.lid - ART.rim) * k + T.TOWER.h]
    const art = document.createElement('canvas')
    art.width = Math.ceil(w * scale)
    art.height = Math.ceil(tall * scale)
    const g = art.getContext('2d')!
    g.scale(scale, scale)
    g.imageSmoothingQuality = 'high'
    const head = ART.cutFrom - ART.rim
    const foot = tall / k - head
    // Half a unit over each other, so that no line shows where they meet.
    g.drawImage(stick, 0, ART.foot - foot, ART.w, foot, 0, head * k, w, foot * k)
    g.drawImage(stick, 0, ART.rim, ART.w, head, 0, 0, w, head * k + 0.5)
    // A shipping label. Somebody has to be told.
    g.translate(w * 0.42, tall * 0.53)
    g.rotate(-0.045)
    const [lw, lh] = [84, 104]
    g.fillStyle = INK.paper
    g.fillRect(-lw / 2 + 3, -lh / 2 + 4, lw, lh)
    g.fillStyle = INK.cream
    g.fillRect(-lw / 2, -lh / 2, lw, lh)
    g.fillStyle = INK.paper
    for (const x of [-19, 19]) {
      g.beginPath()
      for (const [ax, ay] of [[0, -44], [16, -22], [6, -22], [6, 14], [-6, 14], [-6, -22], [-16, -22]]) g.lineTo(x + ax, ay)
      g.fill()
    }
    g.fillRect(-lw / 2 + 7, 19, lw - 14, 2.4)
    prints.put(g, 'THIS WAY', 0, 33, 14.5, INK.paper)
    prints.put(g, 'UP', 0, 47, 14.5, INK.paper)
    this.plate = { art, scale, w, h: tall }
  }

  /** `run` tells how much of the fuse is left: it is up when the runner is. */
  draw(g: G, c: Candle, run: Run, x: number, v: number, t: number, still: boolean) {
    if (this.gone && Math.abs(this.gone.x - c.x - c.w / 2) < 1) return
    const [mid, lid] = [c.x + c.w / 2, -c.top]
    if (!this.plate) {
      g.fillStyle = INK.red
      g.fillRect(c.x, lid, c.w, c.top - c.bottom)
      return
    }
    const k = T.TOWER.w / ART.wide
    // It swells just before it goes.
    const up = run.mode === 'climb' ? Math.min(1, Math.max(0, (run.y - c.bottom) / (c.top - c.bottom))) : 0
    const fat = still ? 1 : 1 + (up > 0.35 && Math.floor(t * 18) % 2 ? 0.05 * up : 0)
    g.save()
    g.translate(mid, -c.bottom)
    g.scale(fat, 1 + (fat - 1) * 0.4)
    g.translate(-mid, c.bottom)
    g.drawImage(this.plate.art, c.x - ART.left * k, lid - (ART.lid - ART.rim) * k, this.plate.w, this.plate.h)
    g.restore()
    const away = Math.max(0, (c.x - x) / v)
    const left = run.mode === 'climb' ? 0.5 * (1 - up) : 0.5 + 0.5 * Math.min(1, away / 1.3)
    this.fuse(g, mid, lid, left, t, still)
  }

  private fuse(g: G, x: number, y: number, left: number, t: number, still: boolean) {
    const n = left * (FUSE.length - 1)
    const at = Math.floor(n)
    const path = FUSE.slice(0, at + 1).map(([px, py]) => [x + px, y + py] as const)
    const [a, b] = [FUSE[at], FUSE[Math.min(FUSE.length - 1, at + 1)]]
    const end = [x + a[0] + (b[0] - a[0]) * (n - at), y + a[1] + (b[1] - a[1]) * (n - at)] as const
    path.push(end)
    const trace = (dx: number, ink: string, fat: number) => {
      g.strokeStyle = ink
      g.lineWidth = fat
      g.beginPath()
      for (const [px, py] of path) g.lineTo(px + dx, py)
      g.stroke()
    }
    g.lineCap = 'butt'
    g.lineJoin = 'round'
    trace(0, INK.paper, 17)
    trace(0, INK.cream, 12)
    trace(3.4, INK.red, 5)
    // The twist.
    g.strokeStyle = INK.paper
    g.lineWidth = 2
    g.beginPath()
    for (let i = 1; i < path.length; i += 2) {
      const [px, py] = path[i]
      g.moveTo(px - 6, py - 5)
      g.lineTo(px + 6, py + 3)
    }
    g.stroke()
    const { flame } = this
    if (!flame.naturalWidth) return
    const [cw, ch] = [flame.naturalWidth / 2, flame.naturalHeight]
    const beat = still ? 0 : Math.floor(t * 11)
    const size = 112 / ch
    const put = (cell: 0 | 1, k: number, turn: number) => {
      g.save()
      g.translate(end[0], end[1] + 2)
      g.rotate(turn)
      g.scale(k * size, k * size)
      g.drawImage(flame, cell * cw, 0, cw, ch, -0.43 * cw, -0.72 * ch, cw, ch)
      g.restore()
    }
    put(1, 1 + hash(beat) * 0.35, (hash(beat + 0.4) - 0.5) * 0.6)
    put(0, 0.94 + hash(beat + 0.7) * 0.18, 0.1 + (hash(beat + 0.2) - 0.5) * 0.16)
  }

  // ------------------------------------------------------------------- going off

  /** The upper sky, a sheet of its own. In units, over the backdrop and under everything else. */
  sky(g: G, prints: Prints, v: Window, t: number, still: boolean) {
    const { gone } = this
    if (!gone || v.l > gone.toX + 200) return
    const seam = gone.base - HIGH
    if (v.t < seam + 8) {
      g.fillStyle = SKY
      g.fillRect(v.l, v.t - 4, v.r - v.l, seam - v.t + 4)
      // It ends in dots, like every sheet here.
      const pitch = 15
      g.beginPath()
      for (let row = 0; row < 7; row++) {
        const r = pitch * 0.62 * Math.sqrt(1 - row / 7)
        const y = seam + row * pitch * 0.5
        if (y - r > v.b) break
        for (let i = Math.floor(v.l / pitch); i * pitch < v.r + pitch; i++) {
          const x = (i + (row % 2) / 2) * pitch
          g.moveTo(x + r, y)
          g.arc(x, y, r, 0, 7)
        }
      }
      g.fill()
      g.save()
      g.beginPath()
      g.rect(v.l, v.t - 4, v.r - v.l, seam - v.t + 4)
      g.clip()
      this.heavens(g, prints, v, t, still)
      g.restore()
    }
    this.words(g, prints, v, t, still)
  }

  /** Stars and the moon. The runner passes close by, so it goes by too, but slower than the road does. */
  private heavens(g: G, prints: Prints, v: Window, t: number, still: boolean) {
    const gone = this.gone!
    const top = (gone.y + gone.toY) / 2 - T.TOWER.up
    const [ax, ay] = [(gone.x + gone.toX) / 2, top]
    const wide = v.r - v.l
    const tall = v.b - v.t
    g.fillStyle = INK.cream
    for (let i = 0; i < 44; i++) {
      const x = v.l + ((((hash(i) * wide * 1.2 - (v.l - ax) * 0.12) % (wide * 1.2)) + wide * 1.2) % (wide * 1.2))
      const y = v.t + ((((hash(i + 0.4) * tall * 1.1 - (v.t - ay) * 0.16) % (tall * 1.1)) + tall * 1.1) % (tall * 1.1))
      const r = 1.2 + hash(i + 0.7) * 2.6
      g.fillRect(x - r * 1.8, y - 0.8, r * 3.6, 1.6)
      g.fillRect(x - 0.8, y - r * 1.8, 1.6, r * 3.6)
    }
    if (!this.moon) return
    // Behind the runner at the very top of the flight.
    const [mx, my] = [ax + 46 + (v.x - ax) * 0.52, ay - 24 + (v.y - ay) * 0.42]
    g.drawImage(this.moon, mx - MOON_R, my - MOON_R, MOON_R * 2, MOON_R * 2)
    // Somebody has been here before.
    g.save()
    g.translate(mx + MOON_R * 0.5, my - MOON_R * 0.86)
    g.rotate(0.5)
    g.fillStyle = INK.cream
    g.fillRect(-2, -84, 4, 88)
    const wave = still ? 0 : Math.floor(t * 8) % 2 ? 5 : -3
    g.fillStyle = INK.mint
    g.beginPath()
    g.moveTo(2, -84)
    g.lineTo(76, -78 + wave)
    g.lineTo(64, -60 + wave)
    g.lineTo(76, -42 + wave)
    g.lineTo(2, -44)
    g.fill()
    prints.put(g, 'WEN', 33, -53 + wave * 0.4, 24, INK.paper)
    g.restore()
  }

  /** What it says when it goes. A letter's worth of time for each word, and they are gone below before the moon comes. */
  private words(g: G, prints: Prints, v: Window, t: number, still: boolean) {
    const gone = this.gone!
    const age = t - gone.at
    if (age > 1.05) return
    const wide = v.r - v.l
    const size = Math.min(210, wide * 0.2)
    // Ahead of the runner, never under them. They hang in the sky, further off
    // than the road: as the runner goes up, they go down half as fast.
    const [x, y] = [v.r - wide * 0.33 + (gone.x - v.x) * 0.24, gone.y - 230 + (v.y - gone.y + 100) * 0.62]
    const lines = [['GOT', 0.04, 0], ['WICKED', 0.13, 1]] as const
    for (const [word, from, row] of lines) {
      if (age < from) continue
      const fresh = !still && age - from < SHEET_S
      const { art, w, h } = prints.words(word, 100, INK.cream)
      const { art: under } = prints.words(word, 100, INK.red)
      const k = (size / 100) * (fresh ? 1.14 : 1)
      const at = y + (row - 1) * size * 0.9
      const by = size * 0.055
      // On a phone there is only just room for it.
      const l = Math.min(x, v.r - 24 - (lines[1][0].length * size) / 3.15) - (w * k) / 2
      g.drawImage(under, l + by, at - h * k * 0.5 + by, w * k, h * k)
      g.drawImage(art, l, at - h * k * 0.5, w * k, h * k)
    }
  }

  /** The bang itself: spikes, a sheet at a time, in front of the road and behind the runner. */
  bang(g: G, t: number, still: boolean) {
    const { gone } = this
    if (!gone) return
    const age = t - gone.at
    if (age > 0.62) return
    const [x, y] = [gone.x, gone.y + 90]
    const beat = Math.floor(age / SHEET_S)
    const size = still ? 1 : ([0.5, 1.3, 1.08, 1.18, 1, 0.9, 0.74, 0.55, 0.36, 0.2][beat] ?? 0.1)
    const seed = still ? 3 : Math.min(beat, 5)
    if (!still && beat > 0 && beat < 7) this.spears(g, x, y, beat)
    burst(g, x, y, 400 * size, 17, seed + 0.3, INK.violet, 0.34)
    burst(g, x, y, 300 * size, 19, seed, INK.cream, 0.46)
    burst(g, x, y, 178 * size, 13, seed + 0.5, INK.amber, 0.5)
    burst(g, x, y, 108 * size, 11, seed + 0.7, INK.red, 0.55)
  }

  /** Long spikes, all of them more or less upwards. */
  private spears(g: G, x: number, y: number, beat: number) {
    for (const [n, ink, off] of [[8, INK.red, 0.1], [7, INK.cream, 0]] as const) {
      g.fillStyle = ink
      g.beginPath()
      for (let i = 0; i < n; i++) {
        const a = -Math.PI / 2 + ((i + hash(i + off * 9)) / n - 0.5) * 2.7 + off
        const half = (0.03 + hash(i * 3.1 + off) * 0.035) * (1 - beat / 7)
        const long = 1700 + hash(i + 0.4) * 500
        g.moveTo(x, y)
        g.lineTo(x + Math.cos(a - half) * long, y + Math.sin(a - half) * long)
        g.lineTo(x + Math.cos(a + half) * long, y + Math.sin(a + half) * long)
      }
      g.fill()
    }
  }

  /** The moon up close, in dots of violet, with a hard bright edge on the side the light comes from. */
  private moonPlate(): HTMLCanvasElement {
    const r = MOON_R
    const k = 1.4
    const c = document.createElement('canvas')
    c.width = c.height = r * 2 * k
    const g = c.getContext('2d')!
    g.scale(k, k)
    g.beginPath()
    g.arc(r, r, r, 0, 7)
    g.clip()
    g.fillStyle = '#2a1d44'
    g.fillRect(0, 0, r * 2, r * 2)
    const holes = [[-0.34, -0.3, 0.23], [0.2, 0.06, 0.3], [-0.2, 0.46, 0.17], [0.42, -0.5, 0.13], [-0.62, 0.16, 0.12], [0.5, 0.52, 0.16]] as const
    const pitch = 9
    g.fillStyle = INK.violet
    g.beginPath()
    for (let row = 0; row * pitch * 0.5 < r * 2; row++)
      for (let col = row % 2; col * pitch * 0.5 < r * 2; col += 2) {
        const [x, y] = [col * pitch * 0.5, row * pitch * 0.5]
        const [dx, dy] = [(x - r) / r, (y - r) / r]
        if (dx * dx + dy * dy > 1.05) continue
        let light = 0.62 - dx * 0.4 - dy * 0.4
        for (const [hx, hy, hr] of holes) if (Math.hypot(dx - hx, dy - hy) < hr) light -= 0.34
        const dot = pitch * 0.52 * Math.sqrt(Math.max(0.02, Math.min(1, light)))
        g.moveTo(x + dot, y)
        g.arc(x, y, dot, 0, 7)
      }
    g.fill()
    // The lit edge.
    g.fillStyle = INK.cream
    g.beginPath()
    g.arc(r, r, r + 1, Math.PI * 0.86, Math.PI * 1.64)
    g.arc(r + 9, r + 9, r + 1, Math.PI * 1.64, Math.PI * 0.86, true)
    g.fill()
    return c
  }
}
