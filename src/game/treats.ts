import { INK, type Prints } from './prints'

/**
 * What there is to pick up that isn't a weapon: slices of solami, whole ones,
 * a crate on a parachute, and a syringe. Slices are everywhere, so they are
 * printed once and stamped from then on.
 */

type G = CanvasRenderingContext2D

/** Solami, cut fresh: the meat, the ring of rind inside the casing, the fat and the pepper. */
const MEAT = '#f28d95'
const RIND = '#a63d5c'
const PEPPER = '#6d2540'

const R = 12
const FAT = [[-4, -3.2, 2.4], [2.5, -5, 1.8], [4.6, 0.7, 2.3], [-0.4, 0.8, 1.5], [-4.5, 3.4, 1.9], [1.8, 5, 2]] as const
const CORNS = [[-1, -5.2], [5.2, -3], [-1.6, 5], [1.6, 2.2]] as const

export class Treats {
  private readonly art: HTMLCanvasElement
  /** The same with a mint rim, for when everything is going up. */
  private readonly gladArt: HTMLCanvasElement
  private readonly size = (R + 5) * 2
  private readonly log: HTMLCanvasElement
  private readonly logW = 40
  private readonly logH = 76

  constructor(private readonly prints: Prints) {
    this.art = this.cut(INK.paper, 2)
    this.gladArt = this.cut(INK.mint, 3)
    this.log = this.roll()
  }

  private cut(rim: string, by: number): HTMLCanvasElement {
    // Cut larger than life: on a phone they are drawn a third larger still.
    const k = this.prints.scale * 1.3
    const c = document.createElement('canvas')
    c.width = c.height = Math.ceil(this.size * k)
    const g = c.getContext('2d')!
    g.scale(k, k)
    g.translate(this.size / 2, this.size / 2)
    const disc = (ink: string, r: number, x = 0, y = 0) => {
      g.fillStyle = ink
      g.beginPath()
      g.arc(x, y, r, 0, 7)
      g.fill()
    }
    disc(INK.paper, R + 4)
    disc(rim, R + by)
    disc(INK.cream, R)
    disc(RIND, R - 1.8)
    disc(MEAT, R - 3.2)
    for (const [x, y, r] of FAT) disc(INK.cream, r, x, y)
    for (const [x, y] of CORNS) disc(PEPPER, 0.8, x, y)
    return c
  }

  /** One slice. `turn` runs from -1 to 1 and back: it leans one way and the other, and never shows its thin side. */
  slice(g: G, x: number, y: number, turn: number, glad: boolean, k = 1) {
    const wide = this.size * k * (0.86 + 0.14 * turn)
    const tall = this.size * k
    g.drawImage(glad ? this.gladArt : this.art, x - wide / 2, y - tall / 2, wide, tall)
  }

  /** A whole one on its string, with the end cut off: worth twenty slices. */
  whole(g: G, x: number, y: number, tilt: number, k = 1) {
    g.save()
    g.translate(x, y)
    g.rotate(0.62 + tilt)
    g.scale(k, k)
    g.drawImage(this.log, -this.logW / 2, -this.logH / 2, this.logW, this.logH)
    g.restore()
  }

  private roll(): HTMLCanvasElement {
    const k = this.prints.scale * 1.3
    const c = document.createElement('canvas')
    c.width = Math.ceil(this.logW * k)
    c.height = Math.ceil(this.logH * k)
    const g = c.getContext('2d')!
    g.scale(k, k)
    g.translate(this.logW / 2, this.logH / 2)
    const [w, top, end] = [12, -22, 21]
    const body = (by: number) => {
      g.beginPath()
      g.moveTo(-w - by, end)
      g.lineTo(-w - by, top + 10)
      g.bezierCurveTo(-w - by, top - 5 - by, w + by, top - 5 - by, w + by, top + 10)
      g.lineTo(w + by, end)
      g.ellipse(0, end, w + by, 7.5 + by, 0, 0, Math.PI)
      g.closePath()
    }
    // The string it hung from, tied round the top.
    for (const [ink, fat] of [[INK.paper, 6], [INK.cream, 2.2]] as const) {
      g.strokeStyle = ink
      g.lineWidth = fat
      g.beginPath()
      g.moveTo(0, top + 1)
      g.bezierCurveTo(-9, top - 14, 9, top - 15, 1, top + 1)
      g.stroke()
    }
    g.fillStyle = INK.paper
    body(4)
    g.fill()
    g.fillStyle = INK.cream
    body(1.8)
    g.fill()
    g.fillStyle = RIND
    body(0)
    g.fill()
    g.save()
    g.clip()
    g.fillStyle = '#d0637c'
    g.fillRect(-w, top - 6, 8, 60)
    this.prints.stamp(g, 'violet', w, top - 6, 60, 12)
    // The net it was cured in.
    g.strokeStyle = INK.cream
    g.lineWidth = 1.5
    g.beginPath()
    for (let i = -2; i <= 3; i++) {
      g.moveTo(-14, i * 13 - 7)
      g.lineTo(14, i * 13 + 7)
      g.moveTo(14, i * 13 - 7)
      g.lineTo(-14, i * 13 + 7)
    }
    g.stroke()
    g.fillStyle = INK.mint
    g.fillRect(-14, -9, 28, 13)
    g.restore()
    this.prints.put(g, 'SOL', 0, 1.4, 10, INK.paper)
    // The end, where the slices come from.
    const oval = (ink: string, by: number) => {
      g.fillStyle = ink
      g.beginPath()
      g.ellipse(0, end, w - by, 7.5 - by * 0.62, 0, 0, 7)
      g.fill()
    }
    oval(INK.cream, -1.4)
    oval(RIND, 0.8)
    oval(MEAT, 2)
    g.fillStyle = INK.cream
    for (const [fx, fy, r] of FAT) {
      g.beginPath()
      g.ellipse(fx * 1.05, end + fy * 0.6, r * 0.9, r * 0.6, 0, 0, 7)
      g.fill()
    }
    return c
  }

  /** What an airdrop hangs from. Mint, so it is never taken for anything red. */
  canopy(g: G, y: number, sway: number, open = 1) {
    g.save()
    g.rotate(sway)
    g.strokeStyle = INK.cream
    g.lineWidth = 1.6
    g.beginPath()
    for (const x of [-34, -12, 12, 34]) {
      g.moveTo(x * open, y)
      g.lineTo(x * 0.5, -20)
    }
    g.stroke()
    const gore = (from: number, to: number, ink: string, by = 0) => {
      const edge = (u: number) => (u - 0.5) * (76 + by * 2) * open
      const [ax, bx, top] = [edge(from), edge(to), y - 40 - by]
      g.fillStyle = ink
      g.beginPath()
      g.moveTo(ax, y + by)
      g.quadraticCurveTo(ax * 0.98, y - 34 - by, 0, top)
      g.quadraticCurveTo(bx * 0.98, y - 34 - by, bx, y + by)
      g.quadraticCurveTo((ax + bx) / 2, y - 7, ax, y + by)
      g.fill()
    }
    gore(0, 1, INK.paper, 3)
    gore(0, 1, INK.cream)
    gore(0.18, 0.39, INK.mint)
    gore(0.61, 0.82, INK.mint)
    g.restore()
  }

  /** An airdrop: a crate with a mint lid, or without it. */
  crate(g: G, lid = true) {
    g.fillStyle = INK.paper
    g.fillRect(-26, -20, 52, 44)
    g.fillStyle = INK.cream
    g.fillRect(-23, -12, 46, 33)
    g.fillStyle = INK.paper
    for (const x of [-23, 11]) {
      g.beginPath()
      g.moveTo(x + 1, -10)
      g.lineTo(x + 4, -10)
      g.lineTo(x + 11, 19)
      g.lineTo(x + 8, 19)
      g.fill()
    }
    g.fillRect(-23, 3, 46, 1.6)
    this.prints.stamp(g, 'mint', 23, -12, 33, 9)
    g.fillStyle = INK.mint
    g.fillRect(-10, -8, 20, 26)
    // Down, and into your hands.
    g.fillStyle = INK.paper
    g.beginPath()
    for (const [x, y] of [[-2.8, -5], [2.8, -5], [2.8, 4], [7.2, 4], [0, 13], [-7.2, 4], [-2.8, 4]]) g.lineTo(x, y)
    g.fill()
    if (lid) this.lid(g)
    else {
      g.fillStyle = INK.paper
      g.fillRect(-20, -12, 40, 5)
    }
  }

  lid(g: G) {
    g.fillStyle = INK.paper
    g.fillRect(-28, -22, 56, 13)
    g.fillStyle = INK.mint
    g.fillRect(-26, -20, 52, 9)
    g.fillStyle = INK.cream
    g.fillRect(-26, -20, 52, 2.4)
  }

  syringe = syringe
}

/** The needle. Full of green, or down to `left` of it. Drawn point down, about its middle. */
export function syringe(g: G, t: number, size = 1, left = 1) {
  g.save()
  g.scale(size, size)
  g.rotate(0.72)
  const box = (ink: string, x: number, y: number, w: number, h: number, r = 0) => {
    g.fillStyle = ink
    g.beginPath()
    g.roundRect(x, y, w, h, r)
    g.fill()
  }
  const push = (1 - left) * 13
  // Cut out of the paper, so it reads over anything.
  box(INK.paper, -3.4, 9, 6.8, 17.5, 2)
  box(INK.paper, -10, -16, 20, 28, 4)
  box(INK.paper, -12, -18, 24, 7.6, 3)
  box(INK.paper, -9, -27 + push, 18, 12, 3)
  // Needle, collar, barrel, plunger.
  box(INK.cream, -1, 11, 2, 13.5)
  box(INK.cream, -3, 8, 6, 5, 1)
  box(INK.cream, -7.4, -13, 14.8, 22, 2.4)
  box(INK.paper, -5.4, -11.2, 10.8, 18.4, 1.4)
  if (left > 0.04) {
    const slosh = left < 1 ? 0 : 1
    const level = -8 + push + Math.sin(t * 5) * 0.8 * slosh
    const lean = Math.sin(t * 6.3) * 1.4 * slosh
    g.fillStyle = INK.mint
    g.beginPath()
    g.moveTo(-5.4, Math.min(7.2, level - lean))
    g.lineTo(5.4, Math.min(7.2, level + lean))
    g.lineTo(5.4, 7.2)
    g.lineTo(-5.4, 7.2)
    g.fill()
  }
  g.fillStyle = INK.cream
  for (let i = 0; i < 3; i++) g.fillRect(1.8, -6 + i * 4.4, 3.6, 1.2)
  box(INK.cream, -9.6, -15.6, 19.2, 3.2, 1)
  box(INK.violet, -1.8, -23 + push, 3.6, 9)
  box(INK.cream, -6.8, -25 + push, 13.6, 3.6, 1.2)
  g.restore()
}

/** A crate that has been opened: where, and how long ago. */
interface Opened {
  pack: number
  x: number
  y: number
  at: number
}

/** How long a slice is in the air between the crate and its place in the rain. */
const OUT_S = 0.5

/** What happens to an airdrop once somebody has got to it. All in units, with y down. */
export class Drops {
  private list: Opened[] = []

  clear() {
    this.list = []
  }

  open(pack: number, x: number, y: number, at: number) {
    this.list = [...this.list.slice(-2), { pack, x, y, at }]
  }

  /** Where the `n`th thing out of a crate is while it is still on its way to (x, y), or null once it is there. */
  thrown(pack: number, n: number, x: number, y: number, t: number): { x: number; y: number; k: number } | null {
    const from = this.list.find(o => o.pack === pack)
    if (!from) return null
    const u = (t - from.at - (n % 18) * 0.014) / OUT_S
    if (u >= 1) return null
    if (u <= 0) return { x: from.x, y: from.y, k: 0 }
    const e = 1 - (1 - u) * (1 - u)
    return { x: from.x + (x - from.x) * e, y: from.y + (y - from.y) * e - Math.sin(u * Math.PI) * (70 + (n % 5) * 26), k: Math.min(1, 0.4 + u * 1.6) }
  }

  /** The crate falls, its lid flies, and what it hung from goes home by itself. */
  draw(g: G, treats: Treats, k: number, t: number, still: boolean) {
    for (const o of this.list) {
      const age = t - o.at
      if (age > 1.5) continue
      const put = (x: number, y: number, turn: number, size: number, draw: () => void) => {
        g.save()
        g.translate(x, y)
        g.rotate(turn)
        g.scale(size, size)
        draw()
        g.restore()
      }
      const small = k * (1 - Math.max(0, age - 1.15) / 0.35)
      if (small <= 0) continue
      put(o.x - 30 * age, o.y - 30 * k - (70 + 120 * age) * age, Math.sin(age * 5) * 0.3 - age * 0.3, small, () => treats.canopy(g, -30, 0, Math.max(0.35, 1 - age * 0.55)))
      // It drops out of the picture in front of the road. Left standing on it, it would look like something to jump.
      put(o.x + 70 * age, o.y - 160 * age + 1500 * age * age, age * 2.6, small, () => treats.crate(g, false))
      if (!still) put(o.x + 190 * age, o.y - 20 * k - 620 * age + 980 * age * age, age * 11, small, () => treats.lid(g))
    }
  }
}
