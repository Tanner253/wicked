/**
 * The burning fuse in the header, on a canvas: a twisted rope that hangs and
 * sways, the poster's flame at its tip, sparks that fall and bounce, a wisp of
 * smoke. Flat inks only. It draws 30 times a second and nothing while the tab
 * is hidden; all of it is one small strip.
 */

const INK = '#ebe0ca'
const RED = '#ec4a57'
const AMBER = '#ffbd4a'
const DARK = '#18181a'
const CHAR = '#6b6358'
const SMOKE = '#3a3a40'

/** Room above the strip for the flame, and past its right end for sparks that fly over the stick. */
export const HEADROOM = 44
export const OVERHANG = 70
/** Where the rope starts, so the flame fits in at 0 too. */
const LEFT = 20
const FRAME_MS = 1000 / 30
/** How long the spark takes to run the rest of the fuse when it goes off. */
export const RUN_MS = 520

interface Spark {
  x: number
  y: number
  vx: number
  vy: number
  age: number
  life: number
  color: string
  size: number
}
interface Puff {
  x: number
  y: number
  r: number
  age: number
}

export class FuseScene {
  private readonly g: CanvasRenderingContext2D
  private readonly art = new Image()
  private width = 0
  private height = 0
  private shown = 0
  private target = 0
  private sparks: Spark[] = []
  private puffs: Puff[] = []
  private heat = 0
  private label: { text: string; at: number } | null = null
  private run: { from: number; at: number } | null = null
  private laid = 1
  private last = 0
  private t = 0
  private raf = 0

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly still: boolean,
  ) {
    this.g = canvas.getContext('2d')!
    this.art.src = '/brand/fuse-flame.webp'
    this.art.onload = () => this.still && this.draw()
    if (!still) this.raf = requestAnimationFrame(this.frame)
  }

  destroy() {
    cancelAnimationFrame(this.raf)
  }

  resize(width: number, height: number) {
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    this.width = width
    this.height = height
    const [w, h] = [width + OVERHANG, height + HEADROOM]
    this.canvas.width = Math.round(w * dpr)
    this.canvas.height = Math.round(h * dpr)
    this.canvas.style.width = `${w}px`
    this.canvas.style.height = `${h}px`
    this.g.setTransform(dpr, 0, 0, dpr, 0, HEADROOM * dpr)
    if (this.still) this.draw()
  }

  /** How far it has burned, 0 to 1. */
  set(p: number) {
    this.target = p
    if (this.still) {
      this.shown = p
      this.draw()
    }
  }

  /** Something was set aside for the next burn: the flame catches it. */
  flare(text: string) {
    if (this.still || this.run) return
    this.heat = 1
    this.label = { text, at: this.t }
    this.spit(12, 1.4)
  }

  /** The spark runs to the end; `bang` is called as it gets there, and then a new fuse is laid. */
  burst(bang: () => void) {
    if (this.still) return bang()
    this.run = { from: this.shown, at: this.t }
    this.onBang = bang
  }
  private onBang: (() => void) | null = null

  // ---------------------------------------------------------------- the rope

  /** The height of the rope at x: it hangs between its two ends, and moves a little. */
  private rope(x: number): number {
    const w = this.width
    const u = Math.min(1, Math.max(0, x / w))
    const hang = Math.min(9, w / 40)
    const mid = this.height / 2
    const sway = Math.sin(this.t * 0.9) * 0.9 + Math.sin(this.t * 0.37 + 1) * 0.7
    // Still at the stick, loose at the other end.
    return mid + hang * Math.sin(u * Math.PI) * (0.75 + 0.12 * sway) + (1 - u) * Math.sin(this.t * 1.3 + u * 9) * 0.9 + Math.sin(u * w * 0.045) * 1.6 * (1 - u)
  }

  private frame = (ms: number) => {
    this.raf = requestAnimationFrame(this.frame)
    if (ms - this.last < FRAME_MS - 2) return
    const dt = Math.min(0.1, (ms - this.last) / 1000)
    this.last = ms
    this.t += dt
    this.step(dt)
    this.draw()
  }

  private step(dt: number) {
    if (this.run) {
      const k = ((this.t - this.run.at) * 1000) / RUN_MS
      this.shown = this.run.from + (1 - this.run.from) * Math.min(1, k * k)
      this.spit(4, 1.3)
      if (k >= 1) {
        this.run = null
        this.spit(40, 2.4)
        this.onBang?.()
        this.onBang = null
        // The new rope runs out from the stick before it is lit.
        this.laid = -0.9
        this.shown = this.target
      }
    } else {
      this.shown += (this.target - this.shown) * Math.min(1, dt * 2.6)
    }
    if (this.laid < 1) this.laid = Math.min(1, this.laid + dt * 1.7)
    this.heat = Math.max(0, this.heat - dt * 2.2)
    if (this.lit && Math.random() < dt * 9) this.spit(1, 1)
    if (this.lit && Math.random() < dt * 5) {
      const [x, y] = this.tip()
      this.puffs.push({ x: x - 3, y: y - 24, r: 1.5 + Math.random() * 1.6, age: 0 })
    }
    const floor = this.height - 2
    for (const s of this.sparks) {
      s.age += dt
      s.vy += 420 * dt
      s.x += s.vx * dt
      s.y += s.vy * dt
      if (s.y > floor && s.vy > 0) {
        s.y = floor
        s.vy *= -0.42
        s.vx *= 0.7
      }
    }
    this.sparks = this.sparks.filter(s => s.age < s.life)
    for (const p of this.puffs) {
      p.age += dt
      p.y -= dt * 13
      p.x -= dt * (7 + 6 * Math.sin(p.age * 4))
    }
    this.puffs = this.puffs.filter(p => p.age < 1.1)
  }

  private get lit() {
    return this.laid >= 1
  }

  private tip(): [number, number] {
    const x = LEFT + (this.width - LEFT) * this.shown
    return [x, this.rope(x)]
  }

  private spit(n: number, force: number) {
    const [x, y] = this.tip()
    for (let i = 0; i < n && this.sparks.length < 90; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.62) * 2.5
      const v = (55 + Math.random() * 95) * force
      this.sparks.push({ x, y: y - 6, vx: Math.cos(a) * v, vy: Math.sin(a) * v, age: 0, life: 0.45 + Math.random() * 0.65, color: [INK, AMBER, RED][Math.floor(Math.random() * 3)], size: 1.3 + Math.random() * 1.1 })
    }
  }

  // ---------------------------------------------------------------- drawing

  private draw() {
    const { g, width: w, height: h } = this
    g.clearRect(0, -HEADROOM, w + OVERHANG, h + HEADROOM)
    const [tx, ty] = this.tip()
    const from = this.laid < 1 ? w - (w - tx) * Math.max(0, this.laid) : tx

    // What has burned: crumbs of ash along where the rope hung.
    g.fillStyle = CHAR
    for (let x = LEFT, i = 0; x < tx - 7; x += 6 + ((i * 7) % 5), i++) g.fillRect(x, this.rope(x) + ((i * 5) % 3) - 1, 1.5 + (i % 3), 1.5)

    this.strands(from, w + 5)

    for (const p of this.puffs) {
      g.fillStyle = SMOKE
      g.beginPath()
      g.arc(p.x, p.y, Math.max(0, p.r * (1 + p.age * 1.6) * (1 - Math.max(0, p.age - 0.6) * 2)), 0, 7)
      g.fill()
    }
    if (this.lit) this.flame(tx, ty)
    for (const s of this.sparks) {
      g.strokeStyle = s.color
      g.lineWidth = s.size * (1 - (s.age / s.life) ** 3)
      g.lineCap = 'round'
      g.beginPath()
      g.moveTo(s.x, s.y)
      g.lineTo(s.x - s.vx * 0.028, s.y - s.vy * 0.028)
      g.stroke()
    }
    this.note(tx)
  }

  /** Cream strands with a red underside and dark twists, inked round the outside: the rope on the poster. */
  private strands(from: number, to: number) {
    const { g } = this
    if (to - from < 2) return
    const line = (dy: number, color: string, width: number, start = from) => {
      g.strokeStyle = color
      g.lineWidth = width
      g.beginPath()
      g.moveTo(start, this.rope(start) + dy)
      for (let x = start + 5; x < to; x += 5) g.lineTo(x, this.rope(x) + dy)
      g.lineTo(to, this.rope(to) + dy)
      g.stroke()
    }
    g.lineCap = 'round'
    g.lineJoin = 'round'
    line(0, DARK, 8.6)
    line(0, INK, 5.8)
    g.lineCap = 'butt'
    line(1.9, RED, 2)
    g.strokeStyle = DARK
    g.lineWidth = 1.5
    g.beginPath()
    // Counted from the stick, so the twists stay put as it burns.
    for (let x = to - 2; x > from + 3; x -= 7) {
      const y = this.rope(x)
      g.moveTo(x + 2.4, y - 3.2)
      g.quadraticCurveTo(x + 0.6, y - 0.4, x - 2.4, y + 3.2)
    }
    g.stroke()
    if (!this.lit) return
    // The burning end.
    g.lineCap = 'round'
    g.strokeStyle = DARK
    g.lineWidth = 7
    g.beginPath()
    g.moveTo(from, this.rope(from))
    g.lineTo(from + 4, this.rope(from + 4))
    g.stroke()
    g.fillStyle = AMBER
    g.fillRect(from + 5, this.rope(from + 5) - 2.5, 1.6, 5)
  }

  private flame(x: number, y: number) {
    const { g, art } = this
    if (!art.complete || art.naturalWidth === 0) return
    const [cw, ch] = [art.naturalWidth / 2, art.naturalHeight]
    // Redrawn on every third frame, like an animation on paper.
    const beat = Math.floor(this.t * 11)
    const r = (n: number) => {
      const v = Math.sin((beat + 1) * 12.9898 + n * 78.233) * 43758.5453
      return v - Math.floor(v)
    }
    const size = (60 / ch) * (1 + this.heat * 0.55 + (this.run ? 0.35 : 0))
    const put = (cell: 0 | 1, sx: number, sy: number, skew: number, turn: number) => {
      g.save()
      g.translate(x, y + 1)
      g.rotate(turn)
      g.transform(sx, 0, skew, sy, 0, 0)
      // The foot of the flame in the picture.
      g.drawImage(art, cell * cw, 0, cw, ch, -0.43 * cw * size, -0.72 * ch * size, cw * size, ch * size)
      g.restore()
    }
    if (this.still || r(1) > 0.22) put(1, 0.9 + r(2) * 0.3, 0.9 + r(3) * 0.3, 0, (r(4) - 0.5) * 0.5)
    put(0, 0.94 + r(5) * 0.16, 0.92 + r(6) * 0.24, (r(7) - 0.5) * 0.34, -0.1 + (r(8) - 0.5) * 0.12)
  }

  /** What was just set aside, rising off the rope. */
  private note(tx: number) {
    if (!this.label) return
    const age = this.t - this.label.at
    if (age > 1.8) return void (this.label = null)
    const { g } = this
    g.font = `700 12px ${getComputedStyle(this.canvas).fontFamily}`
    const w = g.measureText(this.label.text).width
    const right = tx + 26 + w < this.width
    g.globalAlpha = Math.min(1, (1.8 - age) * 3)
    g.fillStyle = AMBER
    g.fillText(this.label.text, right ? tx + 26 : tx - 26 - w, this.height / 2 - 6 - 7 * Math.min(1, age * 3))
    g.globalAlpha = 1
  }
}
