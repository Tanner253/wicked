import { John, type Perch, type Place, type Spot } from '@/game/corner'
import { HELD, stampGun } from '@/game/guns'
import { INK, Prints, burst } from '@/game/prints'

/**
 * John's corner of the page, as the browser sees it: where the bubble is, what
 * lies under it, where the visitor's pointer is and how the page moves. What he
 * makes of all that is in game/corner.ts. Here he is told, and drawn.
 */

/** How much of the bubble looks out from behind the edge at least, when it has gone aside. On a phone no more than the page's own margin. */
const PEEK_PX = 26
const PEEK_SMALL_PX = 14
/** With this much of it in sight he stands in it as ever. With less he leans out. */
const ROOMY = 0.7
/** For somebody who asked for less motion: this long until hair, cloth and limbs have come to rest. */
const SETTLED = 90
/** His canvas, in his own units, and where his feet are on it. He takes it along wherever he goes. */
const SHEET = { w: 210, h: 176, x: 105, y: 116 }
/** Standing about needs no more drawings than this. */
const CALM_S = 1 / 24
/** Nor does anything he does need more than these, however fast the screen is. */
const LEAST_S = 1 / 70
/** Things on a page that somebody may want to press, or is looking at. */
const WANTED = 'a[href], button, input, textarea, select, summary, label, [role="button"], [role="slider"], [role="tab"]'
const SCENERY = 'svg, canvas, video'
/** From this wide on a drawing is a chart, and not an icon. */
const CHART_PX = 220
/** An amount, a time, a label: so few characters that half of them say nothing, or something else. */
const SHORT = /^.{1,18}$/
/** Where in the bubble it feels for what lies under it: all round its edge, near enough together for a line of small print, and inside. */
const FEELERS = [[0.5, 0.5], ...[[12, 0.46], [4, 0.25]].flatMap(([n, r]) => Array.from({ length: n }, (_, i) => [0.5 + r * Math.cos((i / n) * 2 * Math.PI), 0.5 + r * Math.sin((i / n) * 2 * Math.PI)]))]
/** What may have an edge that a man can sit on. */
const SOLID = 'main a, main button, main figure, main li, main section, main div, main dl, main table, footer, footer a, footer div'
const BAND = '.rs-band'
const SHOW = '.rs-show'

export interface Parts {
  /** Over the whole screen, and no finger ever touches it: he is drawn in here. */
  air: HTMLElement
  canvas: HTMLCanvasElement
  /** What the bubble moves in, and the bubble. */
  nook: HTMLElement
  bubble: HTMLElement
}

export interface Ears {
  /** Something fills the whole screen for a while. */
  covered: (on: boolean) => void
}

export class Life {
  private readonly touch = matchMedia('(pointer: coarse)').matches
  private readonly place: Place
  private john: John
  private still: boolean
  private readonly g: CanvasRenderingContext2D
  private prints: Prints | null = null
  private dpr = 1
  /** Pixels to one of his units. */
  private k = 1
  private bubble = { d: 72, right: 16, bottom: 16 }
  private air = { w: 0, h: 0 }
  /** How far the bubble has slipped to the side and up, and how far it is going to. */
  private slide = 0
  private lift = 0
  private under = false
  private was = false
  /** The mouse has come to him, and hasn't left again. */
  private met = false
  /** Next to what it is in the way of, this much is free. */
  private room = 0
  /** How high what lies along the bottom of the page is. Not known yet, so that the first look always says it. */
  private band = -1
  private bandAt: HTMLElement | null = null
  private seatAt: HTMLElement | null = null
  private open = false
  private covered = false
  private hidden = false
  private raf = 0
  private last = 0
  private owed = 0
  private scrollY = 0
  private news: boolean | null = null
  private looked = 0
  private typing = false
  private readonly off: (() => void)[] = []
  private readonly bands: ResizeObserver

  constructor(
    private readonly parts: Parts,
    private readonly ears: Ears,
  ) {
    const less = matchMedia('(prefers-reduced-motion: reduce)')
    this.still = less.matches
    const changed = () => this.calm(less.matches)
    less.addEventListener('change', changed)
    this.off.push(() => less.removeEventListener('change', changed))
    this.g = parts.canvas.getContext('2d')!
    this.place = { home: { x: 0, y: 0 }, rim: { x: 0, y: 0 }, round: 39, ground: 4, wide: 400, aside: false, seat: null, eye: null }
    this.measure()
    this.john = this.born()
    this.bands = new ResizeObserver(() => this.watchBand())
    this.listen()
    this.watchBand()
    this.look()
    this.wake()
    if (process.env.NODE_ENV !== 'production') Object.assign(window, { john: this })
  }

  destroy() {
    cancelAnimationFrame(this.raf)
    this.bands.disconnect()
    for (const off of this.off) off()
  }

  // ------------------------------------------------------------ told by the page

  private listen() {
    const on = <E extends Event>(to: EventTarget, name: string, tell: (e: E) => void, capture = false) => {
      const options = { passive: true, capture }
      to.addEventListener(name, tell as EventListener, options)
      this.off.push(() => to.removeEventListener(name, tell as EventListener, options))
    }
    on<PointerEvent>(window, 'pointermove', e => {
      if (e.pointerType !== 'touch') this.sees(e)
    })
    on<PointerEvent>(window, 'pointerdown', e => this.sees(e), true)
    on(document.documentElement, 'pointerleave', () => {
      this.place.eye = null
      this.met = false
      this.wake()
    })
    on(window, 'keydown', () => this.stir(), true)
    this.scrollY = window.scrollY
    let settled = 0
    on(window, 'scroll', () => {
      this.stir()
      clearTimeout(settled)
      settled = window.setTimeout(() => this.look(), 160)
      if (performance.now() - this.looked > 260) this.look()
    })
    on(window, 'resize', () => {
      this.measure()
      this.look()
      this.wake()
    })
    on(document, 'visibilitychange', () => this.wake())
    // A phone's keyboard pushes everything at the bottom up, over what is being typed.
    const typing = () => {
      this.typing = this.touch && document.activeElement instanceof HTMLElement && document.activeElement.matches('input:not([type="checkbox"], [type="radio"], [type="range"]), textarea, select')
      this.look()
    }
    on(document, 'focusin', typing)
    on(document, 'focusout', () => setTimeout(typing))
    // The end of a round is put straight into the page's body.
    const round = new MutationObserver(() => this.watchBand())
    round.observe(document.body, { childList: true })
    this.off.push(() => round.disconnect())
    // Whatever is under the bubble may change without anybody scrolling.
    const now = setInterval(() => {
      if (!document.hidden) this.look()
    }, 1500)
    this.off.push(() => clearInterval(now))
  }

  private sees(e: PointerEvent) {
    const { eye } = this.place
    const at = { x: (e.clientX - this.air.w) / this.k, y: (this.air.h - e.clientY) / this.k }
    const met = this.meets(e.clientX, this.air.h - e.clientY)
    if (met !== this.met) {
      this.met = met
      this.wake()
    }
    // A hand resting on a mouse isn't news.
    if (eye && e.type === 'pointermove' && Math.hypot(at.x - eye.x, at.y - eye.y) < 3) return
    this.place.eye = at
    this.stir()
  }

  /** From where he shows to where he then stands, and on to the very edge: or he would slip away from under the mouse, and come back, for ever. */
  private meets(x: number, up: number) {
    const { d, right, bottom } = this.bubble
    const low = bottom + this.lift
    if (this.touch || up < low - 6 || up > low + d + 6) return false
    return x > this.air.w - (this.was && !this.met ? this.peek : right + d)
  }

  private stir() {
    this.john.stir()
    if (!this.still || this.aside !== this.was) this.wake()
  }

  private watchBand() {
    const band = document.body.querySelector<HTMLElement>(`:scope > ${BAND}`)
    const covered = !!document.body.querySelector(`:scope > ${SHOW}`)
    // Observed once: asked to again, it would answer at once, every time.
    if (band !== this.bandAt) {
      this.bands.disconnect()
      if (band) this.bands.observe(band)
      this.bandAt = band
    }
    const high = band?.offsetHeight ?? 0
    if (high === this.band && covered === this.covered) return
    if (high !== this.band) {
      this.band = high
      document.documentElement.style.setProperty('--john-lift', `${high}px`)
      if (this.still) this.lift = high
    }
    if (covered !== this.covered) {
      this.covered = covered
      this.ears.covered(covered)
      if (!covered && this.news !== null) {
        this.john.news(this.news)
        this.news = null
      }
    }
    this.put()
    this.wake()
  }

  /** Somebody has changed their mind about motion, maybe in the middle of all this. */
  private calm(on: boolean) {
    this.still = on
    this.john = this.born()
    if (this.open) this.john.toWindow()
    this.wake()
  }

  private born() {
    return new John(this.place, { perch: () => this.perch(), shot: at => this.shot(at) }, this.still)
  }

  /** How far the round is from its end: 0 until its last minute, 1 at the very end. */
  round(lit: number) {
    if (lit === this.john.lit) return
    this.john.lit = lit
    this.wake()
  }

  /** A round has ended: with somebody paid, or nobody. */
  ended(paid: boolean) {
    if (this.covered) this.news = paid
    else this.john.news(paid)
    this.wake()
  }

  /** The window is open, and this is where he sits on it. Null once it has closed. */
  seat(on: HTMLElement | null) {
    const was = this.open
    this.seatAt = on
    this.open = !!on
    this.measure()
    if (this.open && !was) this.john.toWindow()
    else if (!this.open && was) this.john.toBubble()
    this.wake()
  }

  /** The game has the whole screen, and he is behind it. */
  behind(on: boolean) {
    if (on === this.hidden) return
    this.hidden = on
    if (!on) this.moved()
  }

  /** RUN was pressed. */
  dive() {
    this.john.dive()
    this.wake()
  }

  /** The run waits, or is over: he comes back out. */
  surface() {
    if (!this.open) return
    this.measure()
    this.john.toWindow()
    this.wake()
  }

  /** The window has changed its size or its place. */
  moved() {
    this.measure()
    this.wake()
  }

  // ---------------------------------------------------------------- where it all is

  private measure() {
    const { air, nook, bubble, canvas } = this.parts
    this.air = { w: air.clientWidth, h: air.clientHeight }
    const style = getComputedStyle(nook)
    this.bubble = { d: bubble.offsetWidth || this.bubble.d, right: parseFloat(style.right) || 0, bottom: parseFloat(style.bottom) || 0 }
    const k = this.bubble.d / 78
    const dpr = Math.min(2, devicePixelRatio || 1)
    if (k !== this.k || dpr !== this.dpr || !this.prints) {
      this.k = k
      this.dpr = dpr
      canvas.width = Math.round(SHEET.w * k * dpr)
      canvas.height = Math.round(SHEET.h * k * dpr)
      canvas.style.width = `${canvas.width / dpr}px`
      canvas.style.height = `${canvas.height / dpr}px`
    }
    this.put()
  }

  /** Everything he goes by, from the bubble and the window as they are now. */
  private put() {
    const { place, k, bubble, slide, lift, seatAt } = this
    const middle = -(bubble.right + bubble.d / 2) / k
    const low = (bubble.bottom + lift) / k
    place.wide = this.air.w / k
    place.ground = lift / k + 1
    this.was = this.aside
    this.parts.nook.toggleAttribute('data-aside', this.was)
    // With no more than a sliver of it left, he leans out from behind the very edge.
    place.aside = this.was && this.peek < bubble.d * ROOMY
    place.home.x = Math.min(3, middle + slide / k)
    place.home.y = low + 11
    place.rim.x = place.home.x - 3
    place.rim.y = low + 77
    if (seatAt) {
      const r = seatAt.getBoundingClientRect()
      const a = this.parts.air.getBoundingClientRect()
      const high = a.bottom - r.top
      place.seat = { x: (r.left + r.width / 2 - a.right) / k, y: high / k, legs: r.width > 40 && a.height - high > 46 * k }
    } else place.seat = null
  }

  private get aside() {
    if (this.open || !(this.under || this.typing)) return false
    // Not while the keyboard is on him, or the mouse: then he is what is wanted.
    const { nook } = this.parts
    return !this.met && !nook.querySelector(':focus-visible')
  }

  /** How much of the bubble is in sight while it is aside: all there is room for. */
  private get peek() {
    const { d, right } = this.bubble
    return Math.max(d < 70 ? PEEK_SMALL_PX : PEEK_PX, this.typing ? 0 : Math.min(d + right, this.room - 3))
  }

  /** Is the bubble in anybody's way? It asks what lies under it, and slips to the side. */
  private look() {
    this.looked = performance.now()
    if (this.open || this.covered || this.hidden) return
    const { d, right, bottom } = this.bubble
    const a = this.parts.air.getBoundingClientRect()
    const box = { left: a.right - right - d, top: a.bottom - bottom - this.lift - d, right: a.right - right, bottom: a.bottom - bottom - this.lift }
    const edge = this.blocks(box)
    const room = edge === null ? 0 : a.right - edge
    if ((edge !== null) !== this.under || room !== this.room) {
      this.under = edge !== null
      this.room = room
      this.put()
      this.wake()
    }
    if (this.aside !== this.was) this.wake()
  }

  /** Where on the right that ends which must not be covered. Null if there is nothing of the kind. */
  private blocks(box: { left: number; top: number; right: number; bottom: number }): number | null {
    let edge: number | null = null
    const seen = new Set<Element>()
    const [w, h] = [box.right - box.left, box.bottom - box.top]
    for (const [u, v] of FEELERS) {
      for (const hit of document.elementsFromPoint(box.left + w * u, box.top + h * v)) {
        if (this.parts.nook.contains(hit)) continue
        const wanted = hit.closest(WANTED)
        // Also in a row that can be pressed: the row has other places for that, the amount in it hasn't.
        if (hit.childElementCount < 3 && hit.clientHeight < 90 && SHORT.test(hit.textContent?.trim() ?? '')) {
          const words = document.createRange()
          words.selectNodeContents(hit)
          const r = words.getBoundingClientRect()
          if (r.right > box.left && r.left < box.right && r.bottom > box.top && r.top < box.bottom) edge = Math.max(edge ?? 0, r.right)
          if (!wanted) continue
        }
        const on = wanted ?? hit.closest(SCENERY)
        if (!on || seen.has(on)) continue
        seen.add(on)
        const r = on.getBoundingClientRect()
        if (!wanted && r.width < CHART_PX) continue
        const over = Math.max(0, Math.min(r.right, box.right) - Math.max(r.left, box.left)) * Math.max(0, Math.min(r.bottom, box.bottom) - Math.max(r.top, box.top))
        const [x, y] = [(r.left + r.right) / 2, (r.top + r.bottom) / 2]
        // A corner of a big thing is no loss: there is plenty left to press. The end of a long row is one: what matters
        // stands there. Of a chart, every corner counts.
        if ((x > box.left && x < box.right && y > box.top && y < box.bottom) || over > (wanted ? 0.22 * Math.min(r.width, 3 * w) * r.height : 0.12 * w * h)) edge = Math.max(edge ?? 0, r.right)
      }
    }
    return edge
  }

  /** An edge somewhere on the page with nothing on it and nothing just below: a corner to hang his legs over, or a line to sit on. */
  private perch(): Perch | null {
    const { k, parts } = this
    const { w, h } = this.air
    const found: { el: HTMLElement; in: number }[] = []
    let n = 0
    for (const el of document.querySelectorAll<HTMLElement>(SOLID)) {
      if (++n > 1500 || found.length > 11) break
      const r = el.getBoundingClientRect()
      if (r.width < 64 || r.height < 20 || r.top < h * 0.24 || r.top > h - 74 * k - this.band) continue
      const style = getComputedStyle(el)
      const line = parseFloat(style.borderTopWidth) > 0
      if (!line && (style.backgroundColor === 'rgba(0, 0, 0, 0)' || style.backgroundColor === 'transparent')) continue
      if (style.visibility === 'hidden') continue
      for (const at of [6 * k, r.width * 0.22, r.width * 0.45, r.width * 0.7, r.width * 0.88]) {
        const x = r.left + at
        if (x < 22 * k || x > w - 150 * k || !this.blank(x - 22 * k, r.top - 58 * k, x + 34 * k, r.top + 19 * k, el)) continue
        found.push({ el, in: at })
        break
      }
    }
    if (!found.length) return null
    const { el, in: at } = found[Math.floor(Math.random() * found.length)]
    // It goes wherever the page goes.
    const spot = { x: 0, y: 0, gone: false }
    const now = () => {
      const r = el.getBoundingClientRect()
      // Gone with its page, or taken out of it: he goes by where it was.
      if (!r.width) spot.gone = true
      else {
        spot.x = (r.left + at - parts.air.clientWidth) / k
        spot.y = (parts.air.clientHeight - r.top) / k
      }
      return spot
    }
    return {
      side: -1,
      get x() {
        return now().x
      },
      get y() {
        return now().y
      },
      get gone() {
        return now().gone
      },
    }
  }

  /** Not a word there, no picture, and nothing to press but the thing itself. */
  private blank(left: number, top: number, right: number, bottom: number, el: Element): boolean {
    const seen = new Set<Element>()
    // Close enough together that no line of small print fits between two of them.
    const rows = Math.ceil((bottom - top) / 9)
    for (const u of [0, 0.5, 1])
      for (let row = 0; row <= rows; row++) {
        const v = row / rows
        const hit = document.elementFromPoint(left + (right - left) * u, top + (bottom - top) * v)
        if (!hit) return false
        if (seen.has(hit)) continue
        seen.add(hit)
        const on = hit.closest(WANTED)
        if ((on && on !== el) || hit.closest('img, svg, canvas, video, header, .cover')) return false
        for (const child of hit.childNodes) {
          if (child.nodeType !== Node.TEXT_NODE || !child.nodeValue?.trim()) continue
          const words = document.createRange()
          words.selectNodeContents(child)
          for (const r of words.getClientRects()) if (r.left < right && r.right > left && r.top < bottom && r.bottom > top) return false
        }
      }
    return true
  }

  // -------------------------------------------------------------------- the clock

  private wake() {
    if (this.hidden) return
    if (this.still) return this.once()
    if (this.raf || document.hidden || this.covered) return
    this.last = performance.now()
    this.scrollY = window.scrollY
    this.raf = requestAnimationFrame(this.frame)
  }

  /** For somebody who asked for less motion: one drawing, whenever something has changed. */
  private once() {
    this.slide = this.aside ? this.gone() : 0
    this.lift = this.band
    this.nudge()
    this.put()
    for (let i = 0; i < SETTLED; i++) this.john.step(1 / 60)
    this.draw()
  }

  private gone = () => this.bubble.right + this.bubble.d - this.peek

  private frame = (ms: number) => {
    this.raf = 0
    if (document.hidden || this.covered || this.hidden) return
    const dt = Math.min(0.05, Math.max(0, (ms - this.last) / 1000))
    const { john } = this
    const by = window.scrollY - this.scrollY
    const [slide, lift] = [this.aside ? this.gone() : 0, this.band]
    const moving = Math.abs(slide - this.slide) > 0.3 || Math.abs(lift - this.lift) > 0.3
    if (this.owed + dt < (!moving && !by && john.calm ? CALM_S : LEAST_S)) {
      this.owed += dt
      this.last = ms
      this.raf = requestAnimationFrame(this.frame)
      return
    }
    const long = Math.min(0.08, dt + this.owed)
    this.owed = 0
    this.last = ms
    if (moving) {
      const ease = 1 - Math.exp(-long * 14)
      this.slide += (slide - this.slide) * ease
      this.lift += (lift - this.lift) * ease
      if (Math.abs(slide - this.slide) <= 0.3) this.slide = slide
      if (Math.abs(lift - this.lift) <= 0.3) this.lift = lift
      this.nudge()
    }
    if (moving || this.was !== this.aside) this.put()
    if (by) john.scrolled(by / this.k, long)
    this.scrollY += by
    john.step(long)
    this.draw()
    if (moving || (!john.asleep && !(john.hidden && this.open))) this.raf = requestAnimationFrame(this.frame)
  }

  private nudge() {
    this.parts.nook.style.transform = this.slide || this.lift ? `translate(${this.slide.toFixed(1)}px, ${(-this.lift).toFixed(1)}px)` : ''
  }

  // ------------------------------------------------------------------- drawing him

  private draw() {
    const { g, john, k, dpr } = this
    const { canvas } = this.parts
    const px = k * dpr
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.clearRect(0, 0, canvas.width, canvas.height)
    if (john.hidden) return
    canvas.style.transform = `translate(${((john.x + SHEET.w - SHEET.x) * k).toFixed(1)}px, ${((SHEET.h - SHEET.y - john.feet) * k).toFixed(1)}px)`
    g.setTransform(px, 0, 0, px, SHEET.x * px, SHEET.y * px)
    g.save()
    if (john.cut !== null) {
      g.beginPath()
      g.rect(-SHEET.x, -SHEET.y, SHEET.w, SHEET.y + john.feet - john.cut)
      g.clip()
    }
    for (const p of john.puffs) {
      const left = 1 - p.age / p.life
      g.fillStyle = INK.cream
      g.beginPath()
      g.arc(p.x - john.x, john.feet - p.y, p.r * left, 0, 7)
      g.fill()
    }
    // Going fast, his colours don't quite keep up.
    if (john.speed > 330 && john.pose !== 'run') {
      const back = -john.face * Math.min(7, john.speed / 110)
      g.translate(back, 0)
      john.figure.draw(g, INK.violet)
      g.translate(-back, 0)
    }
    john.figure.draw(g, undefined)
    if (john.armed) this.gun()
    if (john.lit) this.spark()
    g.restore()
  }

  private gun() {
    const { g, john } = this
    this.prints ??= new Prints(this.k * this.dpr, getComputedStyle(this.parts.air).fontFamily)
    const { k: size, mid, tip } = HELD.pistol
    const [x, y] = john.figure.hand()
    const since = john.shotAgo
    const up = john.figure.sight + (since < 0.5 ? Math.exp(-since * 11) * 0.4 : 0)
    g.save()
    g.translate(x, y)
    g.scale(john.face, 1)
    g.rotate(-up)
    g.save()
    g.scale(size, size)
    g.translate(mid[0], mid[1])
    stampGun(g, this.prints, 'pistol', 1, size * this.k * this.dpr, 1, 0, 1.6, true)
    g.restore()
    if (since < 0.09 && tip) burst(g, tip[0] * size + 5, tip[1] * size, since < 0.045 ? 11 : 7, 8, 3, since < 0.045 ? INK.cream : INK.amber)
    g.restore()
  }

  /** The last minute of a round: there is a fuse on the bag, it is lit, and it gets shorter. */
  private spark() {
    const { g, john } = this
    const [x, y] = john.figure.neck()
    const [long, back] = [5 + 17 * (1 - john.lit), -john.face]
    const [ex, ey] = [x + back * (4 + long * 0.55), y - long]
    g.lineCap = 'round'
    for (const [ink, wide] of [[INK.paper, 5], [INK.cream, 2.2]] as const) {
      g.strokeStyle = ink
      g.lineWidth = wide
      g.beginPath()
      g.moveTo(x, y)
      g.quadraticCurveTo(x + back * 1, y - long * 0.7, ex, ey)
      g.stroke()
    }
    // A new drawing every so often, as in the game.
    const beat = Math.floor(performance.now() / 70)
    const r = 6 + john.lit * 3 + (beat % 3) * 1.4
    burst(g, ex, ey, r + 2, 8, beat % 5, INK.paper)
    burst(g, ex, ey, r, 8, beat % 5, INK.amber)
    burst(g, ex, ey, r * 0.55, 6, beat % 7, INK.cream)
  }

  /** A line from the gun to the pointer, and a hole in the page where it was. It closes again. */
  private shot(at: Spot) {
    const { air } = this.parts
    const { john, k } = this
    const [x, y] = [this.air.w + at.x * k, this.air.h - at.y * k]
    const up = john.figure.sight
    const [hx, hy] = [this.air.w + (john.x + john.face * (18 + 34 * Math.cos(up))) * k, this.air.h - (john.y + 44 + 40 * Math.sin(up)) * k]
    const mark = document.createElement('div')
    mark.className = 'john-shot'
    mark.innerHTML = `<svg width="100%" height="100%"><path class="line" d="M${hx.toFixed(0)} ${hy.toFixed(0)}L${x.toFixed(0)} ${y.toFixed(0)}"/><g transform="translate(${x.toFixed(0)} ${y.toFixed(0)})"><path class="hole" d="${HOLE}"/><circle class="dark" r="4.5"/></g></svg>`
    air.append(mark)
    const over = setTimeout(() => mark.remove(), 1500)
    this.off.push(() => {
      clearTimeout(over)
      mark.remove()
    })
  }
}

/** Paper torn round a bullet hole. */
const HOLE = `M${Array.from({ length: 18 }, (_, i) => {
  const a = (i / 18) * Math.PI * 2
  const r = i % 2 ? 6.5 : [15, 10, 13][(i / 2) % 3]
  return `${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r).toFixed(1)}`
}).join('L')}Z`
