/**
 * Cloth on somebody who is moving: strips held at one end and dragged through
 * the air at the other. The blindfold's tails, the tie and the skirts of the
 * jacket are all the same thing, cut to different lengths.
 */

export type P = [x: number, y: number]

/** Whatever a shape can be traced with: the canvas itself, or a Trace. */
export type Pen = Pick<CanvasPath, 'moveTo' | 'lineTo' | 'quadraticCurveTo' | 'arc' | 'closePath'>

/** A drawing kept as numbers. Cheap to take every frame, and only turned into lines when somebody asks for it. */
export class Trace implements Pen {
  private readonly at: number[] = []
  private n = 0

  private put(kind: number, x: number, y: number) {
    const { at } = this
    at[this.n++] = kind
    at[this.n++] = x
    at[this.n++] = y
  }

  /** Empty, but keeps its room: nothing new has to be made for the next one. */
  wipe(): void {
    this.n = 0
  }

  moveTo(x: number, y: number): void {
    this.put(0, x, y)
  }

  lineTo(x: number, y: number): void {
    this.put(1, x, y)
  }

  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void {
    this.put(2, cx, cy)
    this.at[this.n++] = x
    this.at[this.n++] = y
  }

  arc(x: number, y: number, r: number, from: number, to: number, back = false): void {
    this.put(3, x, y)
    const { at } = this
    at[this.n++] = r
    at[this.n++] = from
    at[this.n++] = to
    at[this.n++] = back ? 1 : 0
  }

  closePath(): void {
    this.at[this.n++] = 4
  }

  play(to: Pen): void {
    const { at, n } = this
    for (let i = 0; i < n; ) {
      const kind = at[i++]
      if (kind === 0) to.moveTo(at[i++], at[i++])
      else if (kind === 1) to.lineTo(at[i++], at[i++])
      else if (kind === 2) to.quadraticCurveTo(at[i++], at[i++], at[i++], at[i++])
      else if (kind === 3) to.arc(at[i++], at[i++], at[i++], at[i++], at[i++], at[i++] === 1)
      else to.closePath()
    }
  }
}

/** How a strip is cut: its pieces and how long each is, how much the air holds it back, and how heavy it is. */
export interface Cut {
  links: number
  long: number
  air: number
  fall: number
  /** How soon each piece gives up swinging about by itself and goes along with the one before it. */
  stiff: number
  /** Half the width at each point along it, the pin included. */
  wide: readonly number[]
  end: 'fork' | 'point' | 'slant'
  /** How far it ripples, in units, when the air rushes past. */
  ripple: number
}

/** Where the middle of the strip runs and which way is across it, while one is being traced. */
const px = [0, 0, 0, 0, 0, 0, 0, 0]
const py = [...px]
const nx = [...px]
const ny = [...px]

/** Units a second. Nobody drags his clothes along faster than this. */
const FASTEST = 1500

export class Strip {
  protected readonly xs: number[]
  protected readonly ys: number[]
  protected readonly us: number[]
  protected readonly vs: number[]
  protected laid = false
  private wind = 0

  constructor(
    private readonly cut: Cut,
    /** So two strips side by side don't ripple as one. */
    private readonly seed: number,
  ) {
    const none = () => Array.from({ length: cut.links + 1 }, () => 0)
    this.xs = none()
    this.ys = none()
    this.us = none()
    this.vs = none()
  }

  /** Forgets where it was: it is laid out afresh behind whoever wears it. */
  drop(): void {
    this.laid = false
  }

  /** The pin has gone to (x, y), y down, in a wind that blows this fast along and down. The rest falls, the air drags at it, and each piece pulls the next. */
  follow(x: number, y: number, dt: number, wind: number, floor: number, up = 0): void {
    const { xs, ys, us, vs } = this
    const { links, long, air, fall, stiff } = this.cut
    let [fx, fy] = [xs[0], ys[0]]
    const went = Math.hypot(x - fx, y - fy)
    if (!this.laid || went > 170) {
      this.laid = true
      this.wind = 0
      for (let i = 0; i <= links; i++) {
        xs[i] = x - i * long * 0.94
        ys[i] = y + i * long * 0.34
        us[i] = vs[i] = 0
      }
      return
    }
    if (dt <= 0) return
    // A moment of the world in a sliver of a frame, as when a gun goes off: all of it is carried along rather than whipped.
    if (went > dt * FASTEST) {
      const k = 1 - (dt * FASTEST) / went
      const [mx, my] = [(x - fx) * k, (y - fy) * k]
      for (let i = 0; i <= links; i++) {
        xs[i] += mx
        ys[i] += my
      }
      fx += mx
      fy += my
    }
    const rush = Math.hypot((x - fx) / dt - wind, (y - fy) / dt)
    this.wind += (Math.min(1, rush / 420) - this.wind) * (1 - Math.exp(-dt * 12))
    const n = Math.min(10, Math.max(1, Math.ceil(dt / 0.006)))
    const h = dt / n
    us[0] = (x - fx) / dt
    vs[0] = (y - fy) / dt
    for (let s = 1; s <= n; s++) {
      xs[0] = fx + ((x - fx) * s) / n
      ys[0] = fy + ((y - fy) * s) / n
      for (let i = 1; i <= links; i++) {
        const [px, py] = [xs[i], ys[i]]
        us[i] += ((wind - us[i]) * air + (us[i - 1] - us[i]) * stiff) * h
        vs[i] += (fall + (up - vs[i]) * air + (vs[i - 1] - vs[i]) * stiff) * h
        const dx = px + us[i] * h - xs[i - 1]
        const dy = py + vs[i] * h - ys[i - 1]
        const far = Math.sqrt(dx * dx + dy * dy) || 1
        xs[i] = xs[i - 1] + (dx / far) * long
        ys[i] = Math.min(floor, ys[i - 1] + (dy / far) * long)
        us[i] = (xs[i] - px) / h
        vs[i] = (ys[i] - py) / h
      }
    }
  }

  /** Its outline, relative to (ox, oy), clockwise like the rest of the figure so that shapes on top of each other add up. */
  trace(to: Pen, ox: number, oy: number, t: number): void {
    const { xs, ys, cut } = this
    const { links, wide, end, ripple } = cut
    for (let i = 0; i <= links; i++) {
      const a = Math.max(0, i - 1)
      const b = Math.min(links, i + 1)
      const dx = xs[b] - xs[a]
      const dy = ys[b] - ys[a]
      const far = Math.sqrt(dx * dx + dy * dy) || 1
      nx[i] = -dy / far
      ny[i] = dx / far
      // A wave that runs down it and grows on the way.
      const by = ripple * this.wind * (i / links) * Math.sin(t * 24 - i * 0.8 + this.seed)
      px[i] = xs[i] - ox + nx[i] * by
      py[i] = ys[i] - oy + ny[i] * by
    }
    const [tx, ty] = [ny[links], -nx[links]]
    const w = wide[links]
    to.moveTo(px[0] - nx[0] * wide[0], py[0] - ny[0] * wide[0])
    for (let i = 1; i < links; i++) {
      const [x, y] = [px[i] - nx[i] * wide[i], py[i] - ny[i] * wide[i]]
      const [ex, ey] = [px[i + 1] - nx[i + 1] * wide[i + 1], py[i + 1] - ny[i + 1] * wide[i + 1]]
      to.quadraticCurveTo(x, y, i === links - 1 ? ex : (x + ex) / 2, i === links - 1 ? ey : (y + ey) / 2)
    }
    const [lx, ly, rx, ry] = [px[links] - nx[links] * w, py[links] - ny[links] * w, px[links] + nx[links] * w, py[links] + ny[links] * w]
    if (links === 1) to.lineTo(lx, ly)
    if (end === 'fork') {
      to.lineTo(lx + tx * w * 1.3, ly + ty * w * 1.3)
      to.lineTo(px[links] - tx * w * 0.6, py[links] - ty * w * 0.6)
      to.lineTo(rx + tx * w * 1.3, ry + ty * w * 1.3)
    } else if (end === 'point') to.lineTo(px[links] + tx * w * 1.5, py[links] + ty * w * 1.5)
    else to.lineTo(lx + tx * w * 1.5, ly + ty * w * 1.5)
    to.lineTo(rx, ry)
    for (let i = links - 1; i > 0; i--) {
      const [x, y] = [px[i] + nx[i] * wide[i], py[i] + ny[i] * wide[i]]
      const [ex, ey] = [px[i - 1] + nx[i - 1] * wide[i - 1], py[i - 1] + ny[i - 1] * wide[i - 1]]
      to.quadraticCurveTo(x, y, i === 1 ? ex : (x + ex) / 2, i === 1 ? ey : (y + ey) / 2)
    }
    if (links === 1) to.lineTo(px[0] + nx[0] * wide[0], py[0] + ny[0] * wide[0])
    to.closePath()
  }
}
