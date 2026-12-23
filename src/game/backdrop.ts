import { PLACES, type Air, type Place, type Row } from './places'
import type { Prints } from './prints'
import { hash, mix, ramp, sheet, type G } from './skybits'
import type { Course, PhaseId } from './types'
import { OPENINGS } from './words'

/**
 * Everything behind the road. Each stretch of the market is a place of its own
 * (see places.ts), printed in its own inks. Where one ends and the next begins
 * the sheet changes: a squeegee of the new ink crosses the screen with the
 * road, dots before it and dots behind. No fades and no flashes.
 *
 * What is far away is drawn once, onto pieces that are kept, and laid out
 * again on every frame. The next place is made ready a little at a time while
 * the runner is still in this one.
 */

export interface Inks {
  /** The sky, and the lighter band low down in it. */
  paper: string
  band: string
  /** The three depths of the place. The nearest is where the road runs, and nearly black. */
  far: string
  mid: string
  near: string
  /** The moon, the streaks of speed and the stars. */
  moon: string
  word: string
  line: string
  /** Lit windows, lamps and signs. Never as bright as anything that matters. */
  lit: string
}

const inks = (paper: string, band: string, far: string, mid: string, near: string, moon: string, word: string, line: string, lit: string): Inks => ({ paper, band, far, mid, near, moon, word, line, lit })

export const THEMES: Record<PhaseId, Inks> = {
  open: inks('#2b282d', '#4a3b33', '#232025', '#1b191d', '#0f0e10', '#866e4f', '#5f5243', '#a3927a', '#8a7040'),
  night: inks('#1b1d3e', '#2a2c5a', '#161833', '#111329', '#0a0b17', '#5f629c', '#3f4280', '#8184bb', '#86754a'),
  weekend: inks('#3b2913', '#56391a', '#2c1e0f', '#21160b', '#120c07', '#8f652a', '#6e4c20', '#b48d50', '#a07838'),
  crab: inks('#3d2820', '#573628', '#301f19', '#261712', '#140c09', '#7d5540', '#71432f', '#b5896e', '#7a4a35'),
  bull: inks('#12331f', '#1b4a2f', '#0f2819', '#0b1f14', '#06110b', '#35744e', '#2b5f40', '#6cab87', '#7c7a3c'),
  crash: inks('#48121a', '#651a24', '#360d14', '#270a0f', '#140508', '#943440', '#83293a', '#d0727c', '#a65a3c'),
  bear: inks('#2a2c3a', '#3c4054', '#20222d', '#181a23', '#0c0d12', '#666b82', '#53586e', '#9499ad', '#867347'),
  chop: inks('#2a2a35', '#3a3a49', '#1f1f28', '#191920', '#0e0e12', '#555566', '#4a4a5b', '#8f8f9e', '#7d6a45'),
  rug: inks('#381a3f', '#4e2657', '#291330', '#1f0e25', '#110714', '#7b4387', '#693873', '#ad7eb7', '#8a6a3c'),
  thin: inks('#1e1a48', '#2d2767', '#181439', '#120f2c', '#0a0819', '#574ba6', '#443a8c', '#8c82cc', '#86754a'),
  margin: inks('#42121a', '#6b1d28', '#300d13', '#230a0e', '#120507', '#8a2f3b', '#7c2834', '#cc6c77', '#a8404a'),
  bots: inks('#283216', '#3b4920', '#1e2610', '#171d0c', '#0b0f06', '#61763b', '#526432', '#93a86b', '#93803c'),
  euphoria: inks('#0d4527', '#17683a', '#0c351e', '#092617', '#05130b', '#48ac6d', '#3c945c', '#97e0b3', '#c4a84a'),
}

/** The wipe: how far the dots run ahead of the new sheet, how far apart they are, and how tall one strip of them is. */
const WIPE = 150
const WIPE_PITCH = 18
const WIPE_H = WIPE_PITCH * 12
/** Units of far-off things to a second between one happening and the next. */
const EVERY_S = 9.5
/** Pieces are never made sharper than this many pixels to a unit. */
const SHARP = 2.2
/** How long a frame may spend on getting the next place ready, in milliseconds. */
const SPARE_MS = 1.6

export interface View {
  w: number
  h: number
  /** Screen pixels to a unit, and to a device pixel. */
  s: number
  dpr: number
  camX: number
  camY: number
  farY: number
  t: number
  still: boolean
  words: boolean
  /** 0 to 1: how hard the air is rushing past. */
  rush: number
  speed: number
}

interface Art {
  art: HTMLCanvasElement
  /** Where the anchor of the picture is, and its size, in units. */
  ax: number
  ay: number
  w: number
  h: number
  /** The solid ground below it, without holes: it is copied faster. */
  floor?: HTMLCanvasElement
}

/** One place, made ready for one size of screen. */
interface Set {
  place: Place
  ink: Inks
  plate: HTMLCanvasElement | null
  rows: Art[][]
  loose: Art[]
  stick: Art | null
  name: Art | null
  /** The name it goes by, and the piece that stands in front of it. */
  called: string
  low: Art | null
  /** What is still to be drawn. One that isn't done says so, and is asked again. */
  jobs: (() => unknown)[]
  used: number
}

const MORE = Symbol('more')
/** A long drawing, a step for every time it is asked. */
const steps = (all: Generator<void, void>) => () => (all.next().done ? undefined : MORE)

export class Backdrop {
  private readonly stick = new Image()
  private readonly sets = new Map<string, Set>()
  private readonly wipes = new Map<string, HTMLCanvasElement>()
  /** What the kept pictures were made for. */
  private made = ''
  /** Screen pixels to a far-off unit. The road closes in and draws back, what is far away does not. */
  private k = 1
  private level = 0
  /** Pixels on the screen to a pixel of a kept piece. */
  private exact = 1
  /** Pixels of a kept piece to a unit. */
  private sharp = 1
  /** Which frame this is. */
  private n = 0
  private font = ''

  constructor() {
    this.stick.src = '/brand/intro-stick.webp'
  }

  /** The next place is made ready a little at a time. */
  update() {
    const until = performance.now() + SPARE_MS
    for (const set of this.sets.values())
      while (this.work(set)) if (performance.now() > until) return
  }

  private work(set: Set): boolean {
    if (!set.jobs.length) return false
    const job = set.jobs[0]
    if (job() !== MORE) set.jobs.splice(set.jobs.indexOf(job), 1)
    return true
  }

  draw(g: CanvasRenderingContext2D, course: Course, prints: Prints, v: View) {
    this.fit(v, prints.font)
    this.n++
    const { phases } = course
    let i = phases.length - 1
    while (i > 0 && (phases[i].x - v.camX) * v.s > v.w) i--
    // A few seconds before it is needed, and only one at a time.
    const next = phases[i + 1]
    if (next) this.ready(next.id, next.name, next.line, v)
    // While nobody plays yet, the places a run can begin in.
    else if (!v.words && this.sets.size > 0) for (const o of OPENINGS) if (this.sets.size < 3) this.ready(o.id, o.name, o.line, v)
    // The sheet on the right first, then whatever is left of its edge.
    const seams: number[] = []
    let right = v.w
    for (; i >= 0 && right > 0; i--) {
      const left = i === 0 ? 0 : Math.max(0, (phases[i].x - v.camX) * v.s)
      const part = left > 0 || right < v.w
      if (part) {
        g.save()
        g.beginPath()
        g.rect(left, 0, right - left, v.h)
        g.clip()
      }
      const { id, name, line, x } = phases[i]
      const set = this.ready(id, name, line, v)
      while (this.work(set));
      this.sheet(g, set, i, x, left, right, v)
      if (part) g.restore()
      if (left > 0) seams.push(i)
      right = left
    }
    g.setTransform(v.dpr, 0, 0, v.dpr, 0, 0)
    for (const at of seams) this.wipe(g, THEMES[phases[at].id], (phases[at].x - v.camX) * v.s, v)
  }

  // --------------------------------------------------------------- getting ready

  private fit(v: View, font: string) {
    const made = `${v.w}|${v.h}|${v.dpr}|${font}`
    if (made === this.made) return
    this.made = made
    this.font = font
    this.sets.clear()
    this.wipes.clear()
    this.k = Math.min(v.h / (v.h < 500 ? 640 : 770), v.w / 600)
    this.level = v.h * (v.w < v.h ? 0.6 : 0.64)
    this.sharp = Math.min(this.k * v.dpr, Math.max(SHARP, this.k))
    this.exact = Math.max(1, (this.k * v.dpr) / this.sharp)
    // Letters drawn before the font is there would stay wrong.
    const face = `800 40px ${font}`
    if (font && typeof document !== 'undefined' && !document.fonts.check(face)) void document.fonts.load(face).then(() => (this.made = ''), () => {})
  }

  /** The place with everything in it, or with a list of what is still to be drawn. */
  private ready(id: PhaseId, name: string, line: string, v: View): Set {
    const old = this.sets.get(id)
    if (old) {
      old.used = this.n
      if (v.words && old.called !== name) this.call(old, name, line, v)
      return old
    }
    const place = PLACES[id]
    const ink = THEMES[id]
    const den = this.sharp
    const tall = this.tall()
    const set: Set = { place, ink, plate: null, rows: [], loose: [], stick: null, name: null, called: '', low: null, jobs: [], used: this.n }
    set.jobs.push(steps(this.plate(set, v)))
    for (const row of [place.far, place.mid, place.near]) {
      const pieces: Art[] = []
      set.rows.push(pieces)
      for (let n = 0; n < row.n; n++) set.jobs.push(() => pieces.push(this.piece(row, n, 1, set)))
    }
    const { loose } = place
    if (loose)
      set.jobs.push(() => {
        for (let n = 0; n < loose.n; n++) {
          const [art, g] = sheet(loose.w * den, loose.h * den)
          g.scale(den, den)
          g.translate(loose.w / 2, 0)
          loose.paint(g, n, ink)
          set.loose.push({ art, ax: loose.w / 2, ay: 0, w: art.width / den, h: art.height / den })
        }
      })
    set.jobs.push(() => (set.stick = this.giant(place, ink, den, tall)))
    if (v.words) this.call(set, name, line, v)
    // Three places are kept at most: the one that was left longest ago makes room, unless it can still be seen.
    if (this.sets.size > 2) {
      const [last, { used }] = [...this.sets].reduce((a, b) => (b[1].used < a[1].used ? b : a))
      if (used < this.n - 1) this.sets.delete(last)
    }
    this.sets.set(id, set)
    return set
  }

  /** Puts the name up. Not behind the start screen, which has words of its own. */
  private call(set: Set, name: string, line: string, v: View) {
    const { mid } = set.place
    set.called = name
    // One more piece than there are: the low one, to stand in front of the name.
    const low = mid.low
    if (low && set.low === null) set.jobs.push(() => (set.low = this.piece(mid, low[0], low[1], set)))
    set.jobs.push(steps(this.hoarding(set, name, line, v)))
  }

  /** One piece of a row, cut to what will be seen of it. */
  private piece(row: Row, n: number, lower: number, { place, ink }: Set): Art {
    const { sharp: den } = this
    const tall = this.tall()
    const h = Math.ceil(Math.ceil(row.h * (row === place.near ? 1 : tall)) * den)
    // One pixel too wide, so that no light comes through between two of them.
    const wide = row.slim ? row.slim * den : Math.round(row.w * den) + 1
    const cut = row.solid === undefined ? Math.ceil(h + row.foot * den) : Math.ceil(h - row.solid * den) + 2
    const print = (g: G, down: number) => {
      g.translate(row.slim ? ((row.slim - row.w) / 2) * den : 0, h - down)
      g.scale(den, den)
      row.paint(g, n, ink, tall * lower, this.font)
    }
    const [art, g] = sheet(wide, cut)
    print(g, 0)
    const made: Art = { art, ax: row.slim ? (row.slim - row.w) / 2 : 0, ay: h / den, w: art.width / den, h: art.height / den }
    if (row === place.near) {
      const [floor] = sheet(wide, h + row.foot * den - cut)
      print(floor.getContext('2d', { alpha: false })!, cut)
      made.floor = floor
    }
    return made
  }

  /** How much taller things stand on a screen that has the room. */
  private tall() {
    return Math.max(0.8, Math.min(1.5, (this.level / this.k / 490) * 0.98))
  }

  /** The sky, the moon and all that never moves: one solid picture. */
  private *plate(set: Set, v: View) {
    const { place, ink } = set
    const [c] = sheet(v.w * v.dpr, (this.level + 200 * this.k) * v.dpr)
    const g = c.getContext('2d', { alpha: false })!
    g.fillStyle = ink.paper
    g.fillRect(0, 0, c.width, c.height)
    const k = this.k * v.dpr
    g.setTransform(k, 0, 0, k, 0, this.level * v.dpr)
    set.plate = c
    yield* place.sky(g, v.w / this.k, this.level / this.k, ink, this.tall())
  }

  /** Our stick of dynamite, in the inks of the place, so it never passes for something to stand on. */
  private giant(place: Place, ink: Inks, den: number, tall: number): Art | null {
    const img = this.stick
    // Still on its way: asked for again when it is here.
    if (!img.naturalWidth) return null
    const { stick } = place
    const h = stick.tall * tall
    const w = (h / img.naturalHeight) * img.naturalWidth
    const [sin, cos] = [Math.abs(Math.sin(stick.turn)), Math.abs(Math.cos(stick.turn))]
    const [bw, bh] = [w * cos + h * sin + 40, h * cos + w * sin + 40]
    const [art, g] = sheet(bw * den, bh * den)
    g.scale(den, den)
    g.translate(bw / 2, bh / 2)
    g.rotate(stick.turn)
    g.drawImage(img, -w / 2, -h / 2, w, h)
    g.globalCompositeOperation = 'source-atop'
    g.globalAlpha = 0.8
    g.fillStyle = mix(ink.far, ink.mid, 0.5)
    g.fillRect(-w / 2, -h / 2, w, h)
    g.globalAlpha = 1
    g.translate(0, h / 2)
    stick.dress?.(g, h, ink)
    return { art, ax: bw / 2, ay: bh / 2 + (h / 2) * Math.cos(stick.turn), w: art.width / den, h: art.height / den }
  }

  /** The name of the place, as large as a hoarding, standing in it. */
  private *hoarding(set: Set, name: string, line: string, v: View) {
    const { place, ink } = set
    const { sharp: den } = this
    const { sign } = place
    const wide = v.w / this.k
    const high = v.h > v.w
    const rows = high && name.length > 5 ? name.split(' ') : [name]
    const [, m] = sheet(1, 1)
    m.font = `800 100px ${this.font}`
    const longest = Math.max(...rows.map(r => m.measureText(r).width))
    // As large as there is room for, between the roofs and the foot of the score.
    const room = (this.level - (v.h < 500 ? 78 : 172)) / this.k + this.foot(sign, v)
    const size = Math.min(150, room / (rows.length * 0.84 + 0.24), (wide * (high ? 0.9 : 0.86) * 100) / longest)
    const small = Math.max(19, size * 0.17)
    const lead = size * 0.84
    const post = sign.by === 'posts' ? -this.foot(sign, v) + 20 : 60
    m.font = `600 ${small}px ${this.font}`
    const w = Math.max((longest * size) / 100, m.measureText(line).width) + size * 0.3
    const up = lead * rows.length + small * 2.6 + (sign.by === 'ropes' ? 500 : 30)
    const [art, g] = sheet(w * den, (up + post) * den)
    g.scale(den, den)
    g.translate(size * 0.08, up)
    const dark = mix(ink.far, ink.near, 0.35)
    if (sign.by !== 'none') {
      g.fillStyle = dark
      const end = (longest * size) / 100
      const from = sign.by === 'posts' ? -lead * rows.length * 0.9 : -up
      const to = sign.by === 'posts' ? post : -lead * (rows.length - 0.5)
      for (let i = 0; i < 4; i++) g.fillRect(size * 0.2 + ((end - size * 0.5) * i) / 3, from, 7, to - from)
      if (sign.by === 'posts') for (let i = 0; i < rows.length; i++) g.fillRect(0, -i * lead + 4, end, 9)
    }
    for (const [r, row] of rows.entries()) {
      yield
      g.font = `800 ${size}px ${this.font}`
      g.textBaseline = 'alphabetic'
      const y = -(rows.length - 1 - r) * lead
      const letters = [...row].map((ch, i) => {
        // Set as a word, so the letters sit as close as the font wants them.
        const at = g.measureText(row.slice(0, i + 1)).width - g.measureText(ch).width
        const [dy, turn] = sign.each?.(i + r * 5) ?? [0, 0]
        return { ch, x: at, y: y + dy, turn, w: g.measureText(ch).width }
      })
      const put = (fill: string, dx: number, dy: number) => {
        g.fillStyle = fill
        for (const l of letters) {
          g.save()
          g.translate(l.x + l.w / 2 + dx, l.y - size * 0.35 + dy)
          g.rotate(l.turn)
          g.fillText(l.ch, -l.w / 2, size * 0.35)
          g.restore()
        }
      }
      put(dark, size * 0.05, size * 0.045)
      yield
      if (sign.top) put(sign.top, 0, -size * 0.045)
      put(ink.word, 0, 0)
    }
    yield
    // The foot of the letters goes into the dark of the place, in dots.
    g.globalCompositeOperation = 'source-atop'
    ramp(g, ink.far, 0, -lead * 0.26, w, lead * 0.32, 8, true, 0.3)
    g.globalCompositeOperation = 'source-over'
    g.font = `600 ${small}px ${this.font}`
    g.fillStyle = ink.line
    g.fillText(line, size * 0.05, -lead * rows.length - small * 0.35 + size * 0.06)
    set.name = { art, ax: size * 0.08, ay: up, w: art.width / den, h: art.height / den }
  }

  /** Where the name stands. Higher up on a tall screen, like everything else. */
  private foot(sign: Place['sign'], v: View) {
    return sign.y * (v.h > v.w ? 1.36 : v.h < 500 ? 0.94 : 1)
  }

  // ------------------------------------------------------------------- drawing

  private sheet(g: G, set: Set, nth: number, from: number, left: number, right: number, v: View) {
    const { place, ink, rows } = set
    const { k, level } = this
    const up = Math.max(-420, Math.min(420, v.camY - v.farY))
    // Each stretch starts at the same place in its picture, so the first look at it is a good one.
    const gone = v.camX - from + (place.fixed ? 0 : (nth % 5) * 3700)
    const near = place.near
    const d = v.dpr
    // From where the ground is solid, nothing behind it has to be drawn.
    const ground = (row: Row) => (row.solid === undefined ? v.h : Math.min(v.h, Math.max(0, level + (row.base - row.solid + up * row.lift) * k)))
    const [low, solid] = [ground(place.mid), ground(near)]
    const behind = Math.min(low, solid)
    const plate = set.plate!
    g.setTransform(1, 0, 0, 1, 0, 0)
    const deep = Math.min(plate.height, Math.ceil(behind * d) + 3)
    const [x0, x1] = [Math.floor(left * d), Math.min(plate.width, Math.ceil(right * d))]
    if (x1 <= x0) return
    g.drawImage(plate, x0, 0, x1 - x0, deep, x0, 0, x1 - x0, deep)

    const a: Air = {
      g, ink, font: this.font, t: v.still ? 0 : v.t, still: v.still, w: v.w / k, sky: level / k, tall: this.tall(), gone,
      loose: (n, x, y, lean = 0, turn = 0) => {
        const p = set.loose[n]
        g.save()
        g.transform(1, 0, lean, 1, x, y)
        if (turn) g.rotate(turn)
        g.drawImage(p.art, -p.ax, 0, p.w, p.h)
        g.restore()
      },
    }
    const air = (lift: number) => g.setTransform(k * d, 0, 0, k * d, 0, (level + up * lift * k) * d)

    // The rules of the chart paper.
    g.setTransform(d, 0, 0, d, 0, 0)
    g.fillStyle = '#ebe0ca0e'
    for (let y = Math.floor((v.camY - 60) / 150) * 150; y < v.camY + level / v.s; y += 150) g.fillRect(left, level - (y - v.camY) * v.s, right - left, 1)

    air(0.04)
    place.behind?.(a)
    const slot = v.t / EVERY_S + hash(nth + 0.3)
    const [u, turn] = [(slot % 1) * EVERY_S, Math.floor(slot) + nth]
    const happens = (list: readonly ((a: Air, u: number, n: number) => void)[] | undefined, which: number) => {
      const all = (place.far_?.length ?? 0) + (place.mid_?.length ?? 0)
      const at = all ? turn % all : 0
      if (!v.still && list && at >= which && at < which + list.length) list[at - which](a, u, turn)
    }
    happens(place.far_, 0)
    const named = v.words && set.name
    if (named && place.sign.far) this.lettered(g, named, place, v.camX - from, up, v)
    this.row(a, place.far, rows[0], gone, up, behind, v)
    if (set.stick) this.stand(a, set, v.camX - from, up, v)
    else if (this.stick.naturalWidth) set.jobs.push(() => (set.stick = this.giant(place, ink, this.sharp, a.tall)))
    air(0.1)
    place.among?.(a)
    if (named && !place.sign.far && !place.sign.front) this.lettered(g, named, place, v.camX - from, up, v)
    air(0.1)
    happens(place.mid_, place.far_?.length ?? 0)
    this.row(a, place.mid, set.low ? [...rows[1], set.low] : rows[1], gone, up, solid, v, named ? [(v.w / k) * 0.42, (v.w / k) * 0.42 + named.w] : null, gone - v.camX + from)
    if (named && place.sign.front) this.lettered(g, named, place, v.camX - from, up, v)
    if (low < solid) {
      g.setTransform(d, 0, 0, d, 0, 0)
      g.fillStyle = ink.near
      g.fillRect(left, low + 1, right - left, solid - low + 2)
    }
    this.row(a, near, rows[2], gone, up, v.h, v)
    air(0.2)
    place.below?.(a)
    g.setTransform(d, 0, 0, d, 0, 0)
    if (v.rush > 0.04 && !v.still) this.streaks(g, ink.moon, v)
  }

  /** One depth of the place: pieces side by side, in an order that never repeats. */
  private row(a: Air, row: Row, pieces: Art[], gone: number, up: number, bottom: number, v: View, clear: readonly [number, number] | null = null, ahead = 0) {
    const { g, tall } = a
    const { k, level, exact } = this
    const d = v.dpr
    const u = k * d
    const wide = Math.round(row.w * u)
    const slid = gone * row.speed * u
    const y0 = (level + (row.base + up * row.lift) * k) * d
    for (let i = Math.floor(slid / wide); i * wide - slid < v.w * d; i++) {
      // No piece next to itself.
      const n = row.n < 2 ? 0 : (Math.floor(hash(i * 1.37) * (row.n - 1)) + (((i % row.n) + row.n) % row.n)) % row.n
      // Where the name stood when it came in, the street keeps low.
      const first = i * row.w - ahead * row.speed
      const cleared = !!clear && first + row.w > clear[0] && first < clear[1]
      const low = cleared && !!row.low
      const p = pieces[low ? row.n : n]
      const kind = low ? row.low![0] : n
      a.tall = low ? tall * row.low![1] : tall
      let x = i * wide - slid
      // On a fine screen whole pixels are smooth enough, and quicker.
      if (d > 1.4) x = Math.round(x)
      const at = x / u
      const y = Math.round(y0 + (row.trend ? (at + row.w / 2 - a.w / 2) * row.trend * u : 0) + (cleared && row.sunk ? row.sunk * u : 0))
      const pose = row.pose?.(a, i, at)
      const [px, py] = pose ? [x + Math.round(pose[0] * u), y + Math.round(pose[1] * u)] : [x, y]
      if (row.under) {
        g.setTransform(u, 0, 0, u, px, py)
        row.under(a, i, kind, at)
      }
      if (pose?.[2]) {
        g.setTransform(u, 0, 0, u, px + (row.w / 2) * u, py)
        g.rotate(pose[2])
        g.drawImage(p.art, -p.w / 2, -p.ay, p.w, p.h)
        continue
      }
      g.setTransform(1, 0, 0, 1, 0, 0)
      const top = py - Math.round(p.ay * u)
      // Only down to where something in front hides it.
      const h = Math.min(p.art.height, Math.ceil((bottom * d - top) / exact) + 1)
      if (h > 0) g.drawImage(p.art, 0, 0, p.art.width, h, px - Math.round(p.ax * u), top, p.art.width * exact, h * exact)
      // The ground, and on a tall screen the same again underneath.
      if (p.floor) for (let y = top + p.art.height * exact; y < v.h * d; y += p.floor.height * exact) g.drawImage(p.floor, px, y, p.floor.width * exact, p.floor.height * exact)
      if (row.live) {
        g.setTransform(u, 0, 0, u, px, py)
        row.live(a, i, kind, at)
      }
    }
    a.tall = tall
  }

  /** The stick. It comes by once in every stretch, well after the name. */
  private stand(a: Air, set: Set, gone: number, up: number, v: View) {
    const { g } = a
    const { k, level } = this
    const { stick } = set.place
    const art = set.stick!
    const x = a.w + stick.at - gone * 0.13
    if (x < -art.w || x > a.w + art.w) return
    const d = v.dpr
    const pose = stick.pose?.(a, 0, x)
    const y = level + (stick.y * (stick.y < 0 ? a.tall : 1) + up * 0.06) * k
    if (!pose?.[2]) return this.put(g, art, (x + (pose?.[0] ?? 0)) * k * d, (y + (pose?.[1] ?? 0) * k) * d, (level + (stick.cut ?? 1e4) * k) * d)
    g.setTransform(k * d, 0, 0, k * d, (x + pose[0]) * k * d, (y + pose[1] * k) * d)
    g.rotate(pose[2])
    g.drawImage(art.art, -art.ax, -art.ay, art.w, art.h)
  }

  private lettered(g: G, name: Art, place: Place, gone: number, up: number, v: View) {
    const { k, level } = this
    const x = (v.w / k) * 0.42 - gone * 0.2
    if (x < -name.w || x > v.w / k) return
    const d = v.dpr
    this.put(g, name, x * k * d, (level + (this.foot(place.sign, v) + up * 0.09) * k) * d)
  }

  /** A kept picture with its anchor at a pixel of the screen, copied as it is. */
  private put(g: G, p: Art, x: number, y: number, foot = 1e5) {
    const u = (p.art.width / p.w) * this.exact
    g.setTransform(1, 0, 0, 1, 0, 0)
    const top = Math.round(y - p.ay * u)
    const h = Math.min(p.art.height, Math.floor((foot - top) / this.exact))
    if (h > 0) g.drawImage(p.art, 0, 0, p.art.width, h, Math.round(x - p.ax * u), top, p.art.width * this.exact, h * this.exact)
  }

  /** Air going by, in flat strokes. */
  private streaks(g: CanvasRenderingContext2D, ink: string, v: View) {
    const n = Math.round(14 * v.rush)
    g.fillStyle = ink
    g.beginPath()
    for (let i = 0; i < n; i++) {
      const long = (70 + hash(i * 2.7) * 170) * v.s * (0.5 + v.rush * 0.5)
      const span = v.w + long * 2
      const x = v.w + long - ((v.camX * v.s * (1.15 + hash(i) * 0.7) + hash(i + 0.3) * span * 3) % span)
      g.rect(x - long, v.h * (0.08 + hash(i * 1.9) * 0.78), long, 1.4 + hash(i * 4.1) * 1.6)
    }
    g.fill()
  }

  /** A new sheet comes in: its own inks run ahead of it in dots, in a slow wave, up to a cut edge. */
  private wipe(g: G, ink: Inks, x: number, v: View) {
    const { level, k } = this
    // In the colours the sheet has at that height, so the road keeps its dark.
    const horizon = level - 100 * k
    const from = v.still ? 0 : (Math.floor(v.t * 12) / 12) * 60
    for (const [colour, top, foot] of [[ink.paper, 0, horizon * 0.55], [ink.band, horizon * 0.55, horizon], [ink.near, horizon, v.h]] as const) {
      const art = this.dots(colour, v.dpr)
      for (let y = top; y < foot; ) {
        const at = (((y + from) % WIPE_H) + WIPE_H) % WIPE_H
        const h = Math.min(foot - y, WIPE_H - at)
        const k = art.height / WIPE_H
        g.drawImage(art, 0, at * k, art.width, h * k, x - WIPE, y, WIPE, h)
        y += h
      }
    }
    g.fillStyle = ink.word
    g.fillRect(x - 5, 0, 5, horizon)
    g.fillStyle = ink.mid
    g.fillRect(x - 5, horizon, 5, v.h - horizon)
    // The mark that says the plates are lined up.
    const y = Math.round(level * 0.36)
    g.fillStyle = ink.line
    g.fillRect(x - 22, y, 15, 2)
    g.fillRect(x - 15.5, y - 6.5, 2, 15)
  }

  private dots(ink: string, dpr: number): HTMLCanvasElement {
    let art = this.wipes.get(ink)
    if (art) return art
    const [c, p] = sheet(WIPE * dpr, WIPE_H * dpr)
    p.scale(dpr, dpr)
    p.fillStyle = ink
    p.beginPath()
    for (let row = -1; row <= 25; row++)
      for (let col = Math.abs(row % 2); col * WIPE_PITCH * 0.5 <= WIPE + WIPE_PITCH; col += 2) {
        const [px, py] = [col * WIPE_PITCH * 0.5, row * WIPE_PITCH * 0.5]
        const wave = (py / WIPE_H) * Math.PI * 2
        const u = (px + Math.sin(wave) * 24 + Math.sin(wave * 2 + 1) * 11 - 14) / (WIPE - 20)
        // They only close up at the very edge.
        const r = WIPE_PITCH * 0.56 * Math.sqrt(Math.max(0, Math.min(1, u)))
        if (r < 1) continue
        p.moveTo(px + r, py)
        p.arc(px, py, r, 0, 7)
      }
    p.fill()
    this.wipes.set(ink, (art = c))
    return art
  }
}
