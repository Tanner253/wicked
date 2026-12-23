import { charm, type Charm } from './badges'
import { INK, type Prints } from './prints'
import * as T from './tune'
import type { Run } from './types'

/**
 * What is read during a run, top left: the score, the candles, the streak on
 * its own burning fuse, and what is held. Printed once and stamped from then
 * on, because this is drawn on every frame. Digits are all as wide as each
 * other and everything has its own place, so nothing moves aside for anything.
 */

type G = CanvasRenderingContext2D

/** What the scene knows and this doesn't. */
export interface Glance {
  w: number
  h: number
  dpr: number
  /** Where the page's own strip ends. */
  top: number
  t: number
  still: boolean
  /** The most candles ever held, to know when this is more. */
  best: number
  flame: HTMLImageElement
}

const sheet = (w: number, h: number, k: number): [HTMLCanvasElement, G] => {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.ceil(w * k))
  c.height = Math.max(1, Math.ceil(h * k))
  const g = c.getContext('2d')!
  g.scale(k, k)
  return [c, g]
}

const hash = (n: number) => {
  const v = Math.sin(n * 127.1 + 11.7) * 43758.5453
  return v - Math.floor(v)
}

/** On a whole pixel of the screen, k to a unit: a picture that lands between two is soft, and slow to put down. */
const snap = (v: number, k: number) => Math.round(v * k) / k

/** From 0 to 1, a little past it, and back. */
const over = (k: number) => 1 + 2.4 * (k - 1) ** 3 + 1.4 * (k - 1) ** 2

const GLYPHS = '0123456789,×'
type Ink = 'rim' | 'cream' | 'red' | 'amber' | 'grey'

/** A set of figures: every digit in a box of the same width, in several inks, on one sheet. */
class Digits {
  private readonly art: HTMLCanvasElement
  private readonly at: number[] = []
  private readonly wide: number[] = []
  private readonly inks: Ink[]
  private readonly rim: number
  /** The height of a box, and where the figures stand in it. */
  readonly high: number
  readonly base: number

  constructor(
    readonly size: number,
    family: string,
    weight: number,
    rim: number,
    private readonly k: number,
    inks: Ink[],
    narrow = false,
  ) {
    this.inks = ['rim', ...inks]
    this.rim = rim = snap(rim, k)
    this.base = snap(size * 0.74 + rim, k)
    this.high = snap(size * 0.93 + rim * 2, k)
    const [, ruler] = sheet(1, 1, 1)
    const set = (g: G) => {
      g.font = `${weight} ${size}px ${family}`
      // Browsers that can't set narrow type in a canvas get it wide, and the boxes with it.
      if (narrow) g.fontStretch = 'condensed'
    }
    set(ruler)
    const widths = [...GLYPHS].map(ch => ruler.measureText(ch).width)
    const box = Math.max(...widths.slice(0, 10)) * 0.965
    let x = 0
    ;[...GLYPHS].forEach((_, i) => {
      this.at.push(x)
      this.wide.push(snap(i < 10 ? box : widths[i] + size * 0.03, k))
      x += this.wide[i] + rim * 2 + 2
    })
    const [c, g] = sheet(x, (this.high + 2) * this.inks.length, k)
    set(g)
    g.lineJoin = 'round'
    g.lineWidth = rim * 2
    this.inks.forEach((ink, row) => {
      g.fillStyle = g.strokeStyle = ink === 'rim' ? INK.paper : INK[ink]
      ;[...GLYPHS].forEach((ch, i) => {
        const [left, y] = [this.at[i] + rim + (this.wide[i] - widths[i]) / 2, row * (this.high + 2) + this.base]
        if (ink === 'rim') g.strokeText(ch, left, y)
        g.fillText(ch, left, y)
        // A one this wide needs a foot to stand on. The font has such a one, but a canvas can't ask for it.
        if (ch !== '1' || weight < 700) return
        const [fw, fh] = [box * 0.86, size * 0.13]
        if (ink === 'rim') g.strokeRect(this.at[i] + rim + (box - fw) / 2, y - fh, fw, fh)
        g.fillRect(this.at[i] + rim + (box - fw) / 2, y - fh, fw, fh)
      })
    })
    this.art = c
  }

  width(text: string): number {
    let w = 0
    for (const ch of text) w += this.wide[GLYPHS.indexOf(ch)]
    return w
  }

  widthOf(ch: string): number {
    return this.wide[GLYPHS.indexOf(ch)]
  }

  /** One figure, its box's corner at (x, y). */
  put(g: G, ch: string, ink: Ink, x: number, y: number) {
    const i = GLYPHS.indexOf(ch)
    const { k, rim, high } = this
    const w = this.wide[i] + rim * 2
    g.drawImage(this.art, this.at[i] * k, this.inks.indexOf(ink) * (high + 2) * k, w * k, high * k, snap(x - rim, k), snap(y, k), w, high)
  }

  /** A whole number, standing on y. */
  write(g: G, text: string, ink: Ink, x: number, y: number) {
    for (const row of ['rim', ink] as const) {
      let at = x
      for (const ch of text) {
        this.put(g, ch, row, at, y - this.base)
        at += this.widthOf(ch)
      }
    }
    return this.width(text)
  }
}

const KICK_S = 0.07

/** A number set in single figures. One that changes is knocked into place from just below, and can be read all the while. */
class Counter {
  /** Counted from the right, so a longer number moves nothing. */
  private now: string[] = []
  private at: number[] = []
  text = ''

  clear() {
    this.now = []
    this.at = []
    this.text = ''
  }

  set(text: string, t: number, still: boolean) {
    if (text === this.text) return
    this.text = text
    const n = text.length
    for (let i = 0; i < n; i++) {
      const ch = text[n - 1 - i]
      if (this.now[i] === ch) continue
      this.now[i] = ch
      this.at[i] = still ? -9 : t
    }
    this.now.length = n
  }

  /** Left edge at x, standing on y. `slip` is how far the red plate is off. */
  draw(g: G, set: Digits, ink: Ink, x: number, y: number, t: number, slip: number): number {
    const top = y - set.base
    const row = (as: Ink, dx: number, dy: number) => {
      let at = x + dx
      for (let i = this.now.length - 1; i >= 0; i--) {
        const k = Math.min(1, (t - this.at[i]) / KICK_S)
        set.put(g, this.now[i], as, at, top + dy + (1 - k) ** 2 * set.high * 0.17)
        at += set.widthOf(this.now[i])
      }
      return at - x - dx
    }
    row('rim', 0, 0)
    if (slip > 0) row('red', slip, slip * 0.8)
    return row(ink, 0, 0)
  }
}

/** Something held, in its own place until it is gone. */
interface Slot {
  kind: Charm
  since: number
  /** When it went. */
  left: number
  /** How much of its time is left, or null if it stays until it is needed. */
  time: number | null
  all: number
  n: number
}

interface Layout {
  /** The score stands here, and gets smaller sooner than wider than this. */
  x: number
  y: number
  size: number
  room: number
  candles: number
  /** The middle of the fuse, where it starts and how much room it has with its number. */
  streak: { x: number; y: number; room: number }
  chips: { x: number; y: number; r: number }
}

/** How far in from the right edge the page's own buttons reach during a run: sound, pause and the way out. */
const BUTTONS = 194

/** Desk, phone, and phone on its side. All of it counts from the end of the page's own strip. */
function layout(w: number, h: number): Layout {
  if (h < 500) return { x: 16, y: 40, size: 42, room: 104, candles: 57, streak: { x: 140, y: 27, room: 144 }, chips: w < 660 ? { x: 33, y: 86, r: 17 } : { x: 310, y: 30, r: 17 } }
  if (w >= 640) return { x: 26, y: 62, size: 62, room: 260, candles: 86, streak: { x: 28, y: 130, room: 196 }, chips: { x: 49, y: 195, r: 20 } }
  // An upright phone has the page's buttons beside the score, so all else goes below it.
  if (w >= 372) return { x: 16, y: 45, size: 45, room: w - BUTTONS - 16, candles: 63, streak: { x: 19, y: 95, room: 134 }, chips: { x: 183, y: 95, r: 17 } }
  return { x: 14, y: 43, size: 42, room: w - BUTTONS - 14, candles: 60, streak: { x: 17, y: 90, room: 124 }, chips: { x: 170, y: 90, r: 15 } }
}

/** How large the number on the fuse is: it grows at five and at nine. */
const GROWN = [0.66, 0.84, 1] as const
const grown = (streak: number) => (streak >= 9 ? 2 : streak >= 5 ? 1 : 0)
const CUT_S = 0.2
/** How long the score stays up after the end. */
const LAST_S = 0.8
const CORD_H = 22
/** The fuse isn't quite straight. */
const bend = (u: number) => Math.sin(u * 5.4 + 0.5) * 1.8 * Math.min(1, u * 3)

export class Panel {
  private key = ''
  private at!: Layout
  private big!: Digits
  private small!: Digits
  private times!: Digits
  private cord!: HTMLCanvasElement
  private long = 0
  private stars: HTMLCanvasElement[] = []
  private readonly pictures = new Map<string, HTMLCanvasElement>()

  private readonly score = new Counter()
  private beat = -1
  private last = 0
  /** The score as shown, on its way to the real one, and how recently more came in than a candle is worth. */
  private shown = 0
  private had = 0
  private bump = 0
  /** The streak as shown: its number, when that changed, how much fuse is drawn, and the one that just burned out. */
  private streak = 0
  private struck = -9
  private raised = -9
  private rope = 0
  private lost: { n: number; at: number } | null = null
  private slots: (Slot | null)[] = []
  private count = { n: -1, text: '' }
  private died = 0

  constructor(
    private readonly font: string,
    private readonly mono: string,
  ) {}

  reset() {
    this.score.clear()
    this.beat = -1
    this.shown = this.had = this.bump = this.streak = this.rope = 0
    this.struck = this.raised = -9
    this.lost = null
    this.slots = []
  }

  /** Prints everything afresh when the screen changes. */
  private fit(v: Glance) {
    const key = `${v.w}x${v.h}@${v.dpr}`
    if (key === this.key) return
    this.key = key
    const k = v.dpr
    this.at = layout(v.w, v.h)
    this.big = new Digits(this.at.size, this.font, 800, this.at.size * 0.085, k, ['red', 'cream'], true)
    this.small = new Digits(this.at.size > 50 ? 16 : 12.5, this.mono, 700, 3, k, ['cream', 'grey', 'amber'])
    this.times = new Digits(this.at.size * (this.at.size > 50 ? 0.72 : 0.84), this.font, 800, 3.4, k, ['cream', 'amber', 'red'], true)
    this.long = Math.round(this.at.streak.room - this.times.width('×10') * 0.92 - 16)
    this.cord = this.braid(this.long, k)
    this.stars = [0, 1, 2].map(i => this.star(i, k))
    this.pictures.clear()
  }

  /** The same cord as the one on the bag, laid out flat, with what will be left of it underneath. */
  private braid(long: number, k: number): HTMLCanvasElement {
    const [c, g] = sheet(long + 8, CORD_H * 2, k)
    const line = (ink: string, wide: number, dy = 0) => {
      g.strokeStyle = ink
      g.lineWidth = wide
      g.beginPath()
      for (let x = 0; x <= long; x += 3) g.lineTo(x + 4, CORD_H / 2 + bend(x / long) + dy)
      g.stroke()
    }
    g.lineCap = 'round'
    line(INK.paper, 11)
    line(INK.cream, 6)
    g.lineCap = 'butt'
    line(INK.red, 2.2, 1.9)
    g.strokeStyle = INK.paper
    g.lineWidth = 1.5
    g.beginPath()
    for (let x = 5; x < long; x += 6) {
      const y = CORD_H / 2 + bend(x / long)
      g.moveTo(x + 6.2, y - 3.6)
      g.lineTo(x + 1.8, y + 3.6)
    }
    g.stroke()
    // Ash.
    for (let x = 2; x < long; x += 4.5) {
      const y = CORD_H * 1.5 + bend(x / long) + (hash(x) - 0.5) * 2
      g.fillStyle = INK.paper
      g.fillRect(x + 2, y - 3, 6, 6)
      g.fillStyle = INK.grey
      g.fillRect(x + 4, y - 0.9, 1.4 + hash(x + 3) * 2, 1.8)
    }
    return c
  }

  /** What a streak of nine stands on. Three prints of it, shown in turn. */
  private star(i: number, k: number): HTMLCanvasElement {
    const r = this.times.size * 0.76
    const [c, g] = sheet(r * 3, r * 2.6, k)
    g.translate(r * 1.5, r * 1.3)
    g.scale(1.22, 0.94)
    // Blunter than the bangs on the road: there is a number to be read on it.
    g.beginPath()
    for (let n = 0; n < 24; n++) {
      const a = (n / 24) * Math.PI * 2 + i * 0.09
      const far = n % 2 ? r * 0.8 : r * (1 + hash(n + i * 31) * 0.2)
      g.lineTo(Math.cos(a) * far, Math.sin(a) * far)
    }
    g.closePath()
    g.lineJoin = 'round'
    g.strokeStyle = INK.paper
    g.lineWidth = 8
    g.stroke()
    g.fillStyle = INK.red
    g.fill()
    return c
  }

  /** A word, once. */
  private word(text: string, ink: string, k: number): HTMLCanvasElement {
    const key = `${text}|${ink}`
    let made = this.pictures.get(key)
    if (!made) {
      const size = this.small.size
      const [c, g] = sheet(text.length * size * 0.62 + 10, size * 1.6, k)
      g.font = `600 ${size}px ${this.mono}`
      g.lineJoin = 'round'
      g.strokeStyle = INK.paper
      g.lineWidth = 6
      g.strokeText(text, 5, size * 1.1)
      g.fillStyle = ink
      g.fillText(text, 5, size * 1.1)
      this.pictures.set(key, (made = c))
    }
    return made
  }

  draw(g: G, run: Run, prints: Prints, v: Glance) {
    this.fit(v)
    const dt = Math.min(0.1, Math.max(0, v.t - this.last))
    this.last = v.t
    if (run.t < CUT_S && !v.still) this.cut(g, v, run.t / CUT_S)
    // The file on the run says all of this again: before it comes, this goes.
    if (run.mode !== 'dead') this.died = v.t
    const away = Math.max(0, (v.t - this.died - LAST_S) / 0.1)
    if (away >= 1 || (away > 0 && v.still)) return
    g.save()
    g.translate(0, v.top - away * away * 150)
    this.points(g, run, v, dt)
    this.held(g, run, v)
    if (run.mode !== 'dead') this.chips(g, run, prints, v)
    this.burning(g, run, v, dt)
    g.restore()
  }

  /** A run begins with a cut: two inks and the paper are pulled off to the right. */
  private cut(g: G, v: Glance, k: number) {
    const lean = v.h * 0.22
    // On a few drawings, like everything that is quick.
    const x = (Math.ceil(k * 7) / 7) ** 1.4 * (v.w + lean + 90) - lean
    for (const [back, ink] of [[0, INK.violet], [34, INK.red], [90, INK.paper]] as const) {
      g.fillStyle = ink
      g.beginPath()
      g.moveTo(x + back + lean, 0)
      g.lineTo(v.w + 1, 0)
      g.lineTo(v.w + 1, v.h)
      g.lineTo(x + back, v.h)
      g.fill()
    }
  }

  private points(g: G, run: Run, v: Glance, dt: number) {
    const { at, big } = this
    const plain = T.POINTS.candle * 2.6 * run.leverage
    if (run.score - this.had > plain) this.bump = 1
    else this.bump *= Math.exp(-dt * 10)
    this.had = run.score
    // Fifteen numbers a second: more is only a blur. A candle is simply added, a trick is counted up to in a few.
    const beat = Math.floor(v.t * 15)
    if (beat !== this.beat) {
      this.beat = beat
      const more = run.score - this.shown
      this.shown = more <= plain || v.still ? run.score : this.shown + Math.round(more * 0.09) * 5
      this.score.set(this.shown.toLocaleString('en-US'), v.t, v.still)
    }
    const bump = v.still ? 0 : this.bump
    const slip = at.size * (0.035 + bump * 0.05)
    const fits = Math.min(1, at.room / big.width(this.score.text))
    if (fits === 1 && bump < 0.02) return void this.score.draw(g, big, 'cream', at.x, at.y, v.t, slip)
    // A good one is stamped on, and the plates slip.
    const k = fits * (1 + bump * 0.1)
    g.save()
    g.translate(at.x, at.y)
    g.scale(k, k)
    this.score.draw(g, big, 'cream', 0, 0, v.t, slip)
    g.restore()
  }

  private held(g: G, run: Run, v: Glance) {
    const { at, small } = this
    const more = v.best > 0 && run.candles > v.best
    // What the score is counted in. How many candles that took is for wider sheets.
    const put = (word: HTMLCanvasElement, x: number) => {
      g.drawImage(word, snap(x - 5, v.dpr), snap(at.candles - small.size * 1.1, v.dpr), word.width / v.dpr, word.height / v.dpr)
      return x + word.width / v.dpr - 10
    }
    let x = put(this.word('SOLAMIs', INK.cream, v.dpr), at.x + 1)
    if (v.w < 640) return
    if (this.count.n !== run.candles) this.count = { n: run.candles, text: run.candles.toLocaleString('en-US') }
    x += small.size * 1.1
    x += small.write(g, this.count.text, more ? 'amber' : 'cream', x, at.candles)
    put(this.word(run.candles === 1 ? 'candle' : 'candles', more ? INK.amber : INK.grey, v.dpr), x + small.size * 0.5)
  }

  /** The streak: a number on a lit fuse. When the fuse is gone, so is the streak. */
  private burning(g: G, run: Run, v: Glance, dt: number) {
    const { at, times } = this
    const n = run.streak > 1 && run.mode !== 'dead' ? run.streak : 0
    // The star behind it is wider than the number, and mustn't lose a point off the page.
    const x = grown(n) === 2 ? Math.max(at.streak.x, this.stars[0].width / v.dpr / 2 - (times.width(`×${n}`) * GROWN[2]) / 2 + 6) : at.streak.x
    const { y } = at.streak
    if (n !== this.streak) {
      if (n > this.streak) {
        this.struck = v.t
        if (grown(n) > grown(this.streak) && this.streak) this.raised = v.t
      } else if (this.streak) this.lost = { n: this.streak, at: v.t }
      this.streak = n
    }
    if (this.lost) this.dropped(g, v)
    if (!n) return void (this.rope = 0)
    // It burns down evenly, and a new trick runs it back out in a few frames.
    const left = Math.max(0, Math.min(1, run.streakLeft / T.STREAK_S))
    this.rope = left < this.rope || v.still ? left : this.rope + (left - this.rope) * (1 - Math.exp(-dt * 26))
    const level = grown(n)
    const age = v.t - this.struck
    const hit = v.still ? 0 : Math.max(0, 1 - age / 0.13)
    const size = GROWN[level] * (1 + hit * hit * (level + 1) * 0.16)
    const text = `×${n}`
    const w = times.width(text) * GROWN[level]
    // The fuse, from the number to where it burns.
    const k = v.dpr
    const from = snap(x + w + 5, k)
    const long = snap(this.long * this.rope, k)
    g.drawImage(this.cord, (4 + long) * k, CORD_H * k, (this.long - long + 4) * k, CORD_H * k, from + 4 + long, y - CORD_H / 2, this.long - long + 4, CORD_H)
    if (long > 0.5) g.drawImage(this.cord, 0, 0, (4 + long) * k, CORD_H * k, from, y - CORD_H / 2, 4 + long, CORD_H)
    if (level === 2) {
      const art = this.stars[v.still ? 0 : Math.floor(v.t * 7) % 3]
      const [sw, sh] = [art.width / k, art.height / k]
      g.drawImage(art, snap(x + w / 2 - sw / 2, k), snap(y - sh / 2, k), sw, sh)
    } else if (!v.still && v.t - this.raised < 0.12) {
      const art = this.stars[1]
      g.drawImage(art, x + w / 2 - art.width / k / 2, y - art.height / k / 2, art.width / k, art.height / k)
    }
    g.save()
    g.translate(x + w / 2, y)
    // In its last second it can't hold still.
    const nervous = left < 0.28 && !v.still ? (Math.floor(v.t * 12) % 2 ? 1 : -1) * 0.05 : 0
    g.rotate((level === 2 ? -0.06 : 0) + nervous)
    g.scale(size, size)
    times.write(g, text, level === 1 ? 'amber' : 'cream', -times.width(text) / 2, times.size * 0.35)
    g.restore()
    this.spark(g, v, from + 4 + long, y + bend(this.rope), 1 - left)
  }

  /** The number falls off once its fuse has burned through. */
  private dropped(g: G, v: Glance) {
    const { n, at } = this.lost!
    const age = v.t - at
    if (age > 0.3 || v.still) return void (this.lost = null)
    const { x, y } = this.at.streak
    const size = GROWN[grown(n)]
    g.save()
    g.translate(x + (this.times.width(`×${n}`) * size) / 2 - age * 20, y + age * age * 620)
    g.rotate(-age * 2.4)
    g.scale(size, size)
    this.times.write(g, `×${n}`, 'red', -this.times.width(`×${n}`) / 2, this.times.size * 0.35)
    g.restore()
  }

  /** The poster's own flame, redrawn eleven times a second. */
  private spark(g: G, v: Glance, x: number, y: number, near: number) {
    const { flame } = v
    if (!flame.naturalWidth) return
    const [cw, ch] = [flame.naturalWidth / 2, flame.naturalHeight]
    const beat = Math.floor(v.t * 11)
    const r = (n: number) => (v.still ? 0.5 : hash(beat * 3.7 + n))
    const size = ((24 + near * 12) / ch) * (0.9 + r(9) * 0.2)
    g.save()
    g.translate(x, y)
    g.rotate((r(4) - 0.5) * 0.6)
    g.drawImage(flame, cw, 0, cw, ch, -0.43 * cw * size, -0.72 * ch * size, cw * size, ch * size)
    g.rotate(-0.16 - (r(4) - 0.5) * 0.6)
    g.drawImage(flame, 0, 0, cw, ch, -0.43 * cw * size, -0.72 * ch * size, cw * size, ch * size)
    g.restore()
  }

  // ----------------------------------------------------------------- what is held

  /** Everything keeps the place it was given until it is gone. */
  private chips(g: G, run: Run, prints: Prints, v: Glance) {
    this.hold('euphoria', run.high > 0, run.high, T.HIGH_S, 1, v.t)
    this.hold('leverage', run.leverage > 1, run.leverageLeft, T.LEVERAGE_S, 1, v.t)
    this.hold('wallet', run.guard > 0, run.guard, T.GUARD_S, 1, v.t)
    this.hold('diamond', run.diamond, null, 1, 1, v.t)
    this.hold('cat', run.cats > 0, null, 1, run.cats, v.t)
    const { x, y, r } = this.at.chips
    this.slots.forEach((s, i) => {
      if (s) this.chip(g, s, x + i * (r * 2 + 9), y, r, run, prints, v)
    })
  }

  private hold(kind: Charm, on: boolean, time: number | null, all: number, n: number, t: number) {
    const i = this.slots.findIndex(s => s?.kind === kind && s.left < 0)
    if (i >= 0) {
      const s = this.slots[i]!
      if (!on) s.left = t
      else {
        // More of the same: it is stamped again.
        if (n > s.n || (time !== null && s.time !== null && time > s.time + 0.5)) s.since = t
        s.time = time
        s.n = n
      }
      return
    }
    if (!on) return
    const made: Slot = { kind, since: t, left: -1, time, all, n }
    const free = this.slots.findIndex(s => !s)
    if (free >= 0) this.slots[free] = made
    else this.slots.push(made)
  }

  private chip(g: G, s: Slot, x: number, y: number, r: number, run: Run, prints: Prints, v: Glance) {
    const gone = s.left >= 0 ? (v.t - s.left) / 0.1 : 0
    if (gone >= 1 || (s.left >= 0 && v.still)) return void (this.slots[this.slots.indexOf(s)] = null)
    const age = v.still ? 1 : Math.min(1, (v.t - s.since) / 0.16)
    const size = (1.7 - 0.7 * over(age)) * (1 - gone)
    g.save()
    g.translate(x, y)
    if (size !== 1) g.scale(size, size)
    const art = this.picture(s.kind, s.kind === 'leverage' ? run.leverage : 1, r, prints, v.dpr)
    const wide = art.width / v.dpr
    g.drawImage(art, -wide / 2, -wide / 2, wide, wide)
    if (s.time !== null) {
      const late = s.time < 2
      // Runs out clockwise from the top. In the last two seconds it blinks.
      g.strokeStyle = late ? INK.red : INK.cream
      if (!late || v.still || Math.floor(v.t * 8) % 2) {
        g.lineWidth = 4
        g.beginPath()
        g.arc(0, 0, r, -Math.PI / 2 + (1 - s.time / s.all) * Math.PI * 2, Math.PI * 1.5)
        g.stroke()
      }
      const sec = String(Math.ceil(s.time))
      this.small.write(g, sec, late ? 'amber' : 'cream', r * 0.62, r + 2)
    } else if (s.n > 1) this.small.write(g, `×${s.n}`, 'cream', r * 0.4, r + 2)
    g.restore()
  }

  /** The disc with its picture on it. */
  private picture(kind: Charm, leverage: number, r: number, prints: Prints, k: number): HTMLCanvasElement {
    const key = `${kind}${leverage}`
    let made = this.pictures.get(key)
    if (!made) {
      const half = r + 6
      const [c, g] = sheet(half * 2, half * 2, k)
      g.translate(half, half)
      g.fillStyle = INK.paper
      g.beginPath()
      g.arc(0, 0, r + 5, 0, 7)
      g.fill()
      g.strokeStyle = INK.far3
      g.lineWidth = 4
      g.beginPath()
      g.arc(0, 0, r, 0, 7)
      g.stroke()
      const fit = (r - 5) / 19
      g.scale(fit, fit)
      charm(g, prints, kind, leverage / 2)
      this.pictures.set(key, (made = c))
    }
    return made
  }
}
