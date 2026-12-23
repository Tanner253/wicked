import { barrier, beam, drawShot, lit, weaponBadge } from './arsenal'
import { Backdrop } from './backdrop'
import { charm, isCharm } from './badges'
import { Euphoria } from './euphoria'
import { Figure, type PoseName } from './figure'
import { type Piece, bar, bear, bearWaits, dangle, drawPiece, keg, knocked, lace, moveOn, orders, plane, roofSlab, sandwich, sandwichW, spike, stands, stop, trap, trod, warm, warning, wreckage } from './foes'
import { blaze } from './bang'
import { Effects } from './fx'
import { Finale } from './finale'
import { Gunplay, type Hold, face, glint, round, roundAt } from './gunplay'
import { Panel } from './panel'
import { blockX, itemY, roofAt, swingAt, there, topOf } from './physics'
import { INK, Prints, burst, type Shade } from './prints'
import * as Road from './road'
import { Tower } from './tower'
import { Drops, Treats } from './treats'
import * as T from './tune'
import type { Block, Candle, Course, GameEvent, Hint, Item, PhaseId, PowerKind, Rope, Run, Skin } from './types'
import { POWER_WORDS } from './words'

/**
 * Draws a run. It reads the run and the course and never changes either, so
 * nothing on the screen can change how a jump comes out. World units are used
 * throughout, with y turned over: the canvas counts down, the chart counts up.
 */

interface Bit {
  x: number
  y: number
  vy: number
}

export interface SceneOptions {
  still: boolean
  touch: boolean
}

const HINTS: Record<Exclude<Hint, 'routes'>, [key: string, tap: string, what: string]> = {
  jump: ['SPACE', 'TAP', 'to jump'],
  slide: ['DOWN', 'SWIPE DOWN', 'to slide'],
  hold: ['HOLD SPACE', 'HOLD', 'to jump further'],
  vault: ['JUMP LATE', 'TAP LATE', 'to vault it'],
  kick: ['JUMP AGAIN', 'TAP AGAIN', 'on the wall to kick off'],
  swing: ['JUMP', 'TAP', 'to grab the fuse, again to let go'],
  roll: ['DOWN', 'SWIPE DOWN', 'to roll'],
  fire: ['F', 'RED BUTTON', 'to throw a stick at it'],
}

const BIT = 9
/** This far past the left edge and there is nothing left to see of a runner with their hands on a wall. */
const EDGE = 20
/** How quickly the camera makes up what it is behind, a second. */
const CHASE = 16

/**
 * How far the screen has moved on without a runner who is `late`, when `room` units take them off it. The same speed
 * from first to last, whatever the screen, so that nobody ever sees the chart wait: with `LATE_MAX` of room it is
 * the full speed of the scroll, and a phone held upright, which hasn't got that much, has to do with a share of it.
 */
const swept = (late: number, room: number): number => (room * Math.min(late, T.LATE_MAX)) / T.LATE_MAX

/** A knock of the camera, step by step. */
const JAR = [1, 0.6, -0.55, -0.3, 0.26, 0.1, -0.08] as const
/** With this much of a second to go, whatever is ahead has stopped moving. */
const SETTLED_S = 0.95

/** What it says when something is blown up. */
const DOWN: Record<Skin, string> = {
  orders: 'FILLED', bear: 'BEAR DOWN', plane: 'SHREDDED', fud: 'DEBUNKED', gas: 'GAS OPTIMISED', trap: 'DISARMED', sandwich: 'EATEN', resistance: 'BROKEN', stop: 'STOP THAT', wick: 'SNIPPED', strike: 'SNIPPED', keg: 'LIT', margin: '',
}
/** And when it is done in a way that deserves its own word. */
const HOW: Partial<Record<Skin, Partial<Record<Extract<GameEvent, { type: 'smash' }>['by'], string>>>> = {
  bear: { hammer: 'RUGGED' }, plane: { laser: 'PAPER CUT' }, orders: { laser: 'PRICE CUT', hammer: 'FLATTENED' }, gas: { pistol: 'GAS LEAK' },
}

const hash = (n: number) => {
  const v = Math.sin(n * 127.1 + 11.7) * 43758.5453
  return v - Math.floor(v)
}

export class Scene {
  private readonly g: CanvasRenderingContext2D
  private prints: Prints | null = null
  private treats: Treats | null = null
  private readonly flame = new Image()
  private readonly backdrop = new Backdrop()
  private readonly fx: Effects
  readonly figure = new Figure()
  /** The stretch of market the runner is in. */
  phase: PhaseId = 'open'

  private w = 0
  private h = 0
  private dpr = 1
  /** Screen pixels to a unit. */
  private s = 1
  private camX = 0
  private camY = 0
  /** Follows the camera slowly, so what is far away stays on the horizon however high the chart has gone. */
  private farY = 0
  private set = false

  private t = 0
  private rope: Bit[] = []
  private shake = 0
  /** A moment closer in, when something big goes off. */
  private punch = 0
  /** The camera gives under a landing. */
  private sag = 0
  private sagV = 0
  /** How hard the air rushes past, and how far the colour plates have slipped. */
  private rush = 0
  private slip = 0
  private spit = 0
  /** The score as shown, on its way to the real one. */
  private shown = 0
  private bump = 0
  /** The candle that was just landed on. */
  private dip: { id: number; at: number; deep: number } | null = null
  /** Candles that have blown up or fallen away behind the spark, and when. */
  private readonly broke = new Set<number>()
  private readonly sunk = new Map<number, number>()
  /** How far each candle on the screen is from where it belongs, this frame. */
  private offs: { l: number; r: number; top: number; by: number }[] = []
  private struck = new Map<number, number>()
  private broken = new Map<number, number>()
  private taken = new Map<number, number>()
  private readonly smashed = new Set<number>()
  private flying: Piece[] = []
  /** When the laser last fired, when the button was last pressed, and when there was nothing left to throw. */
  private lit = -9
  private pressed = -9
  private dry = -9
  private named = ''
  private seenLate = 0
  /** What the page keeps at the top of the screen, in pixels: the score starts below it. */
  top = 0
  private gone: { x: number; y: number; at: number; fall: boolean } | null = null
  private flung = { x: 0, y: 0, vx: 0, vy: 0, turn: 0 }
  private cat: { x: number; y: number; at: number } | null = null
  private bestAt = 0
  /** The bottom edge of the screen, in units, as last drawn. */
  private low = 1e9

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly options: SceneOptions,
    private readonly font: string,
    private readonly mono: string,
  ) {
    this.g = canvas.getContext('2d', { alpha: false })!
    this.fx = new Effects(options.still)
    this.gunplay = new Gunplay(options.still)
    this.flame.src = '/brand/fuse-flame.webp'
  }

  resize(w: number, h: number) {
    this.dpr = Math.min(2, window.devicePixelRatio || 1)
    this.w = w
    this.h = h
    this.canvas.width = Math.round(w * this.dpr)
    this.canvas.height = Math.round(h * this.dpr)
    this.prints = null
  }

  private runX = 0
  /** How much larger words in the world are drawn, so they can be read on a phone. */
  private big = 1

  /** Forgets the last run. `best` is how many candles the best one held, for the line across the course. */
  reset(best: number) {
    this.fx.clear()
    this.rope = []
    this.struck.clear()
    this.broken.clear()
    this.smashed.clear()
    this.flying = []
    this.lit = this.pressed = this.dry = -9
    this.seenLate = 0
    this.taken.clear()
    this.broke.clear()
    this.sunk.clear()
    this.gone = this.cat = this.dip = null
    this.set = false
    this.shake = this.punch = this.sag = this.sagV = this.rush = this.slip = this.shown = this.bump = 0
    this.figure.face = 1
    this.figure.rest()
    this.bestAt = best
    this.gunplay.clear()
    this.forget()
    this.calm()
    this.panel?.reset()
    this.repave()
    this.noJoy()
  }

  // ---------------------------------------------------------------- what happened

  /** The ending, and how the camera was last knocked: which way, how hard, and when. */
  private readonly finale = new Finale()
  private knock = { x: 0, y: 0, at: -9, long: 0.16 }
  /** The fuse as shown: it catches up with the real one, so that the spark is seen to move. */
  private fuseNow = 1
  /** How far a blow has just pushed the spark back, in two parts: one that goes at once and one that comes back slowly. */
  private shoved = { out: 0, back: 0 }
  /** 0 to 1: how close the spark is, and then how close to the very end. */
  private near01 = 0
  private last01 = 0
  private pulse = 0
  private grit = 0
  /** Where the spark was drawn, for what flies off it. */
  private sparkAt = { x: 0, y: 1e9 }

  /** Forgets all of the above. */
  private calm() {
    this.knock = { x: 0, y: 0, at: -9, long: 0.16 }
    this.shoved = { out: 0, back: 0 }
    this.fuseNow = 1
    this.near01 = this.last01 = this.pulse = this.grit = 0
    this.sparkAt = { x: 0, y: 1e9 }
  }

  on(e: GameEvent, run: Run) {
    const { fx, figure } = this
    const y = -e.y
    // From close enough to feel it, the spark feels it too.
    if (e.type === 'smash' && e.close) this.shove(1)
    if (e.type === 'jump') {
      fx.bank(e.x + 6, y, 24, -1, INK.grey)
      fx.dust(e.x, y, 3, INK.cream)
      figure.leap()
    } else if (e.type === 'land') {
      this.touchdown(e.x, y, e.v)
      figure.land(e.v)
      this.dip = { id: -1, at: this.t, deep: Math.min(8, e.v / 130) }
      if (!this.options.still) this.sagV += e.v * 0.05
    } else if (e.type === 'hard') {
      fx.dust(e.x, y, 12, INK.cream)
      fx.ring(e.x, y, 150, INK.red, 0.24, 0.4, 5)
      fx.flash('flat', e.x, y, 62)
      this.kickCam(11, 0, 1)
    } else if (e.type === 'bump' || e.type === 'clamber') {
      fx.scraps(e.x + 12, y - 30, 4, [INK.cream], 120)
      this.kickCam(4, 1, 0)
    } else if (e.type === 'touch') {
      if (e.kind === 'green') fx.ring(e.x, y, 70, INK.mint, 0.3, 0.34, 3)
    } else if (e.type === 'cat') {
      this.cat = { x: e.x, y, at: this.t }
      figure.leap(1.2)
      fx.flash('coil', e.x, y + 4, 34)
      fx.pop('IT BOUNCED', '', e.x, y - 74, INK.cream, 18)
    } else if (e.type === 'god') {
      figure.leap(1.5)
      fx.pop('GOD CANDLE', this.options.touch ? 'tap to flip' : 'press jump to flip', e.x, y, INK.mint, 28)
      this.kickCam(13, 0, 1)
      this.punch = 1
      const on = this.near?.candles.find(c => c.kind === 'god' && c.x <= e.x && c.x + c.w >= e.x)
      const mid = on ? on.x + on.w / 2 : e.x
      fx.flash('crown', mid, y + 26, 330, on ? on.w / 2 + 6 : 40)
      for (const dir of [-1, 1]) fx.bank(mid + dir * 44, y, 46, dir)
      fx.scraps(e.x, y, 16, [INK.mint, INK.cream], 460)
    } else if (e.type === 'spring') {
      this.cat = { x: e.x + 40, y: y - 8, at: this.t }
      figure.leap(1.4)
      fx.pop('DEAD CAT BOUNCE', 'it will not last', e.x, y, INK.cream, 25)
      this.kickCam(10, 0, 1)
      this.punch = 0.7
      fx.flash('coil', e.x, y, 78)
      for (const dir of [-1, 1]) fx.bank(e.x + dir * 30, y, 38, dir)
    } else if (e.type === 'save') {
      figure.leap(1.4)
      fx.pop('DIAMOND HANDS', 'still holding', e.x, y, INK.cream, 27)
      fx.flash('gem', e.x, y - 26, 104)
      fx.scraps(e.x, y - 20, 22, [INK.cream, INK.violet], 520)
      fx.ring(e.x, y - 24, 270, INK.cream, 1, 0.5, 7)
      this.kickCam(14, 0, 1)
      this.punch = 1
    } else if (e.type === 'snag') {
      figure.leap(1.4)
      fx.pop('THE FUSE HELD', 'half of it', e.x, y, INK.red, 26)
      this.caught(run, e.x, y)
      this.kickCam(13, 0, -1)
      this.punch = 0.7
    } else if (e.type === 'trick') {
      const words = { vault: 'VAULT', hop: '', leap: '', slide: 'SLIDE', kick: '', breakout: 'BREAKOUT', tread: '', swing: 'SWING', roll: 'ROLL', lift: 'LIFT OFF', flip: 'FLIP', smash: this.named }[e.trick]
      const points = `+${e.points.toLocaleString('en-US')}`
      const hot = e.streak >= 5
      if (e.streak === 5 || e.streak === 9) {
        // One clear moment, and the move that got there keeps quiet about it.
        fx.pop(`STREAK ×${e.streak}`, e.streak === 5 ? 'faster now' : 'do not blink', e.x, y, INK.amber, e.streak === 5 ? 27 : 32)
        fx.flash('tally', e.x, y, e.streak === 5 ? 78 : 92, e.streak)
        this.punch = Math.max(this.punch, 0.6)
      } else if (words) fx.pop(words, points, e.x, y, hot ? INK.amber : INK.cream, e.trick === 'breakout' ? 29 : hot ? 19 : 17)
      if (e.trick === 'kick' || e.trick === 'breakout') this.offWall(run, e.x, y, e.trick === 'breakout')
      else if (e.trick === 'vault') {
        fx.bank(e.x, y, 26, -1)
        fx.dust(e.x, y, 3, INK.cream)
        figure.leap(0.8)
        this.slip = 1
      } else if (e.trick === 'swing' || e.trick === 'lift') {
        figure.leap(0.8)
        this.slip = 1
        fx.ring(e.x, y - 20, 80, e.trick === 'lift' ? INK.mint : INK.cream, 1, 0.34, 3.4)
      } else if (e.trick === 'roll') {
        fx.bank(e.x, y, 40, -1)
        this.slip = 1
      }
    } else if (e.type === 'item') {
      this.taken.set(e.id, this.t)
      if (e.kind === 'bar') {
        fx.pop('', `+${(T.POINTS.bar * run.leverage * (run.high > 0 ? T.HIGH_PAYS : 1)).toLocaleString('en-US')}`, e.x, y - 40, INK.mint, 18)
        fx.bang(e.x, y, 26, [INK.cream, INK.mint])
        fx.scraps(e.x, y, 7, [INK.mint, INK.cream], 260)
      } else if (e.kind === 'dot') fx.chip(e.x, y, 60, -130, 5, INK.cream, 0.28)
      else if (e.kind === 'airdrop' || e.kind === 'euphoria') this.treat(e)
      else {
        const [name, what] = POWER_WORDS[e.kind]
        fx.pop(e.kind === 'leverage' ? `${run.leverage}X LEVERAGE` : name, what, e.x, y, INK.cream, 24)
        fx.scraps(e.x, y, 10, [INK.cream, INK.violet], 300)
        if (e.kind === 'diamond') fx.flash('gem', e.x, y, 42)
        else if (e.kind === 'cat') fx.flash('coil', e.x, y + 24, 30)
        else fx.bang(e.x, y, 44, [INK.cream, e.kind === 'leverage' ? INK.red : e.kind === 'copium' ? INK.mint : INK.violet])
        // The spark falls back, and is seen to.
        if (e.kind === 'copium' || e.kind === 'bag') this.shove(1.4)
        this.punch = 0.6
      }
    } else if (e.type === 'hit') {
      this.broken.set(e.id, this.t)
      figure.jolt(e.shielded ? 0.5 : 1)
      this.kickCam(e.shielded ? 9 : 15, 1, 0.25)
      this.punch = 0.5
      // What comes running is met here, not where it set out from.
      const at = Math.min(e.x, run.x + 26)
      if (e.shielded) fx.flash('gem', at, y - 24, 58)
      else fx.bang(at, y - 24, 62, [INK.red, INK.cream])
      fx.scraps(at, y - 26, 14, e.skin === 'sandwich' ? [INK.cream, INK.mint, INK.amber, INK.red] : [INK.cream, INK.red], 340)
      fx.pop(e.shielded ? 'DIAMOND HANDS' : e.skin === 'stop' ? 'STOPPED OUT' : 'TRIPPED', e.shielded ? 'gone now' : '', at, y, e.shielded ? INK.cream : INK.red, 24)
    } else if (e.type === 'fire') {
      this.pressed = this.t
      this.gunplay.fire(e.kind, this.t)
      // The tube is fired from the hip: up at the shoulder it would hide him.
      if (e.kind !== 'launcher') figure.act(e.kind === 'stick' ? 'throw' : e.kind === 'hammer' ? 'swing' : 'aim')
      if (e.kind === 'laser') {
        this.lit = this.t
        this.kickCam(8)
        this.punch = 0.6
        this.slip = 1
      } else if (e.kind === 'launcher') {
        // It pushes back as hard as it pushes out.
        fx.smoke(e.x - 34, y + 2, 4, 8, [INK.cream, INK.grey])
        this.kickCam(4)
        this.slip = Math.max(this.slip, 0.6)
      } else if (e.kind === 'shotgun') {
        this.kickCam(9)
        this.punch = Math.max(this.punch, 0.55)
        this.slip = Math.max(this.slip, 0.8)
      } else if (e.kind === 'pistol') this.kickCam(2.6)
      else if (e.kind === 'hammer') this.slip = 1
      if (this.options.still) this.slip = this.punch = 0
    } else if (e.type === 'empty') {
      this.gunplay.click(this.t)
      if (this.t - this.dry > 1.2) fx.pop('EMPTY', 'small candles make sticks', e.x + 30, y - 66, INK.grey, 17)
      this.dry = this.t
    } else if (e.type === 'boom') {
      if (e.under) this.underfoot(e.x, y, e.under === 'gap')
      else if (e.kind === 'bullet') {
        fx.bang(e.x, y, 20, [INK.cream, INK.red])
        this.kickCam(3, 1, 0)
      } else {
        const big = e.kind === 'stick'
        fx.bang(e.x, y, big ? 84 : 48, big ? [INK.cream, INK.red] : [INK.cream, INK.mint])
        if (big) fx.smoke(e.x, y - 6, 6, 26, [INK.grey, INK.violet, INK.grey])
        fx.scraps(e.x, y, big ? 9 : 5, big ? [INK.cream, INK.red] : [INK.cream, INK.mint], 420)
        this.kickCam(big ? 13 : 7, 0.7, 0.7)
      }
    } else if (e.type === 'smash') this.wreck(e)
    else if (e.type === 'tread') this.trodden(e)
    else if (e.type === 'chain') this.chained(e)
    else if (e.type === 'jolt') this.jolted(e)
    else if (e.type === 'sober' || e.type === 'climb' || e.type === 'wicked') this.treat(e)
    else if (e.type === 'mantle') {
      fx.bank(e.x + 8, y, 26, 1)
      fx.dust(e.x + 8, y, 3, INK.cream)
      figure.land(500)
    } else if (e.type === 'dead') this.blow(e.x, y, e.cause === 'fall', run)
  }

  // ------------------------------------------------------- what is in the way
  /** Traps and sandwiches that have shut, and when. */
  private readonly shut = new Map<number, number>()
  /** How far each bear has got: asleep, awake, up, running, and then which drawing of its stride it was last seen in. */
  private readonly woken = new Map<number, number>()
  /** Hanging candles that have lost the end of their wick. */
  private yanked: { x: number; y: number; at: number }[] = []
  /** Cords that have burned through, by the keg they led from, and the keg a flame is about to reach. */
  private readonly ash = new Set<number>()
  private hot = { id: -1, k: 0 }
  /** The roof: when it last came down, when it shut behind the runner, and the next step it has already warned of. */
  private slammed = -9
  private readonly closed = new Map<number, number>()
  private crumbs = 0

  private forget() {
    this.shut.clear()
    this.woken.clear()
    this.ash.clear()
    this.closed.clear()
    this.yanked = []
    this.hot = { id: -1, k: 0 }
    this.slammed = -9
    this.crumbs = 0
  }

  private leave(...pieces: (Piece | null)[]) {
    for (const p of pieces) if (p) this.flying.push(p)
    if (this.flying.length > 64) this.flying.splice(0, this.flying.length - 64)
  }

  /** Feet back on the road: the harder, the further it goes out. */
  private touchdown(x: number, y: number, v: number) {
    const { fx } = this
    const k = Math.min(1, Math.max(0, (v - 260) / 940))
    const ink = k > 0.7 ? INK.cream : INK.grey
    fx.bank(x - 6, y, 16 + k * 32, -1, ink)
    fx.bank(x + 10, y, 11 + k * 24, 1, ink)
    if (k > 0.35) fx.ring(x, y, 34 + k * 92, INK.cream, 0.2, 0.24 + k * 0.12, 2.6 + k * 2)
    for (let i = 0; i < 2 + k * 6; i++) fx.chip(x + (Math.random() - 0.5) * 20, y - 2, (Math.random() - 0.4) * 420, -60 - Math.random() * 240 * (0.4 + k), 2 + Math.random() * 3, INK.cream, 0.3 + Math.random() * 0.3)
    if (v > 1000) this.kickCam(5, 0, 1)
  }

  /** Off a wall. A clean kick doesn't leave the wall as it was. */
  private offWall(run: Run, x: number, y: number, clean: boolean) {
    const { fx } = this
    const side = run.side
    const face = x + side * (T.BODY.half + 1)
    const wall = this.near?.candles.find(c => (side > 0 ? Math.abs(c.x - face) : Math.abs(c.x + c.w - face)) < 9 && c.bottom < -y + 60 && (c.role === 'hang' || topOf(run, c) > -y))
    const foot = y - 15
    if (wall) fx.mark(face, foot, side, { l: wall.x, r: wall.x + wall.w }, clean)
    this.figure.leap(clean ? 1.35 : 1)
    this.slip = 1
    if (!clean) {
      fx.flash('half', face, foot, 34, side)
      this.kickCam(5, side, 0)
      return
    }
    fx.flash('half', face, foot, 98, side)
    fx.splinters(face, foot, 9, -side, wall ? this.shadeOf(wall) : 'violet')
    for (let i = 0; i < 12; i++) fx.chip(face, foot + (Math.random() - 0.5) * 30, -side * (180 + Math.random() * 520), (Math.random() - 0.6) * 620, 3 + Math.random() * 3, i % 3 ? INK.cream : INK.red, 0.3 + Math.random() * 0.25, true)
    this.kickCam(16, side, -0.3)
    this.punch = Math.max(this.punch, 0.9)
  }

  /** A stick thrown at the ground: it goes out flat, and the runner goes up. */
  private underfoot(x: number, y: number, gap: boolean) {
    const { fx } = this
    fx.flash('flat', x, y + 8, 118)
    fx.ring(x, y + 6, 230, INK.cream, 0.2, 0.42, 6)
    fx.smoke(x, y + 20, 6, 24, [INK.grey, INK.violet, INK.grey])
    for (let i = 0; i < 12; i++) fx.chip(x, y, (Math.random() - 0.5) * 1300, 40 + Math.random() * 320, 3 + Math.random() * 3, i % 3 ? INK.cream : INK.amber, 0.3 + Math.random() * 0.25, true)
    fx.pop(gap ? 'GAP FILLED' : 'DIP BOUGHT', gap ? 'with dynamite' : '', x, y, INK.cream, gap ? 27 : 20)
    this.figure.leap(1.4)
    this.kickCam(14, 0, -1)
    this.punch = Math.max(this.punch, 0.7)
  }

  /** The fuse has caught on the last edge and gone tight. */
  private caught(run: Run, x: number, y: number) {
    const { fx } = this
    let [ax, ay] = [x - 60, -run.stood]
    for (const c of this.near?.candles ?? []) {
      if (c.x > x) break
      if (c.role === 'road' && c.x + c.w < x + 6) [ax, ay] = [c.x + c.w, -topOf(run, c)]
    }
    fx.flash('twang', x - 4, y - 34, 60, 1, [INK.cream, INK.red], [ax, ay])
    fx.bang(ax, ay, 40, [INK.red, INK.cream])
    // The half that is gone comes down as ash.
    for (let i = 0; i < 16; i++) fx.chip(ax + (x - ax) * Math.random(), ay + (y - ay) * Math.random(), (Math.random() - 0.5) * 160, -Math.random() * 160, 3 + Math.random() * 4, i % 4 ? INK.grey : INK.red, 0.6 + Math.random() * 0.5)
    this.shove(0.6)
  }

  /** Knocks the spark back along the fuse. It comes again. */
  private shove(k: number) {
    if (this.options.still || this.gone) return
    this.shoved = { out: k, back: k }
    const { x, y } = this.sparkAt
    for (let i = 0; i < 9; i++) this.fx.chip(x + 6, y - 4, 60 + Math.random() * 420, -30 - Math.random() * 210, 2.4 + Math.random() * 1.8, i % 3 ? INK.cream : INK.amber, 0.25 + Math.random() * 0.2, true)
    // It digs its heels in, and what it scrapes up goes on without it.
    const road = this.fx.below(x)
    if (road < y + 90) for (const at of [4, 22]) this.fx.bank(x + at, road, 34 - at, 1)
    this.fx.smoke(x, y - 12, 3, 13, [INK.grey, INK.far3])
  }

  /** Feet on a bear's back, or on a plane. */
  private trodden(e: Extract<GameEvent, { type: 'tread' }>) {
    const { fx } = this
    const [mid, top] = [e.x + e.w / 2, -e.y - e.h]
    this.smashed.add(e.id)
    if (this.prints) this.leave(trod(this.prints, e.skin, e.x, e.y, e.h, this.speedNow))
    if (e.skin === 'bear') {
      fx.dust(e.x + 10, -e.y, 5, INK.cream)
      fx.dust(e.x + e.w + 14, -e.y, 5, INK.cream)
      fx.ring(mid, -e.y, 90, INK.cream, 0.22, 0.32, 4)
      this.kickCam(5)
    } else fx.scraps(mid, top + 10, 5, [INK.cream, INK.violet], 200)
    fx.ring(mid, top, 44 + e.row * 16, e.row > 1 ? INK.amber : INK.cream, 0.5, 0.3, 3.4)
    // Up and behind: the runner is about to leave upwards, and what comes next is in front.
    const size = Math.min(28, 18 + e.row * 2)
    if (e.row > 1) fx.pop('EXIT LIQUIDITY', `×${e.row}`, Math.max(mid - 90, this.camX + size * 4.6 * this.big), top - 124, e.row > 2 ? INK.amber : INK.cream, size)
  }

  /** The last of a row of kegs has gone. */
  private chained(e: Extract<GameEvent, { type: 'chain' }>) {
    const { fx } = this
    // Wherever the last one stood, the word has to be on the screen.
    const half = 120 * this.big
    const x = Math.max(this.camX + half, Math.min(this.camX + this.w / this.s - half - 30, e.x - 40))
    fx.pop('LIQUIDATED', `×${e.n}  +${e.points.toLocaleString('en-US')}`, x, -e.y - 128, INK.red, 34)
    fx.ring(e.x, -e.y - 20, 240, INK.amber, 1, 0.55, 7)
    this.kickCam(12)
    this.punch = Math.max(this.punch, 0.8)
  }

  /** The roof has come down another step, or shut behind the runner. */
  private jolted(e: Extract<GameEvent, { type: 'jolt' }>) {
    const { fx } = this
    this.slammed = this.t
    this.kickCam(e.last ? 15 : 9 + e.n)
    if (e.last) {
      // It meets the road, right behind the heels.
      const roof = this.near?.roofs.find(k => Math.abs(k.x1 - e.x) < 60)
      if (roof) this.closed.set(Math.round(roof.x1), this.t)
      for (const back of [10, 90, 190]) fx.dust(e.x - back, -e.y, 7, INK.cream)
      fx.smoke(e.x - 6, -e.y - 8, 5, 26, [INK.grey, INK.cream, INK.grey])
      fx.ring(e.x, -e.y, 190, INK.cream, 0.3, 0.45, 6)
      fx.scraps(e.x, -e.y - 16, 12, [INK.red, INK.cream, INK.red], 380)
      this.punch = Math.max(this.punch, 0.6)
      return
    }
    // Everything loose comes off it at once.
    const wide = this.w / this.s
    for (let i = 0; i < 16; i++) fx.chip(this.camX + (i + Math.random()) * (wide / 16), -e.y - 2, this.speedNow * 0.3 + Math.random() * 90, 40 + Math.random() * 120, 4 + Math.random() * 6, i % 3 ? INK.red : INK.cream, 0.45 + Math.random() * 0.3)
  }

  /** What hangs overhead when the margin is called: one flat slab, and a warning of where it will be next. */
  private roof(course: Course, l: number, r: number) {
    const { g, t } = this
    const { still } = this.options
    for (const roof of course.roofs) {
      if (roof.x1 < l || roof.x0 > r) continue
      const x = this.runX
      let y = roofAt(course, Math.max(roof.x0, Math.min(roof.x1, x)))
      if (y === Infinity) continue
      const v = course.speed(roof.x0)
      const next = roof.jolts.findIndex(j => j.x > x)
      const wait = next < 0 ? 9 : (roof.jolts[next].x - x) / v
      const done = next < 0 ? roof.jolts.length : next
      const end = this.closed.get(Math.round(roof.x1))
      if (end !== undefined) y = roof.base + (y - roof.base) * Math.max(0, 1 - (t - end) / 0.07)
      const since = t - this.slammed
      // A bounce after it lands, and a shiver before it lets go. It is never lower than the rules have it.
      const bounce = still || since > 0.4 ? 0 : [0, 7, 3, 5, 1, 2][Math.min(5, Math.floor(since * 24))] * (since > 0.12 ? 1 : 0)
      const shiver = still || wait > 0.35 ? 0 : (Math.floor(t * 20) % 2) * 2.4
      // Where its word would be as high up as the score, the score goes first.
      const word = this.h * (this.w < this.h ? 0.6 : 0.64) + (this.camY - y - 78) * this.s
      const quiet = word < this.top + (this.h < 500 ? 50 : 130)
      roofSlab(g, this.prints!, { x0: roof.x0, x1: roof.x1, y: -y - bounce - shiver, shock: Math.max(0, 1 - since / 0.2), jolts: done, seed: roof.x0 % 13, quiet }, l, r, -this.camY - (this.h / this.s) * 0.9)
      if (wait < 0.35 && done < roof.jolts.length) this.warned(roof.base + roof.jolts[next].room, -y, Math.max(l, roof.x0), Math.min(r, roof.x1), 1 - wait / 0.35)
    }
  }

  /** Where the roof is about to be: a dashed line, and crumbs on the way there. */
  private warned(to: number, from: number, l: number, r: number, k: number) {
    const { g } = this
    const y = -to
    const { still } = this.options
    // It starts as marks and closes up into a line.
    const long = still ? 22 : [12, 20, 27][Math.min(2, Math.floor(k * 3))]
    const start = Math.floor(l / 34) * 34
    g.fillStyle = INK.paper
    for (let x = start; x < r; x += 34) g.fillRect(x - 2, y - 3.6, long + 4, 7.2)
    g.fillStyle = INK.cream
    for (let x = start; x < r; x += 34) g.fillRect(x, y - 1.8, long, 3.6)
    g.beginPath()
    for (let x = start + 34 * 3; x < r; x += 34 * 7) {
      const drop = still ? 0 : (Math.floor(this.t * 12) % 3) * 4
      g.moveTo(x - 3, y - 22 + drop)
      g.lineTo(x + 15, y - 22 + drop)
      g.lineTo(x + 6, y - 10 + drop)
      g.closePath()
    }
    g.fill()
    if (still || this.t < this.crumbs) return
    this.crumbs = this.t + 0.03
    const x = l + Math.random() * (r - l)
    this.fx.chip(x, from + 2, this.speedNow * 0.2, 60, 3 + Math.random() * 4, Math.random() < 0.5 ? INK.red : INK.cream, 0.4)
  }

  /** Something in the way is not any more. */
  private wreck(e: Extract<GameEvent, { type: 'smash' }>) {
    const { skin, by, id, x, y, w, h } = e
    const { fx } = this
    this.smashed.add(id)
    this.named = HOW[skin]?.[by] ?? DOWN[skin]
    const [mid, up] = [x + w / 2, -y - Math.min(h, 90) / 2]
    const force = by === 'hammer' ? 760 : by === 'wallet' ? 620 : 480
    if (this.prints) this.leave(...wreckage(this.prints, e, this.speedNow))
    // A hanging candle that has lost its wick wants nothing more to do with it.
    if (skin === 'wick' && h > 100) this.yanked.push({ x: mid, y: -y - 128, at: this.t })
    if (skin === 'keg') {
      fx.bang(mid, up, 112, [INK.cream, INK.red])
      fx.bang(mid + 16, up - 26, 62, [INK.amber, INK.cream])
      fx.smoke(mid, up - 20, 5, 34, [INK.far3, INK.grey, INK.far3])
      fx.scraps(mid, up, 10, [INK.amber, INK.cream, INK.red], 640)
      this.kickCam(10)
      this.punch = Math.max(this.punch, 0.5)
      return
    }
    const inks = skin === 'sandwich' ? [INK.cream, INK.mint, INK.amber, INK.red] : skin === 'plane' || skin === 'fud' ? [INK.cream, INK.violet, INK.cream] : [INK.red, INK.cream]
    fx.scraps(mid, up, by === 'laser' ? 4 : 9, inks, force * 0.7)
    if (by === 'hammer') {
      fx.ring(mid, -y, 130, INK.cream, 0.24, 0.36, 5)
      for (const side of [0, w]) fx.dust(x + side, -y, 6, INK.cream)
    }
    if (by === 'laser') fx.ring(mid, up, 56, INK.amber, 1, 0.26, 3)
    else if (by !== 'stick' && by !== 'launcher') fx.bang(mid, up, by === 'hammer' ? 62 : by === 'pistol' ? 30 : 48, [INK.cream, by === 'wallet' ? INK.violet : by === 'hammer' ? INK.mint : INK.red])
    this.kickCam(by === 'hammer' ? 11 : 7)
    this.punch = Math.max(this.punch, 0.5)
  }

  /** The cord from one keg to the next, the flame running along it, and hanging candles on their way up. */
  private cords(course: Course, run: Run, l: number, r: number) {
    const { g } = this
    warm(this.prints!)
    this.hot.id = -1
    for (const c of this.yanked) {
      const age = this.t - c.at
      if (age > 0.6) continue
      const y = c.y + (age < 0.06 ? 5 : 5 - 2600 * (age - 0.06) ** 2)
      this.hanging(c.x - 26, 52, y)
      dangle(g, this.prints!, 16, 26, Math.sin(age * 30) * 0.3)
    }
    for (let i = Math.max(0, run.bi - 8); i < course.blocks.length && course.blocks[i].x < r; i++) {
      const b = course.blocks[i]
      if (!b.chain || this.ash.has(b.id)) continue
      const next = course.blocks.slice(i + 1, i + 8).find(q => q.chain === b.chain)
      if (!next || next.x < l) continue
      const at = run.lit.find(([id]) => id === b.id)?.[1]
      const [from, to] = [b.x + b.w / 2, next.x + 4]
      let x = from
      if (at !== undefined) {
        const all = (next.x - b.x) / (T.CORD_K * course.speed(b.x))
        const k = (run.t - at) / all
        if (k >= 1 || this.smashed.has(next.id)) {
          this.ash.add(b.id)
          continue
        }
        x += (to - from) * k
        this.hot = { id: next.id, k: Math.max(0.01, 1 - (1 - k) * all / 0.4) }
      }
      const path: [number, number][] = []
      for (const o of this.offs) {
        if (o.r <= x || o.l >= to) continue
        path.push([Math.max(o.l, x), -o.top + o.by - 2.4], [Math.min(o.r, to), -o.top + o.by - 2.4])
      }
      lace(g, path)
      if (at !== undefined && path.length) this.lick(path[0][0], path[0][1])
    }
  }

  /** The flame on a cord: the one that is after the bag, only smaller and in more of a hurry. */
  private lick(x: number, y: number) {
    const { g, flame, fx } = this
    const { still } = this.options
    if (!still) for (let i = 0; i < 2; i++) fx.chip(x, y - 4, -60 - Math.random() * 200, -40 - Math.random() * 190, 2 + Math.random() * 1.4, Math.random() < 0.6 ? INK.amber : INK.cream, 0.24 + Math.random() * 0.2, true)
    burst(g, x + 2, y - 3, 17, 8, still ? 1 : Math.floor(this.t * 20), INK.cream, 0.5)
    if (!flame.naturalWidth) return
    const [cw, ch] = [flame.naturalWidth / 2, flame.naturalHeight]
    const size = 50 / ch
    g.save()
    g.translate(x, y + 1)
    g.rotate(-0.5 + (still ? 0 : (Math.floor(this.t * 14) % 3) * 0.12))
    g.drawImage(flame, 0, 0, cw, ch, -0.43 * cw * size, -0.72 * ch * size, cw * size, ch * size)
    g.restore()
  }

  /** The bag goes off, and takes the road with it: all but what it stands on. */
  private blow(x: number, y: number, fall: boolean, run: Run) {
    const { fx } = this
    const under = fall ? undefined : this.near?.candles.find(c => c.role === 'road' && c.x <= x + 16 && c.x + c.w >= x - 16 && !this.sunk.has(c.id) && -topOf(run, c) > y - 8 && -topOf(run, c) < y + 170)
    const at = under ? -topOf(run, under) : fall ? y - 20 : y
    this.gone = { x, y: at, at: this.t, fall }
    this.flung = { x, y: at, vx: 330, vy: -760, turn: 0 }
    this.kickCam(30, 0.4, 1, 0.3)
    this.punch = this.options.still ? 0 : 1.4
    fx.hush()
    fx.apart = true
    this.finale.begin(x, at, fall, { wide: this.w / this.s, up: (this.h * (this.w < this.h ? 0.6 : 0.64) - this.top) / this.s })
    if (!this.near) return
    for (const c of this.near.candles) {
      if (c === under || c.role !== 'road' || c.x > x + 330 || c.x + c.w < x - 360 || this.broke.has(c.id) || this.sunk.has(c.id)) continue
      const top = -topOf(run, c)
      this.broke.add(c.id)
      // In a gap it all hangs overhead, and only comes down: whoever is leaving needs the way up.
      fx.shatter(c.x, top, c.w, Math.min(170, -c.bottom - top), this.shadeOf(c), fall ? 240 : 840, x, fall ? top - 60 : at + 40)
    }
  }
  /** The course being drawn, for the parts of it that blow up. */
  private near: Course | null = null

  /** Past the furthest there has ever been. */
  cheer(run: Run) {
    const { fx } = this
    const [x, y] = [run.x, -run.y]
    fx.pop('UNCHARTED', 'further than ever', x, y, INK.amber, 30)
    fx.flash('tally', x, y, 104, 12)
    fx.scraps(x + 20, y - 40, 26, [INK.amber, INK.cream, INK.violet], 520)
    fx.ring(x, y - 24, 250, INK.amber, 1, 0.55, 6)
    this.punch = Math.max(this.punch, 0.8)
  }

  /**
   * One knock, `n` pixels of it, along (x, y) and back again. It overshoots
   * twice and is over: a camera that trembles for longer than that only blurs.
   */
  private kickCam(n: number, x = 0.35, y = 0.9, long = 0.16) {
    if (this.options.still) return
    // A small knock in the middle of a large one is not felt.
    if (this.t - this.knock.at < this.knock.long * 0.6 && Math.hypot(this.knock.x, this.knock.y) > n) return
    const far = Math.hypot(x, y) || 1
    this.knock = { x: (x / far) * n, y: (y / far) * n, at: this.t, long }
    this.shake = n
  }

  /** Where the camera has been knocked to by now, in pixels. */
  private jar(): [x: number, y: number] {
    const { x, y, at, long } = this.knock
    const i = Math.floor(((this.t - at) / long) * JAR.length)
    if (i < 0 || i >= JAR.length) return [0, 0]
    // The way back is never quite the way there.
    return [x * JAR[i] + y * JAR[i] * (i % 2 ? 0.22 : 0), y * JAR[i]]
  }

  /** Once a frame: what the runner leaves behind, how close the spark is, and where there is room for words. */
  private force(run: Run, x: number, y: number, dt: number) {
    const { fx } = this
    const wide = this.w / this.s
    const phone = this.w < this.h
    fx.road = this.offs
    // Where the page burns there is nothing to be read either.
    const left = this.camX + (Math.max(0, this.near01 - 0.3) * 40) / this.s
    fx.eye = { x, y: -y, left, wide, top: -this.camY - (this.h * (phone ? 0.6 : 0.64) - this.safe()) / this.s, base: -this.camY, spark: this.sparkAt.y, tall: wide < 1080 }
    // Losing fuse is quick, winning it back is seen to happen.
    const gain = run.fuse > this.fuseNow
    this.fuseNow += (run.fuse - this.fuseNow) * (this.options.still ? 1 : 1 - Math.exp(-dt * (gain ? 6 : 15)))
    this.shoved.out *= Math.exp(-dt * 17)
    this.shoved.back *= Math.exp(-dt * 3.6)
    fx.burnt = x - this.lag(run) - 12
    this.near01 = this.gone ? 0 : 1 - Math.min(1, this.fuseNow / 0.42)
    this.last01 = this.gone ? 0 : 1 - Math.min(1, this.fuseNow / 0.085)
    // Closer and closer in, while there is anything left to be close to.
    if (!this.options.still) this.punch = Math.max(this.punch, this.last01 * 1.5)
    if (run.mode !== 'slide' || this.gone || this.options.still) return
    // Sparks all the way along, off the heel in front and the hip behind.
    this.grit += dt * 95
    for (; this.grit > 1; this.grit--) {
      const heel = Math.random() < 0.7
      const v = this.speedNow * (0.1 + Math.random() * 0.5)
      fx.chip(x + (heel ? 24 : -8), -y - 2, v, -50 - Math.random() * (heel ? 260 : 130), 2 + Math.random() * 1.8, Math.random() < 0.5 ? INK.cream : Math.random() < 0.6 ? INK.amber : INK.red, 0.18 + Math.random() * 0.24, true)
      if (Math.random() < 0.12) fx.bank(x - 14, -y, 15 + Math.random() * 12, -1, INK.grey)
    }
  }

  // ---------------------------------------------------------------- moving on

  /** `x` and `y` are the runner between two steps, so any refresh rate looks smooth. */
  update(course: Course, run: Run, x: number, y: number, dt: number, idle: boolean, late = run.late) {
    if (!this.w) return
    this.late = late
    this.t += dt
    this.near = course
    this.pose(course, run, x, y, dt, idle)
    this.laces(course, run, x, y, dt)
    this.force(run, x, y, dt)
    this.fx.update(dt)
    if (!this.gone) this.crumble(course, run, x)
    const ease = (from: number, to: number, rate: number) => from + (to - from) * (1 - Math.exp(-dt * rate))
    this.shake = Math.max(0, this.shake * (1 - dt * 5) - dt * 14)
    this.punch = ease(this.punch, 0, 7)
    this.sagV += (-this.sag * 420 - this.sagV * 26) * dt
    this.sag += this.sagV * dt
    let i = course.phases.length - 1
    while (i > 0 && course.phases[i].x > x) i--
    this.phase = course.phases[i].id
    const pace = course.phases[i].pace
    this.rush = ease(this.rush, this.gone || idle ? 0 : run.mode === 'fly' ? 1 : run.boost > 0 ? 0.7 : Math.max(0, pace - 1) * 4 + Math.max(0, course.speed(x) - 560) / 700, 6)
    this.slip = Math.max(ease(this.slip, 0, 4.5), this.options.still || this.gone ? 0 : run.boost > 0 || run.mode === 'fly' ? 0.8 : run.streak >= 5 ? 0.45 : 0)
    this.backdrop.update()
    const more = run.score - this.shown
    if (more > 24) this.bump = 1
    this.shown = more < 1 ? run.score : Math.min(run.score, this.shown + Math.max(dt * 60, more * (1 - Math.exp(-dt * 14))))
    this.bump = ease(this.bump, 0, 11)
    this.flying = moveOn(this.flying, dt)
    this.seenLate = ease(this.seenLate, this.gone ? 0 : late / T.LATE_MAX, 24)
    if (this.gone) {
      const f = this.flung
      f.vy += 1500 * dt
      f.x += f.vx * dt
      f.y += f.vy * dt
      f.turn += dt * 7
    }
    this.look(course, run, x, y, dt)
    this.glee(course, run, x, y, dt)
  }

  // The road, and what has happened to it lately.
  private plates: Road.Plates | null = null
  private readonly press: Road.Press = { g: null!, p: null!, t: 0, still: false }
  private readonly looks = new Map<number, Road.Look>()
  /** Landings: how deep each candle near one gives, and how long after. */
  private thumps: { at: number; gives: Map<number, readonly [deep: number, after: number]> }[] = []
  /** Marks left on the edges: a step, a landing, a slide. */
  private marks: { id: number; x: number; to: number; at: number; k: number; how: 'step' | 'land' | 'slide' }[] = []
  private stepped = { id: -1, at: -9, x: -1e9 }
  /** Candles under the flight off a god candle that have gone up after it. */
  private readonly raised = new Map<number, { at: number; top: number }>()
  /** Candles that are still jumping about, and which way, and those that have just stopped. */
  private readonly wild = new Map<number, 1 | -1>()
  private readonly clunk = new Map<number, number>()
  /** Red ones that have started to hiss, and candles that have come apart. */
  private readonly hissed = new Set<number>()
  private readonly apart = new Set<number>()
  /** How high the runner is, when the tape across the best run was broken, and the candle it stands on. */
  private feet = 0
  private tape = -9
  private finish: Candle | null = null
  /** Where the spark is, for the road that is about to go. */
  private burning = -1e9

  /** A new road: nothing on it yet. */
  private repave() {
    this.thumps = []
    this.marks = []
    this.stepped = { id: -1, at: -9, x: -1e9 }
    for (const all of [this.looks, this.raised, this.wild, this.clunk, this.hissed, this.apart]) all.clear()
    this.tape = -9
    this.finish = null
    this.burning = -1e9
  }

  /** What the spark has passed falls off the chart, and red ones go off. So does a red one just run over. */
  private crumble(course: Course, run: Run, x: number) {
    this.feet = run.y
    if (this.options.still) return
    const spark = (this.burning = x - this.lag(run))
    this.walked(course, run, x)
    for (let i = this.first(course, run); i < course.candles.length && course.candles[i].x < x; i++) {
      const c = course.candles[i]
      const right = c.x + c.w
      if (c.role === 'hang' || c.id === run.ground || right > x - 10 || this.broke.has(c.id)) continue
      const lit = c.kind === 'red' ? run.touched.find(([id]) => id === c.id)?.[1] : undefined
      if (c.kind === 'red' && (right < spark || (lit !== undefined && run.t - lit > 0.26))) {
        const top = -topOf(run, c)
        this.broke.add(c.id)
        this.fx.shatter(c.x, top, c.w, Math.min(150, -c.bottom + c.top), 'red', 330, c.x + c.w / 2, top + 90)
        this.fx.bang(c.x + c.w / 2, top + 34, 40)
      } else if (right < spark - 6 && !this.sunk.has(c.id)) this.sunk.set(c.id, this.t)
    }
    // Off a god candle the chart follows: whatever has just been flown over goes up after the runner.
    const { fly } = run
    if (run.mode === 'fly' && fly && fly.h > 400 && fly.h < 900)
      for (let i = run.ci; i < course.candles.length && course.candles[i].x < x; i++) {
        const c = course.candles[i]
        if (c.role !== 'road' || c.kind === 'god' || c.x + c.w > x - 14 || c.x < fly.x0 || c.top > Math.min(fly.y0, fly.y1) - 50 || this.raised.has(c.id)) continue
        const p = (c.x + c.w / 2 - fly.x0) / (fly.x1 - fly.x0)
        this.raised.set(c.id, { at: this.t, top: fly.y0 + (fly.y1 - fly.y0) * p + 4 * fly.h * p * (1 - p) - 74 - Road.hash(c.id) * 40 })
        this.fx.ring(c.x + c.w / 2, -c.top, 60, INK.mint, 0.3, 0.3, 3.4)
      }
  }

  /** The first candle that can be seen. The run itself forgets them sooner than a wide screen does. */
  private first(course: Course, run: Run): number {
    let i = run.ci
    while (i > 0 && course.candles[i - 1].x + course.candles[i - 1].w > this.camX - 60) i--
    return i
  }

  /** Feet on the road: what gives under them, and what they leave behind. */
  private walked(course: Course, run: Run, x: number) {
    const on = run.ground >= 0 && (run.mode === 'run' || run.mode === 'slide')
    if (!on) return
    const { t, fx, marks } = this
    const y = -run.y
    if (this.dip && this.dip.id < 0) {
      const { deep } = this.dip
      this.dip.id = run.ground
      const gives = new Map<number, readonly [number, number]>()
      for (let i = run.ci; i < course.candles.length && course.candles[i].x < x + 330; i++) {
        const c = course.candles[i]
        if (c.id === run.ground) gives.set(c.id, [deep, 0])
        else if (c.role === 'road') {
          // The ones beside it go down after it, less the further off they are.
          const far = Math.max(c.x - x, x - c.x - c.w)
          gives.set(c.id, [deep * 0.75 * Math.exp(-far / 130), 0.03 + far / 1500])
        }
      }
      this.thumps.push({ at: t, gives })
      if (this.thumps.length > 2) this.thumps.shift()
      marks.push({ id: run.ground, x, to: x, at: t, k: Math.min(1.6, deep / 5), how: 'land' })
      // Paint off the edge.
      if (deep > 3) for (let i = 0; i < 5; i++) fx.chip(x + (i - 2) * 7, y + 6, (i - 2) * 46 + 40, 30 + Math.random() * 70, 3 + Math.random() * 4, i % 2 ? INK.cream : INK.violet, 0.5 + Math.random() * 0.3)
      this.stepped.x = x
    }
    if (run.ground !== this.stepped.id) this.stepped = { id: run.ground, at: t, x: this.stepped.x }
    const last = marks[marks.length - 1]
    if (run.mode === 'slide') {
      if (last?.how === 'slide' && last.id === run.ground) {
        last.to = x
        last.at = t
      } else marks.push({ id: run.ground, x, to: x, at: t, k: 1, how: 'slide' })
    } else if (x - this.stepped.x > 43) {
      this.stepped.x = x
      marks.push({ id: run.ground, x: x - 4, to: x, at: t, k: 1, how: 'step' })
    }
    while (marks.length > 30 || (marks.length && t - marks[0].at > 2.6)) marks.shift()
  }

  /** How far in from the left edge the runner is when nothing holds them up, and how late they are, between two steps. */
  private rest = 200
  private late = 0

  private look(course: Course, run: Run, x: number, y: number, dt: number) {
    const fast = (course.speed(x) - T.SPEED_MIN) / (T.SPEED_MAX - T.SPEED_MIN)
    // Far enough back to see what is coming, and further still when it comes quickly.
    this.s = Math.min(this.h / (this.h < 500 ? 640 + 60 * fast : 770 + 110 * fast), this.w / (600 + 170 * fast))
    this.big = Math.min(this.h < 500 ? 1.12 : 1.5, Math.max(1, 1.02 / this.s))
    if (!this.prints || Math.abs(this.prints.scale / (this.s * this.dpr) - 1) > 0.22) {
      this.prints = new Prints(this.s * this.dpr, this.font)
      this.treats = new Treats(this.prints)
    }
    const wide = this.w / this.s
    // Never further in than the rules let anyone fall behind, so being held up scrolls at full speed. On a narrow screen
    // as far in as there is still a second of road to see: every unit of it is a unit of scroll.
    this.rest = Math.min(T.LATE_MAX - EDGE, Math.max(200, wide * (0.25 + 0.015 * Math.min(1, Math.max(0, (wide - 560) / 420)))))
    const room = this.rest + EDGE
    // A camera that chases is always a little behind. It aims that much further on, or the run would be over with the
    // runner still on the screen.
    const held = run.stuck || run.mode === 'wall' || run.back > 0 || run.slow > 0
    const lead = (course.speed(x) * (held ? room / T.LATE_MAX : 1)) / CHASE
    const goalX = x - this.rest + swept(this.late, room) + lead
    // What the ground does half a second from now matters more than where it was.
    const soon = this.roadAt(course, run, x + course.speed(x) * 0.55)
    const base = run.mode === 'fly' ? y - 215 : run.mode === 'climb' ? run.stood + (y - run.stood) * 0.6 : run.stood * 0.55 + Math.max(run.stood - 170, Math.min(run.stood + 170, soon)) * 0.45
    const goalY = Math.max(base, y - (this.h / this.s) * 0.36)
    if (!this.set) {
      this.set = true
      this.camX = goalX - lead
      this.camY = this.farY = goalY
    } else if (!this.gone) {
      this.camX += (goalX - this.camX) * (1 - Math.exp(-dt * CHASE))
      this.camY += (goalY - this.camY) * (1 - Math.exp(-dt * (run.mode === 'fly' ? (run.fly && run.fly.h > 900 ? 12 : 7) : 4.6)))
      this.farY += (this.camY - this.farY) * (1 - Math.exp(-dt * 0.3))
    } else {
      // The last picture is composed, and cut to: the bag a third of the way in, and room above it for whoever is leaving.
      this.camX = this.gone.x - wide * (this.w < this.h ? 0.42 : 0.31)
      this.camY = -this.gone.y
    }
  }

  private roadAt(course: Course, run: Run, x: number): number {
    let top = run.stood
    for (let i = run.ci; i < course.candles.length && course.candles[i].x < x; i++) if (course.candles[i].role === 'road') top = course.candles[i].top + (course.candles[i].kind === 'green' ? course.candles[i].lift : 0)
    return top
  }

  /** What the runner was in the middle of a moment ago, for the moves that a single look at the run can't tell apart. */
  private was = { t: 0, mode: 'run' as Run['mode'], since: 0, steps: 0, blown: false, stumbles: 0, trod: -9, threw: -9, over: -9, up: -9, letGo: -9, saved: false }
  /** How far back the two colour plates sit, in units, and how well it is going: 0, then 1 at a streak of nine. */
  private offset = { red: 0, violet: 0 }
  private heat = 0

  private pose(course: Course, run: Run, x: number, y: number, dt: number, idle: boolean) {
    const f = this.figure
    const { was } = this
    this.notice(run)
    const lately = (at: number, long: number) => run.t - at < long
    let name: PoseName = 'run'
    let turn = 0
    f.face = 1
    f.grip = null
    f.touch = null
    f.spent = this.gone !== null
    const loose = idle || this.gone !== null || run.mode === 'swing' || run.mode === 'fly' || run.mode === 'wall'
    f.carry = loose || !run.weapon ? null : run.weapon === 'hammer' ? 'shoulder' : run.weapon === 'launcher' ? 'level' : 'ready'
    if (run.weapon) f.heft = { pistol: 1, shotgun: 1.7, launcher: 1.2, laser: 0.8, hammer: 1 }[run.weapon]
    if (idle) name = 'stand'
    else if (this.gone) {
      name = 'flung'
      turn = this.flung.turn * 0.8
    } else if (run.mode === 'run') {
      name = run.slow > 0 ? (run.slowBy > 0.72 ? 'hard' : run.slowBy > 0.66 ? 'mantle' : 'trip') : run.stuck ? 'shove' : lately(was.up, 0.13) ? 'mantle' : 'run'
      // The free hand goes down on the ground. One with a gun in it stays up and level.
      if (!run.weapon && (name === 'hard' || name === 'trip')) f.touch = [23, -1.5]
    } else if (run.mode === 'slide') {
      const rolling = run.lastRoll > 0 && run.t - run.lastRoll < 0.34 && run.lastRoll >= run.since - 0.02
      name = rolling ? 'roll' : 'slide'
      if (rolling) turn = ((run.t - run.lastRoll) / 0.34) * Math.PI * 2
      else if (!run.weapon) f.touch = [-20, -1.5]
    } else if (run.mode === 'air') {
      const cat = this.cat ? this.t - this.cat.at : 9
      const over = run.t - was.over
      name = run.vy > 330 ? 'up' : run.vy > -200 ? 'top' : y - this.roadAt(course, run, x + course.speed(x) * 0.05) < 64 ? 'brace' : 'down'
      if (lately(was.threw, 0.2)) name = 'blast'
      else if (run.dive) name = 'dive'
      else if (lately(was.trod, 0.2)) name = 'tread'
      else if (cat < 0.62) {
        // Off the cat, once round, and open again.
        name = cat < 0.08 ? 'tread' : cat < 0.44 ? 'roll' : 'open'
        if (name === 'roll') turn = this.round((cat - 0.08) / 0.36)
      } else if (run.vaulting >= 0 && run.vy > -250) {
        name = 'vault'
        if (!run.weapon) f.grip = this.hurdle(course, run, x, y)
      } else if (over < 0.62) {
        name = over < 0.45 ? 'breakout' : 'open'
        if (over > 0.05 && over < 0.45) turn = this.round((over - 0.05) / 0.4)
      } else if (run.back > 0) name = 'kick'
      else if (lately(was.letGo, 0.26)) name = 'fling'
      else if (run.jumping && run.t - run.since < 0.12) name = 'push'
    } else if (run.mode === 'wall') {
      name = run.vy > 60 ? 'climb' : 'wall'
      f.face = run.side
    } else if (run.mode === 'climb') turn = -Math.PI / 2
    else if (run.mode === 'swing') {
      const { angle, p } = swingAt(run, course.speed(x))
      name = p > 0.42 ? 'reach' : 'hang'
      turn = -angle * 0.8
      // He was not exactly at the fuse when he caught it: the hand is, whatever the rest of him has to do.
      f.grip = [T.HAND.x - run.ropeDx * (1 - p), -T.HAND.y]
    } else if (run.mode === 'fly') {
      name = was.saved ? 'yank' : 'rocket'
      const since = run.t - run.flips
      if (run.fly && (run.t - run.since) / run.fly.dur > 0.74) name = 'drop'
      if (run.flips > run.since && since < 0.36) {
        name = since < 0.3 ? 'roll' : 'open'
        if (since < 0.3) turn = this.round(since / 0.3)
      }
    }
    const ease = 1 - Math.exp(-dt * 9)
    this.heat += ((run.streak >= 9 ? 1 : run.streak >= 5 ? 0.5 : 0) - this.heat) * ease
    // The plates slip for a moment when something goes well, and stay slipped while everything does.
    const burst = this.slip > 0.5 ? this.slip : 0
    const calm = this.options.still || this.gone !== null
    // At five the red one, and at nine the violet one slides in between and pushes it further back.
    this.offset.red += ((calm ? 0 : Math.max(burst * 22, this.heat * 36)) - this.offset.red) * ease
    this.offset.violet += ((calm ? 0 : Math.max(burst * 11, Math.max(0, this.heat - 0.5) * 38)) - this.offset.violet) * ease
    const feet = !this.gone && (run.mode === 'run' || run.mode === 'slide')
    f.update(name, dt, {
      x: this.gone ? this.flung.x : x, y: this.gone ? -this.flung.y : y, vy: run.vy, pace: name === 'run' ? course.speed(x) * dt * (run.boost > 0 ? 1.12 : 1) : 0, turn,
      floor: feet ? y : null, fear: 1 - Math.min(1, run.fuse / 0.4), still: this.options.still, heat: this.heat, armed: run.weapon !== null,
    })
  }

  /** Once round, quickest in the middle. */
  private round = (u: number) => (u - Math.sin(u * Math.PI * 2) * 0.09) * Math.PI * 2

  /** Reads off the run what has just happened: a bear underfoot, a stick underneath, a wall behind him. */
  private notice(run: Run) {
    const { was } = this
    if (run.t < was.t) Object.assign(was, { trod: -9, threw: -9, over: -9, up: -9, letGo: -9, steps: 0, blown: false, stumbles: 0 })
    if (run.steps > was.steps) was.trod = run.t
    if (run.blown && !was.blown) was.threw = run.t
    if (run.since > was.since) {
      if (run.mode === 'air' && run.lip > -1e8 && run.boost > T.CLEAN_BOOST_S - 0.1) was.over = run.since
      if (was.mode === 'wall' && run.mode === 'run') was.up = run.t
      if (was.mode === 'swing' && run.mode === 'air') was.letGo = run.t
      if (run.mode === 'fly') was.saved = run.stumbles > was.stumbles
    }
    Object.assign(was, { t: run.t, mode: run.mode, since: run.since, steps: run.steps, blown: run.blown, stumbles: run.stumbles })
  }

  /** The top of what is being vaulted, for as long as a hand reaches it. */
  private hurdle(course: Course, run: Run, x: number, y: number): [number, number] | null {
    for (let i = Math.max(0, run.bi - 8); i < course.blocks.length && course.blocks[i].x < x + 200; i++) {
      const b = course.blocks[i]
      if (b.id !== run.vaulting) continue
      const at = blockX(b, x) + b.w / 2 - x
      return at < 32 && at > -18 ? [at, y - b.y - b.h] : null
    }
    return null
  }

  // ------------------------------------------------------------------ the fuse

  /** How far behind the runner the spark is, in units. A full fuse puts it at the edge of the screen, for a runner who isn't late. */
  private lag(run: Run): number {
    const ahead = (this.w / this.s) * 0.2
    const fuse = run.mode === 'dead' ? 0 : this.fuseNow
    // A blow sends it further back than it will stay.
    const shoved = (this.shoved.back - this.shoved.out) * Math.min(86, ahead * 0.42)
    return 26 + Math.max(0, fuse) * (this.rest - 60) + shoved
  }

  /** The fuse is tied to the bag, so it lies wherever the runner has been: over the edges, across the gaps, down the walls. */
  private laces(course: Course, run: Run, x: number, y: number, dt: number) {
    const [bx, by] = this.figure.bag()
    const [hx, hy] = [x + bx, y - by - 6]
    const { rope } = this
    if (rope.length === 0) for (let i = 40; i > 0; i--) rope.push({ x: hx - i * BIT, y: run.stood + 3, vy: 0 })
    let last = rope[rope.length - 1]
    while (hx - last.x > BIT) {
      const u = BIT / (hx - last.x)
      last = { x: last.x + BIT, y: last.y + (hy - last.y) * u, vy: 0 }
      rope.push(last)
    }
    while (rope.length > 4 && rope[0].x < x - this.w / this.s) rope.shift()
    for (const p of rope) {
      const floor = this.floor(course, run, p.x)
      if (p.y <= floor) {
        p.y = floor
        p.vy = 0
        continue
      }
      p.vy -= 1500 * dt
      p.y = Math.max(floor, p.y + p.vy * dt)
    }
  }

  private floor(course: Course, run: Run, x: number): number {
    let [lx, ly, rx, ry] = [-1e9, 0, 1e9, 0]
    for (let i = run.ci; i < course.candles.length; i++) {
      const c = course.candles[i]
      if (c.role !== 'road') continue
      const top = topOf(run, c) + 3
      if (c.x + c.w <= x) [lx, ly] = [c.x + c.w, top]
      else if (c.x <= x) return top
      else {
        ;[rx, ry] = [c.x, top]
        break
      }
    }
    if (lx < -1e8) return ry
    if (rx > 1e8) return ly
    const u = (x - lx) / (rx - lx)
    return ly + (ry - ly) * u - Math.min(46, (rx - lx) * 0.2) * Math.sin(u * Math.PI)
  }

  // ------------------------------------------------------------------- drawing

  draw(course: Course, run: Run, x: number, y: number, hud: boolean, idle: boolean) {
    const { g, dpr, w, h, s } = this
    if (!this.prints || !w) return
    this.runX = x
    const [jx, knocked] = this.jar()
    const jy = knocked + this.sag * s
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    this.backdrop.draw(g, course, this.prints, { w, h, s, dpr, camX: this.camX - jx / s, camY: this.camY, farY: this.farY, t: this.t, still: this.options.still, words: hud, rush: this.rush, speed: course.speed(x) })
    this.joy.behind(g, w, h, s, this.camX, this.t, this.options.still)
    const level = h * (w < h ? 0.6 : 0.64)
    // Closer in, but the runner stays where they were.
    const z = s * (1 + this.punch * 0.045)
    const [px, py] = [(x - this.camX) * s, level + (this.camY - y) * s]
    g.setTransform(z * dpr, 0, 0, z * dpr, (px - x * z + jx) * dpr, (py + y * z + jy) * dpr)
    const [l, r] = [this.camX - 40, this.camX + w / s + 40]
    const bottom = -this.camY + (h - level) / s
    this.low = bottom
    this.offs = []
    this.ready()
    this.tower.sky(g, this.prints, { l, r, t: -this.camY - level / s - 30, b: bottom + 30, x, y: -y }, this.t, this.options.still)

    for (const c of course.signs) if (c.x > l - 260 && c.x < r + 60) this.sign(c.x, -c.y + this.astray(course, c.x, 0, x), c.text, c.hint)
    this.line(course, l, r)
    this.smoulder(course, run, l)
    for (let i = this.first(course, run); i < course.candles.length && course.candles[i].x < r; i++) {
      const c = course.candles[i]
      if (c.x + c.w <= l || this.broke.has(c.id)) continue
      const by = this.astray(course, c.x, c.id, x) + this.dipped(c.id)
      if (c.role === 'road') this.offs.push({ l: c.x, r: c.x + c.w, top: c.top, by })
      const fell = this.sunk.get(c.id)
      if (fell !== undefined) this.falls(c, run, by, this.t - fell)
      else if (!by) this.candle(c, run, bottom)
      else {
        g.save()
        g.translate(0, by)
        this.candle(c, run, bottom + 200)
        g.restore()
      }
    }
    for (let i = Math.max(0, run.ri - 1); i < course.ropes.length && course.ropes[i].x < r; i++) this.hanger(course.ropes[i], run)
    this.tower.bang(g, this.t, this.options.still)
    this.fx.under(g, this.prints)
    this.fuse(run, x, y)
    this.cords(course, run, l, r)
    for (let i = Math.max(0, run.bi - 8); i < course.blocks.length && course.blocks[i].x < r + T.RUSH_MAX; i++) {
      const b = course.blocks[i]
      if (this.smashed.has(b.id)) continue
      if (b.rush) {
        const at = blockX(b, x)
        if (at < r && at + b.w > l - 60) this.rushing(course, run, b, at, x)
        continue
      }
      if (b.x + b.w <= l - 40 || b.x > r) continue
      this.moved(b.x + b.w / 2, b.y, () => this.block(b, x, course.speed(x)))
    }
    for (let i = Math.max(0, run.ii - 12); i < course.items.length && course.items[i].x < r; i++) this.moved(course.items[i].x, -1e9, () => this.item(course.items[i], run))
    const [hx, hy, along] = this.figure.hand()
    this.hold = { x, y: -y, hand: [hx, hy, along], spin: this.figure.pose.spin !== 0, px: s * dpr, road: at => 3 - this.floor(course, run, at), gone: this.gone !== null }
    this.gunplay.see(run, this.t, this.hold)
    this.gunplay.behind(g, this.prints, s * dpr)
    for (const s of run.shots) {
      if (s.kind === 'stick' && !this.options.still) this.fx.chip(...lit(s, false), -60 + Math.random() * 90, -60 - Math.random() * 90, 2.2, Math.random() < 0.5 ? INK.amber : INK.cream, 0.28, true)
      drawShot(g, this.prints, s, this.options.still, this.s * dpr, this.gunplay.bore)
    }
    for (const f of this.flying) this.tumbling(f)
    this.roof(course, l, r)
    if (this.cat) this.deadCat()
    this.drops.draw(g, this.treats!, this.bite * 1.12, this.t, this.options.still)
    this.joy.trails(g, this.figure, x, y, this.options.still)
    this.edge()
    if (this.gone) this.blast()
    else this.runner(run, run.mode === 'climb' ? x - 17 : x, y - (run.mode === 'run' || run.mode === 'slide' ? this.dipped(run.ground) : 0), idle)
    this.joy.shot(g, this.treats!, x, y, this.t)
    this.fx.over(g, this.prints, this.big)

    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    this.scorched()
    if (hud) {
      this.hud(run)
      if (!this.gone) this.button(run)
    }
  }

  /** What comes the other way: it waits, then it goes. */
  private rushing(course: Course, run: Run, b: Block, at: number, x: number) {
    const { g, t, fx } = this
    const p = this.prints!
    const { still } = this.options
    const v = course.speed(x)
    const until = (b.x - x - b.rush!.from) / v
    if (b.skin === 'plane') {
      if (this.broken.has(b.id)) {
        // It has met somebody's head.
        this.smashed.add(b.id)
        return this.leave(trod(p, 'plane', at, b.y, b.h, v))
      }
      return plane(g, p, at, -b.y - b.h / 2, t, still, until)
    }
    // Far off it follows the road, and behind the runner again. Close by it is where the rules say.
    const far = Math.min(1, Math.max(0, (at - x - 130) / 200, (x - at - 60) / 90))
    const y = b.y + (this.roadAt(course, run, at + b.w / 2) - b.y) * far
    const stage = this.woken.get(b.id) ?? -1
    if (until > 0) {
      const now = until > 0.86 ? 0 : until > 0.56 ? 1 : 2
      if (now !== stage) {
        this.woken.set(b.id, now)
        // It breathes out, hard.
        if (now) fx.smoke(at - 8, -y - (now === 1 ? 30 : 84), now + 1, 7 + now * 2, [INK.cream, INK.grey])
      }
      return bearWaits(g, p, at, -y, until, t, still)
    }
    // Six drawings to a stride. What it stands on feels two of them.
    const stride = (b.x - at) / 92 + (still ? 0 : t * 1.1)
    const cel = Math.floor((stride - Math.floor(stride)) * 6)
    if (cel + 10 !== stage) {
      this.woken.set(b.id, cel + 10)
      if (stage < 10) {
        // Down on all fours.
        fx.ring(at + 20, -y, 100, INK.cream, 0.22, 0.34, 4)
        fx.dust(at + 8, -y, 9, INK.cream)
        this.kickCam(4)
      } else if (cel === 1 || cel === 4) {
        const foot = at + (cel === 1 ? 14 : 46)
        if (!still) for (let i = 0; i < 4; i++) fx.chip(foot + 14, -y - 2, 90 + Math.random() * 200, -70 - Math.random() * 150, 3.4 + Math.random() * 4, i % 2 ? INK.violet : INK.cream, 0.36)
        if (cel === 4) fx.smoke(foot + 24, -y - 3, 2, 10, [INK.grey, INK.far3])
        if (Math.abs(at - x) < 420) this.kickCam(1.6)
      }
    }
    const meets = (at - x) / (v * (1 + b.rush!.k))
    bear(g, p, at, -y, stride, meets < 0.36 && meets > -0.06)
  }

  /** What is left of something, on its way out. */
  private tumbling(f: Piece) {
    drawPiece(this.g, this.prints!, f, this.options.still)
  }

  /** How far the candle just landed on has sunk under the weight, and those beside it after it. */
  private dipped(id: number): number {
    if (this.options.still) return 0
    let by = 0
    for (const { at, gives } of this.thumps) {
      const give = gives.get(id)
      const age = give ? this.t - at - give[1] : -1
      if (age > 0 && age < 0.6) by += give![0] * Math.sin(Math.min(Math.PI * 3, age * 24)) * Math.exp(-age * 8)
    }
    return by
  }

  /**
   * The chart is still being drawn at its far end: what comes in at the edge of
   * a wide screen rises into place, and in a volatile stretch the candles jump
   * about. Either way they stand still well before the runner gets there.
   */
  private astray(course: Course, at: number, id: number, x: number): number {
    if (this.options.still) return 0
    const wide = this.w / this.s
    const edge = this.camX + wide - at
    let by = wide > 800 && edge < 150 ? 110 * (1 - Math.max(0, edge) / 150) ** 2 : 0
    if (!id) return by
    const ahead = (at - x) / this.speedNow
    if (ahead > SETTLED_S && this.volatile(course, at)) {
      // It jumps from one price to another, and hangs there: seven times a second, no two together.
      const beat = this.t * 7 + Road.hash(id) * 9
      const n = Math.floor(beat)
      const to = Road.hash(id * 1.7 + n) - 0.5
      const from = Road.hash(id * 1.7 + n - 1) - 0.5
      const k = Math.min(1, (ahead - SETTLED_S) / 0.22)
      by += (from + (to - from) * Road.over(Math.min(1, (beat - n) * 2.6))) * 150 * k
      this.wild.set(id, to < from ? 1 : -1)
    } else if (this.wild.delete(id)) this.clunk.set(id, this.t)
    // The spark is under it: it shakes before it goes.
    const right = this.burning - at
    if (right > -70 && right < 30 && !this.gone) by += Math.floor(this.t * 22 + id) % 2 ? 1.5 : -0.6
    // It gives a little under every step.
    const step = this.stepped.id === id ? this.t - this.stepped.at : 1
    if (step < 0.3) by += 2.6 * Math.exp(-step * 12)
    return by
  }

  /** The road's own printing, made when the screen is, and never again in the middle of a run. */
  private ready() {
    const want = this.s * this.dpr
    if (!this.plates || Math.abs(this.plates.asked / want - 1) > 0.42) this.plates = new Road.Plates(want, this.font, this.dpr >= 2)
    this.plates.more()
    Object.assign(this.press, { g: this.g, p: this.plates, t: this.t, still: this.options.still })
  }

  private volatile(course: Course, x: number): boolean {
    const { phases } = course
    let i = phases.length - 1
    while (i > 0 && phases[i].x > x) i--
    return phases[i].id === 'chop'
  }

  /** Draws something where the candle under it is, rather than where it will be. */
  private moved(x: number, y: number, draw: () => void) {
    let by = 0
    for (const o of this.offs) if (o.by && o.l <= x && o.r + 7 > x) by = y > o.top + 70 ? 0 : o.by
    if (!by) return draw()
    this.g.save()
    this.g.translate(0, by)
    draw()
    this.g.restore()
  }

  private shadeOf = (c: Candle): Shade => (c.kind === 'red' || c.kind === 'tower' ? 'red' : c.kind === 'green' || c.kind === 'god' || this.joy.glad(c, this.t) ? 'mint' : 'violet')

  private candle(c: Candle, run: Run, bottom: number) {
    const { g, press, t } = this
    const { still } = this.options
    const { x, w, id } = c
    if (c.role === 'hang') return this.overhang(c)
    const look = this.lookOf(c)
    if (c.role === 'ledge') return this.ledge(c, look)
    const top = -topOf(run, c)
    const moved = -c.top - top
    const at = c.kind === 'solid' ? undefined : run.touched.find(([i]) => i === id)?.[1]
    const age = at === undefined ? -1 : run.t - at
    let deep = Math.min(-c.bottom - moved, bottom + 60)
    if (deep <= top) return
    if (c.kind === 'tower') return this.tower.draw(g, c, run, this.runX, this.speedNow, t, still)
    const mid = x + w / 2
    const bend = this.shaken(id)

    if (c.kind === 'god') {
      Road.wick(g, mid, deep, look.long, INK.mint, bend)
      const y = Road.pillar(press, x, top, w, deep, id, age)
      Road.edge(g, x, y, w, age < 0 ? look : null)
    } else if (c.kind === 'spring') {
      const y = Road.coil(press, x, top, w, deep, age)
      if (age >= 0) return
      // Whatever happened to it happened a while ago.
      g.save()
      g.translate(mid, y - 11)
      g.scale(1.25, 1.25)
      this.catShape(INK.cream)
      g.restore()
      if (!still) for (const k of [1, 2.2]) g.fillRect(mid + Math.sin(t * 3 * k + k) * 22, y - 40 + Math.cos(t * 5.3 * k) * 9, 2.4, 2.4)
    } else if (c.kind === 'rug') {
      Road.crate(press, x, top, w, Road.rows(deep - top))
      Road.rugOver(press, x, age > 0 ? -c.top : top, w, id, age - 0.03)
    } else if (c.kind === 'red') {
      const away = (x - this.runX) / this.speedNow
      Road.dynamite(press, x, top, w, Road.rows(deep - top), id, look.long, still ? 9 : away, age < 0 ? -1 : age / 0.3, c.label)
      Road.edge(g, x, top, w, look)
      if (age >= 0 && !still && !this.hissed.has(id)) {
        this.hissed.add(id)
        // It hisses out of both ends of the edge.
        for (const side of [-1, 1]) for (let i = 0; i < 6; i++) this.fx.chip(mid + side * (w / 2), top + 9, side * (120 + i * 46), -20 - i * 17, 2.6, i % 2 ? INK.amber : INK.cream, 0.24 + i * 0.03, true)
      }
    } else if (c.kind === 'green') {
      // The foot comes after the head, so it stretches as it goes.
      const lag = age < 0 || still ? 0 : moved - c.lift * (1 - (1 - Math.min(1, Math.max(0, age - 0.06) / 0.32)) ** 2)
      deep = Math.min(deep + lag, bottom + 60)
      Road.wick(g, mid, deep, look.long, INK.mint, bend + lag * 0.3)
      Road.rising(press, x, top, w, Road.rows(deep - top), id, age < 0 ? -1 : age / 0.34, lag)
      Road.edge(g, x, top, w, look)
    } else this.solid(c, look, deep, bend)
    if (x < this.runX) this.scuffs(id, top)
  }

  /** Most of the road. */
  private solid(c: Candle, look: Road.Look, deep: number, bend: number) {
    const { g, press, t } = this
    const { x, w, id } = c
    const mid = x + w / 2
    const up = this.raised.get(id)
    if (up) {
      const y = -(c.top + (up.top - c.top) * Road.over(Math.min(1, (t - up.at) / 0.26), 1.1))
      Road.wick(g, mid, y - 44, 46, INK.mint)
      Road.wick(g, mid, deep, look.long, INK.mint)
      Road.body(press, 'mint', x, y, w, Road.rows(deep - y), id)
      return Road.edge(g, x, y, w, look)
    }
    const y = -c.top
    const h = Road.rows(deep - y)
    const wild = this.wild.get(id)
    if (wild) {
      // Up or down, it has not made up its mind.
      const beat = Math.floor(t * 9)
      const as = wild > 0 ? 'mint' : 'red'
      Road.wick(g, mid, y - 14 - Road.hash(id + beat) * 60, 16 + Road.hash(id + beat) * 60, INK[as])
      Road.wick(g, mid, y + h, 20 + Road.hash(id + beat * 1.3) * 110, INK[as])
      Road.body(press, as, x, y, w, h, id)
      return Road.edge(g, x, y, w, look)
    }
    if (this.joy.glad(c, t)) {
      Road.wick(g, mid, y + h, look.long, INK.mint, bend)
      return Road.leaf(press, x, y, w, h, id), Road.edge(g, x, y, w, look)
    }
    const nervous = this.phase === 'chop' && !this.options.still
    Road.wick(g, mid, y + h, nervous ? look.long * (0.4 + Road.hash(id + Math.floor(t * 8 + id * 0.3)) * 1.9) : look.long, INK.violet, bend)
    if (c.label || c.top - c.bottom > 280) Road.wall(press, x, y, w, h, id, c.label)
    else Road.plain(press, x, y, w, h, id)
    // Just come to rest: it lands with a clack.
    const since = t - (this.clunk.get(id) ?? -9)
    if (since < 0.16) {
      g.fillStyle = INK.cream
      g.fillRect(x - 3, y, w + 6, since < 0.08 ? 10 : 7)
      for (const side of [-1, 1]) g.fillRect(mid + side * (w / 2 + 4) - (side < 0 ? 12 : 0), y - 9, 12, 2.6)
    }
    Road.edge(g, x, y, w, look)
  }

  /** How a candle sits among the others, worked out the first time it is seen. */
  private lookOf(c: Candle): Road.Look {
    let look = this.looks.get(c.id)
    if (look) return look
    const { candles } = this.near!
    // The course grows at the far end, and that is where new ones come from.
    const i = candles.lastIndexOf(c)
    const beside = (way: 1 | -1) => {
      for (let k = i + way, n = 0; candles[k] && n < 30; k += way, n++) if (candles[k].role === c.role) return candles[k]
    }
    const [a, b] = [beside(-1), beside(1)]
    look = {
      l: !a || c.x - a.x - a.w > 14 || c.top - a.top > 40,
      r: !b || b.x - c.x - c.w > 14 || c.top - b.top > 40,
      slip: (Road.hash(c.id + 0.9) - 0.5) * 2.6,
      long: 24 + Road.hash(c.id) * 54,
      first: !a || a.above !== c.above,
    }
    if (this.looks.size > 600) this.looks.clear()
    this.looks.set(c.id, look)
    return look
  }

  /** How far the wick under a candle swings, after something landed near it. */
  private shaken(id: number): number {
    let bend = 0
    for (const { at, gives } of this.thumps) {
      const give = gives.get(id)
      const age = give ? this.t - at - give[1] : -1
      if (age > 0 && age < 1.1) bend += give![0] * 2.4 * Math.sin(age * 27) * Math.exp(-age * 4)
    }
    return bend
  }

  /** What feet have done to an edge: a nick for a step, a groove for a slide, a star of cracks for a landing. They close up again. */
  private scuffs(id: number, y: number) {
    const { g, t } = this
    for (const m of this.marks) {
      if (m.id !== id) continue
      const k = m.k * (1 - ((t - m.at) / 2.6) ** 2)
      if (k < 0.1) continue
      g.fillStyle = INK.paper
      if (m.how === 'slide') {
        g.fillRect(m.x, y + 2.4, m.to - m.x, 1.7 * k)
        g.fillRect(m.x + 6, y + 7.4, (m.to - m.x) * 0.8 * k, 1.6)
      } else if (m.how === 'step') {
        g.fillRect(m.x - 4 * k, y + 3, 8 * k, 1.6)
        g.fillRect(m.x - 2.4 * k, y + 6.4, 4.8 * k, 3 * k)
      } else {
        g.beginPath()
        for (let i = 0; i < 7; i++) {
          const a = Math.PI * (0.06 + (0.88 * i) / 6)
          const long = (i % 2 ? 15 : 27) * k * (0.8 + Road.hash(m.x + i) * 0.4)
          const [cx, cy] = [m.x + Math.cos(a) * 5, y + 5 + Math.sin(a) * 2]
          g.moveTo(cx - Math.sin(a) * 1.9 * k, cy + Math.cos(a) * 1.9 * k)
          g.lineTo(m.x + Math.cos(a) * long * 1.25, y + 5 + Math.sin(a) * long)
          g.lineTo(cx + Math.sin(a) * 1.9 * k, cy - Math.cos(a) * 1.9 * k)
        }
        g.rect(m.x - 7 * k, y + 3.2, 14 * k, 1.6)
        g.fill()
      }
    }
  }

  /** The spark has been under it. It shakes and cracks, then comes apart: the foot goes first, the head last. */
  private falls(c: Candle, run: Run, by: number, since: number) {
    const { g, fx, t } = this
    const { x, w, id } = c
    const up = this.raised.get(id)
    const top = (up ? -up.top : -topOf(run, c)) + by
    const h = Math.max(30, Math.min(-c.bottom - c.top - top + by, this.low + 80) - top)
    const wait = 0.07 + Road.hash(id) * 0.08
    if (since < wait) {
      const k = since / wait
      g.save()
      g.translate(Math.floor(t * 24) % 2 ? 1.8 : -1.8, k * 6)
      this.candle(c, run, this.low + 200)
      if (c.role === 'road') this.cracks(x, top - by, w, h, k, id)
      g.restore()
      return
    }
    const age = since - wait
    if (age > 1) {
      this.broke.add(id)
      return
    }
    const as: Road.Body | null = up || c.kind === 'green' || c.kind === 'god' ? 'mint' : c.kind === 'rug' ? null : c.kind === 'red' ? 'red' : c.above ? 'amber' : 'violet'
    if (!this.apart.has(id)) {
      this.apart.add(id)
      for (let i = 0; i < 5; i++) fx.chip(x + w * Road.hash(id + i), top + 8, 60 + Math.random() * 190, -90 - Math.random() * 150, 4 + Math.random() * 6, i % 3 ? INK[as ?? 'cream'] : INK.cream, 0.6 + Math.random() * 0.4)
    }
    const n = c.role === 'ledge' ? 1 : Math.max(2, Math.min(5, Math.round(h / 84)))
    const part = h / n
    for (let i = 0; i < n; i++) {
      const b = Math.max(0, age - (n - 1 - i) * 0.05)
      const at = top + (i + 0.5) * part + 1500 * b * b
      // Gone below the screen.
      if (at > this.low + part + 40) continue
      g.save()
      g.translate(x + w / 2 + (24 + Road.hash(id + i * 1.9) * 90) * b, at)
      g.rotate((Road.hash(id * 3.1 + i) - 0.36) * b * 3.4)
      if (i === n - 1 && c.role === 'road') Road.wick(g, 0, part / 2 - 4, 40, INK[as ?? 'violet'])
      Road.lump(this.press, as, -w / 2, -part / 2, w, part, id + i, i === 0, i === n - 1)
      g.restore()
    }
  }

  /**
   * What the road goes down in: smoke, lit red by the spark, rolling along right
   * behind it and filling the hole. It is drawn before the candles, and never
   * gets ahead of the spark, so it hides nothing.
   */
  private smoulder(course: Course, run: Run, l: number) {
    if (this.options.still || this.gone || this.burning < l - 60 || run.mode === 'fly') return
    const { g, t } = this
    const p = this.plates!
    const y = -this.floor(course, run, Math.max(this.burning, course.candles[run.ci].x + 4))
    const each = 64
    const front = this.burning - 52
    // The clumps stay where they are and swell as the spark leaves them behind; eight drawings a second. The newest is in front, and lit.
    const beat = Math.floor(t * 8)
    const newest = Math.floor(front / each)
    for (let i = Math.max(newest - 6, Math.floor((l - 80) / each)); i <= newest; i++)
      for (let row = 2; row >= 0; row--) {
        const old = (front - i * each) / 190
        const n = i * 3 + row
        const r = (44 + Math.min(1, old * 1.5) * 26 * (0.3 + Road.hash(n * 0.7))) * (0.95 + Road.hash(n * 1.3 + beat) * 0.1)
        const x = i * each + Road.hash(n) * 26 - 13
        if (x + r > l + 40) p.puff(g, x, y + 44 + row * 62 - old * 34 * Road.hash(i * 1.9) + Road.hash(n + 0.4) * 20, r, i > newest - 1 ? 0 : 1 + ((i + row) % 2))
      }
  }

  /** Cracks running down from where it was trodden on. */
  private cracks(x: number, y: number, w: number, h: number, k: number, seed: number) {
    Road.splits(this.g, x, y, w, h, k, seed, null)
  }

  /** A second storey. The one that takes a clean kick to reach hangs from the sky, and says who may come up. */
  private ledge(c: Candle, look: Road.Look) {
    const { g, press } = this
    const [y, h] = [-c.top, c.top - c.bottom]
    if (c.above) {
      const sky = -this.camY - (this.h / this.s) * 0.9
      const beat = this.options.still ? 0 : Math.floor(this.t * 6)
      g.fillStyle = INK.cream
      for (const [on, at] of [[look.l, 10], [look.r, c.w - 12]] as const) if (on && y > sky) g.fillRect(c.x + at, sky, 2.6, y - sky)
      // Ticks round the near end of it, as round anything that is good to touch.
      if (look.l) for (let i = 0; i < 5; i++) {
        g.save()
        g.translate(c.x - 4, y + h / 2)
        g.rotate(Math.PI + (i - 2) * 0.42)
        g.fillRect(27, -1.7, (i + beat) % 3 ? 9 : 17, 3.4)
        g.restore()
      }
    }
    Road.plank(press, c.x, y, c.w, h, c.id, look, !!c.above)
    const mid = c.x + (c.w - 12) / 2
    if (c.above && look.first) this.prints!.put(g, 'WHITELIST', mid - 5, y + 23, Math.min(17, c.w / 8), INK.paper)
    else if (c.above) {
      g.fillStyle = INK.paper
      g.beginPath()
      for (const dx of [-14, 0, 14]) {
        g.moveTo(mid + dx - 5, y + 19)
        g.lineTo(mid + dx, y + 12)
        g.lineTo(mid + dx + 5, y + 19)
        g.lineTo(mid + dx, y + 26)
      }
      g.fill()
    }
    if (c.x < this.runX) this.scuffs(c.id, y)
  }

  /** A candle hanging down in front of a wall: something to kick off, marked where feet go. */
  private overhang(c: Candle) {
    const { g } = this
    const y = -c.bottom
    Road.wick(g, c.x + c.w / 2, y, 34, INK.violet)
    this.hanging(c.x, c.w, y)
    g.fillStyle = INK.cream
    for (let i = 0; i < 12; i++) g.fillRect(c.x + c.w - 9 - (i % 2) * 5, y - 30 - i * 26.4, 9 + (i % 2) * 5, 2.6)
  }

  /** A candle hanging from above the screen. */
  private hanging(x: number, w: number, y: number) {
    const { g } = this
    const top = -this.camY - (this.h / this.s) * 0.9
    if (y <= top || !this.plates) return
    const h = Road.rows(y - top)
    Road.body(this.press, 'violet', x, y - h, w, h, Math.round(x))
    g.fillStyle = INK.cream
    g.fillRect(x, y - 3, w, 3)
    g.fillRect(x + 6, y - 90, 2.2, 52)
    g.fillRect(x + 6, y - 32, 2.2, 16)
  }

  /** A braided cord, straight up and down: cream strands, red where they turn under. */
  private cord(x: number, from: number, to: number, w: number) {
    this.plates?.cord(this.g, x, from, to, w)
  }

  /** A fuse to swing on, and the stick it is wired to. It has some weight: it lags, it whips, and the stick feels it. */
  private hanger(r: Rope, run: Run) {
    const { g, t } = this
    const p = this.plates
    if (!p) return
    const { still } = this.options
    const y = -r.y
    const held = run.mode === 'swing' && run.rope === r.id
    const since = run.t - run.since
    const left = !held && run.lastRope === r.id
    const turn = (1.12 * this.speedNow) / (Math.max(60, run.ropeR) * T.SWING_ARC)
    /** Which way it leaned `ago` seconds ago: further down the cord it is always a little earlier. */
    const lean = (ago: number) =>
      held ? T.SWING_ARC * Math.sin(Math.min(Math.PI / 2, turn * Math.max(0, since - ago)))
      : still ? 0
      : left ? Math.cos(Math.max(0, since - ago) * 5) * 0.95 * Math.exp(-Math.max(0, since - ago) * 1.2)
      : Math.sin((t - ago * 2) * 1.6 + r.x) * 0.05
    const angle = held ? swingAt(run, this.speedNow).angle : lean(0)
    const yank = held && !still ? 11 * Math.exp(-since * 8) * Math.cos(since * 24) : 0

    // The stick, on a cord out of the sky.
    const [w, h] = [46, 150]
    const sky = -this.camY - (this.h / this.s) * 0.9
    if (y - h > sky) p.cord(g, r.x, sky, y - h - 6, 6)
    g.save()
    g.translate(r.x, y - h + yank)
    if (!still) g.rotate(-angle * 0.09)
    g.fillStyle = INK.paper
    g.fillRect(-9, -11, 18, 13)
    g.fillStyle = INK.cream
    g.fillRect(-6.4, -8.4, 12.8, 10)
    Road.body(this.press, 'red', -w / 2, 0, w, h, r.id)
    g.fillStyle = INK.cream
    g.fillRect(-w / 2 + 6, 10, 2.8, h - 22)
    for (const by of [18, h - 32]) {
      g.fillStyle = INK.paper
      g.fillRect(-w / 2 - 4, by - 2, w + 8, 15)
      p.band(g, 'red', -w / 2 - 2, by, w + 4, 11)
    }
    g.fillStyle = INK.cream
    g.fillRect(-w / 2, 0, w, 3.4)
    g.restore()

    // The cord, a length at a time. Down to the hands it is as straight as the rules have it.
    const long = held ? Math.max(r.len, run.ropeR + 4) : r.len
    const taut = held ? run.ropeR : 0
    const n = 7
    let [x0, y0, done] = [r.x, y + yank * 0.4, 0]
    let last = angle
    for (let i = 0; i < n; i++) {
      const part = held ? (i < 3 ? taut / 3 : (long - taut) / (n - 3)) : long / n
      if (part < 0.5) continue
      last = held && i < 3 ? angle : lean(held ? (i - 2) * 0.05 : i * (left ? 0.05 : 0.09))
      g.save()
      g.translate(x0, y0)
      g.rotate(-last)
      p.cord(g, 0, -0.6, part + 0.6, 12, done)
      g.restore()
      x0 += Math.sin(last) * part
      y0 += Math.cos(last) * part
      done += part
    }
    // A knot at the end of it, and what is left of the strands.
    g.save()
    g.translate(x0, y0)
    g.rotate(-last * 1.15)
    const flop = still ? 0 : (lean(0.05) - lean(0.16)) * 1.6
    for (const [fat, inkA, inkB] of [[6.4, INK.paper, INK.paper], [3, INK.cream, INK.red]] as const) {
      g.lineWidth = fat
      g.lineCap = 'round'
      for (let i = 0; i < 5; i++) {
        g.strokeStyle = i % 2 ? inkB : inkA
        g.beginPath()
        g.moveTo((i - 2) * 1.6, 5)
        g.quadraticCurveTo((i - 2) * 3.4, 13, (i - 2) * 4.2 - flop * 26, 22 - Math.abs(i - 2) * 1.6)
        g.stroke()
      }
    }
    g.lineCap = 'butt'
    for (const [grow, ink] of [[2.6, INK.paper], [0, INK.cream]] as const) {
      g.fillStyle = ink
      g.beginPath()
      g.ellipse(0, -1, 9 + grow, 6.4 + grow, -0.3, 0, 7)
      g.fill()
    }
    g.fillStyle = INK.red
    g.beginPath()
    g.ellipse(2.6, 1.8, 5.6, 2.4, -0.4, 0, 7)
    g.fill()
    // Ticks: this is something to get hold of.
    if (!held && !left) {
      g.fillStyle = INK.cream
      const beat = still ? 0 : Math.floor(t * 5)
      for (let i = 0; i < 6; i++) {
        g.save()
        g.rotate(-0.95 + i * 0.38 + Math.PI)
        g.fillRect(-1.3, 20 - 48, 2.6, (i + beat) % 2 ? 6 : 10)
        g.restore()
      }
    }
    g.restore()
  }
  private speedNow = T.SPEED_MIN

  private block(b: Block, x: number, v: number) {
    const { g, t } = this
    const p = this.prints!
    const { still } = this.options
    const hit = this.broken.get(b.id)
    if (hit !== undefined && b.kind !== 'high') {
      // Run into: it goes over, once.
      this.smashed.add(b.id)
      if (b.skin === 'keg') this.wreck({ type: 'smash', skin: 'keg', by: 'stick', id: b.id, x: b.x, y: b.y, w: b.w, h: b.h, close: true, chain: 0 })
      else if (b.skin === 'orders') this.leave(...wreckage(p, { skin: 'orders', by: 'pistol', x: b.x, y: b.y, w: b.w, h: b.h }, v))
      else this.leave(knocked(p, b, v))
      return
    }
    const base = -b.y
    const away = (b.x - x) / v
    const mid = b.x + b.w / 2
    // Whoever puts a head into something that hangs sets it swinging. Somebody going by underneath only stirs it.
    const past = (x - b.x - b.w) / v
    const stir = still ? 0 : hit !== undefined ? Math.sin((t - hit) * 19) * 0.16 * Math.exp((hit - t) * 3) : past > 0 ? Math.sin(past * 13) * 0.07 * Math.exp(-past * 3) : Math.sin(t * 1.5 + b.id) * 0.016
    if (b.skin === 'orders') orders(g, p, b.x, base, b.w, b.h, b.id, t, away, still)
    else if (b.skin === 'trap') this.trap(b, x)
    else if (b.skin === 'keg') {
      g.save()
      g.translate(b.x, base)
      keg(g, p, t, b.id % 19, away, this.hot.id === b.id ? this.hot.k : 0, still)
      g.restore()
    } else if (b.skin === 'stop') this.stopSign(b, stir, away)
    else if (b.skin === 'sandwich') this.sandwich(b, x, v)
    else if (b.skin === 'resistance') {
      g.save()
      g.translate(b.x, base)
      bar(g, p, b.w, stir * 0.8)
      g.restore()
    } else if (b.skin === 'strike') this.strike(b, x, v)
    else if (b.kind === 'high') {
      // The lower wick of a candle hanging overhead, or of whatever else hangs there.
      let long = b.h
      if (b.h > 100) {
        long = 128
        this.hanging(mid - 26, 52, base - long)
      } else for (const roof of this.near?.roofs ?? []) if (roof.x0 < b.x && roof.x1 > b.x) long = Math.max(long, roofAt(this.near!, Math.max(roof.x0, Math.min(roof.x1, x))) - b.y)
      g.save()
      g.translate(mid, base)
      dangle(g, p, Math.min(16, Math.round(b.w)), long, stir)
      g.restore()
    } else stands(g, p, b, t, away, still)
  }

  /** It is meant for bears. It shuts behind anybody who gets over it. */
  private trap(b: Block, x: number) {
    const { g, t, fx } = this
    let at = this.shut.get(b.id)
    if (at === undefined && x > b.x + b.w * 0.6) {
      this.shut.set(b.id, (at = t))
      fx.ring(b.x + b.w / 2, -b.y - 16, 48, INK.cream, 1, 0.26, 3)
      fx.dust(b.x + b.w / 2, -b.y, 5, INK.cream)
      this.kickCam(2.5)
    }
    g.save()
    g.translate(b.x, -b.y)
    trap(g, this.prints!, t, (b.x - x) / this.speedNow, at === undefined ? 0 : Math.min(1, 0.45 + (t - at) / 0.09), this.options.still)
    g.restore()
  }

  /** It turns on its chain for all to see. When somebody is near it only faces them. */
  private stopSign(b: Block, stir: number, away: number) {
    const { g, t } = this
    const u = (t * 0.45 + b.id * 0.31) % 1
    const face = this.options.still || away < 1.1 || u > 0.2 ? 1 : [0.7, 0.16, -0.5, -1, -0.5, 0.16, 0.7][Math.floor((u / 0.2) * 7)]
    g.save()
    g.translate(b.x + b.w / 2, -b.y - b.h / 2)
    stop(g, this.prints!, stir * 0.5, face)
    g.restore()
  }

  /** Two slices, and a gap in the middle the size of somebody sliding. It draws back for a bite, and bites too late. */
  private sandwich(b: Block, x: number, v: number) {
    const { g, t, fx } = this
    const { still } = this.options
    const w = sandwichW(b.w)
    const [away, past] = [(b.x - x) / v, (x - b.x - b.w) / v]
    let at = this.shut.get(b.id)
    if (at === undefined && past > 0.03) {
      this.shut.set(b.id, (at = t))
      this.kickCam(4)
      fx.scraps(b.x + b.w / 2, -b.y + 24, 6, [INK.cream, INK.mint, INK.red], 190)
      fx.ring(b.x + b.w / 2, -b.y + 30, w * 0.9, INK.cream, 0.24, 0.3, 3.4)
    }
    let [drop, squash] = [0, 0]
    if (at !== undefined) {
      const age = t - at
      drop = age < 0.045 ? 12 : age < 0.5 ? 25 : 25 * Math.max(0, 1 - (age - 0.5) / 0.3)
      squash = still ? 0 : age < 0.045 ? -0.6 : age < 0.1 ? 1 : age < 0.15 ? -0.4 : age < 0.2 ? 0.3 : 0
    } else if (still) drop = 0
    else if (away < 0.72 && away > 0.24) {
      // Up, a held breath, and down again in time to be in the way.
      drop = away > 0.66 ? -12 : away > 0.36 ? -26 - (Math.floor(t * 12) % 2) * 2 : -26 * ((away - 0.24) / 0.12) ** 2
      squash = away > 0.36 ? -0.4 : 0.2
    } else if (away >= 0.72) drop = -[0, 3, 5, 3, 0, 0][Math.floor(t * 8 + b.id) % 6]
    g.save()
    g.translate(b.x + b.w / 2 - w / 2, -b.y)
    sandwich(g, this.prints!, w, 33, drop, squash)
    g.restore()
  }

  /** A wick that isn't there until it is: the place marked, a count, then the stab. */
  private strike(b: Block, x: number, v: number) {
    const { g, t } = this
    const { still } = this.options
    const away = (b.x - x) / v
    const mid = b.x + b.w / 2
    const low = b.kind === 'low'
    const half = b.w / 2 + 3
    // Out of the road, or out of the sky. `up` points from where it comes from to where it goes.
    const up = low ? -1 : 1
    const [from, to] = low ? [-b.y, -b.y - b.h] : [-b.y - 900, -b.y]
    if (away > 0.62) {
      warning(g, mid, -b.y, up, away > 1.15 ? 1 : away > 0.85 ? 2 : 3, still ? 1 : Math.floor(t * 10))
      return
    }
    if (!this.struck.has(b.id)) {
      this.struck.set(b.id, t)
      this.kickCam(5)
      this.fx.scraps(mid, low ? from : to, 8, low ? [INK.violet, INK.cream, INK.red] : [INK.cream, INK.red], 240)
      this.fx.ring(mid, -b.y - (low ? 0 : 33), 74, INK.red, 0.3, 0.3, 4)
    }
    const age = t - this.struck.get(b.id)!
    const k = Math.min(1, age / 0.06)
    // It goes in so hard that it is still shaking.
    const shake = still ? 0 : Math.sin(age * 95) * 5 * Math.exp(-age * 9)
    g.save()
    g.translate(mid, from)
    g.transform(1, 0, shake / (low ? 48 : 500), 1, 0, 0)
    if (k < 1 && !still) {
      // One smear, twice as fat.
      g.fillStyle = INK.cream
      g.fillRect(-half * 0.8, Math.min(0, (to - from) * k), half * 1.6, Math.abs((to - from) * k))
    }
    spike(g, 0, half, 0, (to - from) * k)
    g.restore()
  }

  // Everything good: solami, airdrops, euphoria and the great stick.
  private readonly joy = new Euphoria()
  private readonly drops = new Drops()
  private readonly tower = new Tower(this.flame)
  /** What there is to say once the runner is up there, and when. */
  private tell: { at: number; text: string } | null = null

  private noJoy() {
    this.joy.clear()
    this.drops.clear()
    this.tower.clear()
    this.tell = null
  }

  /** How much larger than life a slice is drawn: on a phone they would be too small to be anything. */
  private get bite(): number {
    return 1 + (this.big - 1) * 0.55
  }

  /** The good things that happen, and one that ends. */
  private treat(e: GameEvent) {
    const { fx, t } = this
    if (e.type === 'item' && e.kind === 'airdrop') {
      const it = this.near?.items.find(i => i.id === e.id)
      this.drops.open(it?.pack ?? -1, e.x, -e.y, t)
      fx.pop('AIRDROP', POWER_WORDS.airdrop[1], e.x + 130, -e.y - 112, INK.mint, 28)
      fx.bang(e.x, -e.y, 74, [INK.cream, INK.mint])
      fx.scraps(e.x, -e.y, 14, [INK.mint, INK.cream], 420)
      this.punch = 0.8
      this.kickCam(6)
    } else if (e.type === 'item' && e.kind === 'euphoria') {
      this.joy.start(e.x, t)
      fx.pop('EUPHORIA', POWER_WORDS.euphoria[1], e.x + 110, -e.y - 92, INK.mint, 34)
      fx.ring(e.x, -e.y, 460, INK.mint, 1, 0.6, 9)
      fx.ring(e.x, -e.y, 250, INK.cream, 1, 0.45, 5)
      this.punch = 1
      this.kickCam(7)
    } else if (e.type === 'sober') {
      this.joy.stop(e.x, t)
      fx.pop('SOBER', 'that was the top', e.x + 60, -e.y - 96, INK.cream, 28)
      this.figure.jolt(0.5)
      this.kickCam(5)
      this.slip = 0
    } else if (e.type === 'climb') {
      fx.dust(e.x, -e.y, 8, INK.cream)
      this.kickCam(4)
    } else if (e.type === 'wicked') {
      const c = this.near?.candles.find(k => k.kind === 'tower' && k.x <= e.x + 40 && k.x + k.w > e.x)
      if (!c) return
      this.tower.blow(c, t)
      const mid = c.x + c.w / 2
      fx.shatter(c.x, -c.top, c.w, c.top - c.bottom, 'red', 900, mid - 30, -c.top + 200)
      fx.scraps(mid, -c.top, 34, [INK.cream, INK.red, INK.cream, INK.violet], 760)
      fx.smoke(mid, -c.top + 120, 12, 70, [INK.violet, INK.far3, INK.violetDeep, INK.far3])
      this.figure.leap(1.5)
      this.kickCam(18)
      this.punch = 1.3
      this.tell = { at: t + 0.5, text: `+${e.points.toLocaleString('en-US')}` }
    }
  }

  /** Every frame, before it is drawn. */
  private glee(course: Course, run: Run, x: number, y: number, dt: number) {
    if (this.prints) this.tower.prepare(this.prints)
    this.joy.update(run, x, y, course.speed(x), this.camX + this.w / this.s, this.t, dt)
    if (this.tell && this.t > this.tell.at) {
      this.fx.pop(this.tell.text, this.options.touch ? 'tap to flip' : 'press jump to flip', x + course.speed(x) * 0.55 + 60, -y - 250, INK.cream, 30)
      this.tell = null
    }
    // Sparks off the big fuse, which is up when the runner is.
    if (run.mode === 'climb' && !this.options.still) this.fx.chip(x + 9, -y + 4, -90 - Math.random() * 120, 40 + Math.random() * 60, 3 + Math.random() * 3, INK.cream, 0.3)
  }

  private item(it: Item, run: Run) {
    const { g, t, bite } = this
    const { still } = this.options
    const treats = this.treats!
    const got = this.taken.get(it.id)
    if (got !== undefined || !there(run, it)) {
      if (got !== undefined && !still && (it.kind === 'dot' || it.kind === 'bar')) this.homeward(it, t - got, run.high > 0)
      return
    }
    let [x, y, k] = [it.x, -itemY(it, this.runX), 1]
    // Out of the crate, and up, before it rains.
    const thrown = it.pack !== undefined && it.kind !== 'airdrop' && !still ? this.drops.thrown(it.pack, it.id, x, y, t) : null
    if (thrown) ({ x, y, k } = thrown)
    if (k <= 0) return
    if (it.kind === 'dot') return treats.slice(g, x, y, still ? 1 : Math.sin(t * 3.4 + it.x * 0.02), run.high > 0, bite * k)
    const bob = still ? 0 : Math.sin(t * 3.4 + it.x) * 3
    if (it.kind === 'bar') return treats.whole(g, x, y + bob, still ? 0 : Math.sin(t * 2.6 + it.x) * 0.14, bite * k)
    if (it.kind === 'airdrop') {
      g.save()
      g.translate(x, y)
      g.scale(bite * 1.12, bite * 1.12)
      g.rotate(still ? 0 : Math.sin(t * 1.9 + it.x) * 0.07)
      treats.canopy(g, -58, still ? 0 : Math.sin(t * 2.2 + it.x) * 0.1)
      treats.crate(g)
      g.restore()
      return
    }
    const big = it.kind === 'euphoria'
    g.save()
    g.translate(x, y + bob)
    g.scale(k, k)
    if (it.drop) {
      // Red would say danger: presents of every kind come down on green.
      g.save()
      g.scale(0.76, 0.76)
      treats.canopy(g, -66, still ? 0 : Math.sin(t * 2.2 + it.x) * 0.12)
      g.restore()
    }
    // Cream ticks round it: good to touch. The stop loss has none.
    const beat = still ? 0 : Math.floor(t * 8)
    g.fillStyle = big ? INK.mint : INK.cream
    for (let i = 0; i < 12; i++) {
      g.save()
      g.rotate((i / 12) * Math.PI * 2 + beat * 0.13)
      g.fillRect(big ? 40 : 29, big ? -2 : -1.4, (i + beat) % 3 ? 4 : big ? 12 : 9, big ? 4 : 2.8)
      g.restore()
    }
    if (big) {
      g.rotate(0.62)
      treats.syringe(g, still ? 0 : t, 1.35)
    } else {
      // A seal: cream paper with a cut edge, on its own violet shadow.
      const cut = Road.seal(26)
      g.save()
      g.translate(2.8, 2.8)
      g.rotate(beat * 0.05)
      g.fillStyle = INK.violet
      g.fill(cut)
      g.restore()
      g.save()
      g.rotate(beat * 0.05)
      g.fillStyle = INK.cream
      g.fill(cut)
      g.restore()
      g.fillStyle = INK.paper
      g.beginPath()
      g.arc(0, 0, 21, 0, 7)
      g.fill()
      if (it.kind !== 'bag') this.badge(it.kind, run.leverage)
    }
    g.restore()
  }

  /** What John's gun is up to, and where his hand is this frame. */
  private readonly gunplay: Gunplay
  private hold: Hold | null = null

  /** Off to the counter in the corner, where it is added up. */
  private homeward(it: Item, age: number, glad: boolean) {
    const u = age / (it.kind === 'bar' ? 0.5 : 0.38)
    if (u >= 1) return
    const { g, w, h, s } = this
    const phone = w < 640 || h < 500
    const level = h * (w < h ? 0.6 : 0.64)
    const [tx, ty] = [this.camX + (phone ? 34 : 46) / s, -this.camY + (this.top + (phone ? 50 : 62) - level) / s]
    const [x, y] = [it.x, -itemY(it, this.runX)]
    // Up first, then over: it takes a moment to make up its mind.
    const k = u * u * (3 - 2 * u)
    const [cx, cy] = [x + 30, y - 120]
    const at = (a: number, b: number, c: number) => (1 - k) * (1 - k) * a + 2 * (1 - k) * k * b + k * k * c
    if (u < 0.2) {
      // Where it was, for two frames: four short strokes.
      g.fillStyle = INK.cream
      const far = 9 + u * 60
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) g.fillRect(x + dx * far - (dx ? 5 : 1.1), y + dy * far - (dy ? 5 : 1.1), dx ? 10 : 2.2, dy ? 10 : 2.2)
    }
    const size = (u < 0.15 ? 1.35 : 1.1 - u * 0.45) * (it.kind === 'bar' ? 0.9 : 1)
    g.save()
    g.translate(at(x, cx, tx), at(y, cy, ty))
    g.scale(size, size)
    if (it.kind === 'dot') this.treats!.slice(g, 0, 0, Math.cos(age * 22), glad)
    else this.treats!.whole(g, 0, 0, age * 9)
    g.restore()
  }

  /** A power-up's picture, 34 units across, about (0, 0). A weapon's is larger. */
  private badge(kind: PowerKind, leverage: number) {
    const { g } = this
    if (isCharm(kind)) charm(g, this.prints!, kind, leverage)
    else if (kind === 'pistol' || kind === 'shotgun' || kind === 'launcher' || kind === 'laser' || kind === 'hammer') {
      // The thing itself, twice as large as it will be in the hand, turning a little on its strings.
      const sway = this.options.still ? 0 : Math.sin(this.t * 2.2)
      g.save()
      g.rotate(sway * 0.1)
      g.scale(0.94 + Math.abs(sway) * 0.06, 1)
      weaponBadge(g, this.prints!, kind, kind === 'hammer' || kind === 'laser' ? 84 : 76, this.s * this.dpr, T.AMMO[kind])
      g.restore()
    } else weaponBadge(g, this.prints!, kind)
  }

  /** On its back, four legs straight up. */
  private catShape(ink: string) {
    const { g } = this
    g.fillStyle = ink
    g.beginPath()
    // A back like a hammock, a chin in the air, two ears underneath.
    g.moveTo(-9, 2.6)
    g.bezierCurveTo(-3, 5.4, 5, 5, 11.6, 1.4)
    g.bezierCurveTo(16, 4.4, 14, 11, 6, 12)
    g.bezierCurveTo(-1, 13, -7, 12.4, -10.6, 10.6)
    g.lineTo(-11.2, 15.2)
    g.lineTo(-14.4, 12)
    g.lineTo(-18.6, 14.2)
    g.lineTo(-18.8, 8.4)
    g.bezierCurveTo(-20.6, 3.6, -13.6, -0.6, -9, 2.6)
    // Stiff, and not all pointing the same way.
    for (const [x, lean] of [[-7.4, -2.6], [-3.6, 0.6], [5, -0.8], [9, 2.6]] as const) {
      g.moveTo(x - 1.5, 6)
      g.lineTo(x - 1.1 + lean, -8.4)
      g.lineTo(x + 1.9 + lean, -9.6)
      g.lineTo(x + 1.5, 6)
    }
    g.fill()
    g.strokeStyle = ink
    g.lineWidth = 2.2
    g.lineCap = 'round'
    g.beginPath()
    g.moveTo(12.6, 6.4)
    g.bezierCurveTo(19.4, 7.4, 21, 2.2, 18.8, -3.4)
    g.stroke()
    g.lineCap = 'butt'
  }

  /** It bounced. It is still dead. */
  private deadCat() {
    const { g } = this
    const age = this.t - this.cat!.at
    if (age > 0.9) return void (this.cat = null)
    // Flat under the shoe for two drawings, then off, stiff as a board.
    const flat = age < 0.07 ? 0.55 : 1 + Math.max(0, 0.3 - age) * 0.7
    g.save()
    g.translate(this.cat!.x - age * 70, this.cat!.y + 8 + age * age * 900)
    g.rotate(age < 0.07 ? 0 : -(age - 0.07) * 7)
    g.scale(1.3 / Math.sqrt(flat), 1.3 * flat)
    // The paper it was cut from shows all round it.
    for (const [x, y] of [[-1.5, 0], [1.5, 0], [0, -1.5], [0, 1.5]] as const) {
      g.translate(x, y)
      this.catShape(INK.paper)
      g.translate(-x, -y)
    }
    this.catShape(INK.cream)
    g.restore()
  }

  /** How a board on one nail swings after somebody has gone past it. */
  private wobble(x: number): number {
    if (this.options.still) return 0
    const since = (this.runX - x) / this.speedNow
    return since < 0 ? 0 : 0.2 * Math.sin(since * 13) * Math.exp(-since * 2.6)
  }

  private sign(x: number, y: number, text: string, hint: Hint | null) {
    const { g, plates: p } = this
    if (!p) return
    // Bigger words on a smaller screen, from the foot of the post up.
    const k = this.big
    const lean = (Road.hash(x) - 0.5) * 0.11
    if (hint === 'routes') return this.crossing(x, y)
    if (hint) {
      const [key, tap, what] = HINTS[hint]
      const b = Road.lessonBoard(p, this.options.touch ? tap : key, what)
      const mid = x + (b.w * k) / 2
      Road.post(g, mid, y - 196 * k, y, 8)
      return Road.hung(g, b, mid, y - 196 * k, this.wobble(mid) * 0.6 + lean * 0.4, k)
    }
    // The finish wants the place to itself.
    if (this.finish && Math.abs(this.finish.x + 44 - x - 60) < 200) return
    // Back from the road, so it is a shade down from what matters.
    const b = Road.board(p, text)
    const high = (142 + Road.hash(text.length + text.charCodeAt(0)) * 34) * k
    const mid = x + (b.w * k) / 2
    Road.post(g, mid, y - high - 9 * k, y)
    Road.hung(g, b, mid, y - high, lean + this.wobble(mid), k)
    Road.nail(g, mid, y - high)
  }

  /** Two boards on one post where the road splits. */
  private crossing(x: number, y: number) {
    const { g, big: k } = this
    const p = this.plates!
    const mid = x + 42 * k
    Road.post(g, mid, y - 250 * k, y, 9)
    const swing = this.wobble(mid)
    Road.hung(g, Road.arrow(p, INK.cream, 'LOW RISK', 'less of everything', false), mid, y - 156 * k, 0.05 + swing * 0.5, k)
    // This one is pulling at its nail.
    const tug = this.options.still ? 0 : Math.sin(this.t * 7) * 0.012
    Road.hung(g, Road.arrow(p, INK.mint, 'HIGH RISK', 'more of everything', true), mid, y - 228 * k, -0.15 + tug - swing * 0.4, k)
  }

  /** Where the best run so far ended: a finish line, with a tape across it for whoever gets there. */
  private line(course: Course, l: number, r: number) {
    if (!this.bestAt) return
    const { g, t } = this
    const p = this.plates
    const { still } = this.options
    if (this.finish?.n !== this.bestAt) {
      // The course is still being laid, so it is not always there to be found.
      this.finish = null
      const { candles } = course
      for (let i = candles.length - 1; i >= 0 && !this.finish; i--) if (candles[i].role === 'road') {
        if (candles[i].n < this.bestAt) break
        if (candles[i].n === this.bestAt) this.finish = candles[i]
      }
    }
    const c = this.finish
    if (!c || !p || c.x < l - 260 || c.x > r + 120) return
    const [x0, x1, y] = [c.x + 4, c.x + 84, -c.top]
    const mid = (x0 + x1) / 2
    if (this.tape < 0 && this.runX > mid && this.runX < mid + 200) {
      this.tape = t
      if (!still) for (let i = 0; i < 14; i++) this.fx.chip(this.runX, -this.feet - 34, 80 + Math.random() * 360, -160 + Math.random() * 260, 4 + Math.random() * 7, i % 3 ? INK.amber : INK.cream, 0.6 + Math.random() * 0.5)
    }
    const age = this.tape < 0 ? -1 : t - this.tape
    const high = 214
    Road.post(g, x0, y - high, y + 10, 7)
    Road.post(g, x1, y - high + 10, y + 10, 7)
    // The banner: squares along both edges, as at the end of any race.
    const art = Road.banner(p, 'YOUR ATH')
    g.save()
    g.translate(mid, y - high + 4)
    g.rotate(0.05 + this.wobble(mid) * 0.5)
    const k = Math.max(1, this.big * 0.86)
    g.scale(k, k)
    g.drawImage(art, -Road.BANNER_W / 2, -Road.BANNER_H / 2, Road.BANNER_W, Road.BANNER_H)
    g.restore()
    // The tape, at chest height.
    const [ay, by] = [y - 58, y - 48]
    const ribbon = (at: readonly (readonly [number, number])[]) => {
      g.lineJoin = 'round'
      for (const [fat, ink] of [[17, INK.paper], [12, INK.amber]] as const) {
        g.strokeStyle = ink
        g.lineWidth = fat
        g.beginPath()
        g.moveTo(at[0][0], at[0][1])
        // Round the corners.
        for (let i = 1; i < at.length - 1; i++) g.quadraticCurveTo(at[i][0], at[i][1], (at[i][0] + at[i + 1][0]) / 2, (at[i][1] + at[i + 1][1]) / 2)
        g.lineTo(at[at.length - 1][0], at[at.length - 1][1])
        g.stroke()
      }
    }
    const sway = still ? 0 : Math.sin(t * 9) * 2.4
    if (age < 0) ribbon([[x0, ay], [x0 + 27, ay + 9 + sway], [x1 - 27, by + 7 - sway], [x1, by]])
    else if (age < 0.09 && !still) ribbon([[x0, ay], [Math.min(this.runX + 9, x1 + 60), -this.feet - 38], [x1, by]])
    else if (age < 1.4) {
      // Torn: each end goes back to its own post, and whips.
      const limp = still ? 1 : 1 - Math.exp(-(age - 0.09) * 5)
      for (const [px, py, way] of [[x0, ay, 1], [x1, by, 1]] as const) {
        const at: [number, number][] = []
        for (let i = 0; i <= 7; i++) {
          const u = i / 7
          const wave = still ? 0 : Math.sin(u * 7 - age * 26) * 11 * u * (1 - limp * 0.7)
          at.push([px + way * 46 * u * (1 - limp * 0.8) + wave * 0.4, py + 50 * u * limp + wave])
        }
        ribbon(at)
      }
    }
  }

  // ----------------------------------------------------------- the spark, the runner

  private fuse(run: Run, x: number, y: number) {
    const { rope } = this
    if (rope.length < 2) return
    const [bx, by] = this.figure.bag()
    // In a slide the bag trails behind him, and the spark never gets past the bag.
    const at = Math.min(x - this.lag(run), x + bx - 15)
    this.cinders(at)
    if (this.gone) return
    // From the spark to the bag. The burning end rears up off the road, the more the closer it is.
    const fear = this.near01
    const reach = 20 + fear * 62
    const sway = this.options.still ? 0 : Math.sin(Math.floor(this.t * 12) * 0.9)
    const rear = 5 + fear * 30 + this.last01 * 14
    const path = this.path
    path.length = 0
    const add = (px: number, py: number) => {
      const u = Math.max(0, 1 - (px - at) / reach)
      const up = u * u
      path.push(px - up * rear * (0.5 - sway * 0.22 * fear), py - up * rear * (1 + sway * 0.1))
    }
    let i = 0
    while (i < rope.length - 1 && rope[i + 1].x <= at) i++
    if (i < rope.length - 1) {
      const [a, b] = [rope[i], rope[i + 1]]
      const u = Math.min(1, Math.max(0, (at - a.x) / (b.x - a.x || 1)))
      add(Math.max(at, a.x), -(a.y + (b.y - a.y) * u))
    }
    for (i++; i < rope.length; i++) add(rope[i].x, -rope[i].y)
    path.push(x + bx, -y + by)
    if (path.length < 4) return
    this.cable(path, reach)
    this.sparkAt = { x: path[0], y: path[1] }
    this.spark(path[0], path[1], run)
  }
  private readonly path: number[] = []

  /** Where it has burned: flakes, curling, and a few still red. */
  private cinders(at: number) {
    const { g, rope } = this
    const far = 270
    for (const hot of [false, true]) {
      g.fillStyle = hot ? INK.red : '#6b6358'
      g.beginPath()
      for (const p of rope) {
        const back = at - p.x
        const n = hash(Math.round(p.x / BIT))
        if (back < 3 || back > far || n < back / far || n > 0.8 !== hot || (hot && back > 90)) continue
        const [w, up] = [3 + n * 4, hash(p.x) * 5]
        g.moveTo(p.x, -p.y - 1 - up)
        g.lineTo(p.x + w, -p.y - 3 - up * 0.4)
        g.lineTo(p.x + w * 0.7, -p.y + 0.6)
      }
      g.fill()
    }
  }

  /** The cord itself: cream with a red strand, and black where the fire has got into it. */
  private cable(path: readonly number[], reach: number) {
    const { g } = this
    const trace = (dy: number, long = Infinity) => {
      g.beginPath()
      g.moveTo(path[0], path[1] + dy)
      let i = 2
      for (; i < path.length - 2 && path[i] - path[0] < long; i += 2) g.quadraticCurveTo(path[i], path[i + 1] + dy, (path[i] + path[i + 2]) / 2, (path[i + 1] + path[i + 3]) / 2 + dy)
      if (long === Infinity) g.lineTo(path[path.length - 2], path[path.length - 1] + dy)
      g.stroke()
    }
    g.lineJoin = g.lineCap = 'round'
    for (const [ink, fat, dy] of [[INK.paper, 7.8, 0], [INK.cream, 4.8, 0], [INK.red, 1.6, 1.5]] as const) {
      g.strokeStyle = ink
      g.lineWidth = fat
      trace(dy)
    }
    g.lineCap = 'butt'
    g.strokeStyle = INK.paper
    g.lineWidth = 1.3
    g.beginPath()
    for (let i = 2; i < path.length - 2; i += 2) {
      const [px, py] = [path[i], path[i + 1]]
      g.moveTo(px + 1.9, py - 2.6)
      g.lineTo(px - 1.7, py + 2.6)
    }
    g.stroke()
    // Charred ahead of the flame, with a red rim so that black shows on black.
    g.lineCap = 'round'
    const burnt = reach * 0.62
    g.strokeStyle = INK.red
    g.lineWidth = 6.6
    trace(0, burnt)
    g.strokeStyle = INK.paper
    g.lineWidth = 4
    trace(0, burnt * 0.86)
  }

  private spark(x: number, y: number, run: Run) {
    const { near01: fear, last01: last } = this
    const { still } = this.options
    if (this.t < this.spit - 1) this.spit = this.t
    for (let n = 0; n < 4 && !still && this.t > this.spit; n++) {
      // So many a second, whatever the screen's refresh rate.
      this.spit = Math.max(this.spit, this.t - 0.1) + 1 / (30 + fear * 55 + last * 60)
      // Mostly up and back. Towards the end some of it lands on him.
      const a = -Math.PI / 2 + (Math.random() - (Math.random() < last * 0.5 ? 0.1 : 0.66)) * 2.4
      const v = 110 + Math.random() * (190 + fear * 170)
      this.fx.chip(x, y - 8, Math.cos(a) * v + (last > 0 ? this.speedNow * 0.4 * last : 0), Math.sin(a) * v, 1.9 + Math.random() * (1.4 + fear), [INK.cream, INK.amber, INK.red][Math.floor(Math.random() * 3)], 0.25 + Math.random() * 0.35, true)
    }
    // Its heart, which can be counted once it is near: faster and faster.
    const was = this.pulse
    if (!still && fear > 0.35) this.pulse += (this.t - this.beatAt) * (1.6 + fear * 1.4 + last * 3.4)
    this.beatAt = this.t
    if (Math.floor(this.pulse) > Math.floor(was)) this.fx.ring(x, y - 14, 58 + last * 46, INK.red, 1, 0.3, 3.2 + last * 1.6)
    const thump = fear > 0.35 ? Math.exp(-(this.pulse % 1) * 5) * (0.1 + last * 0.16) : 0
    // It leans back in the wind until it is close. Then it reaches.
    const thrown = Math.min(1, this.shoved.back * 1.4)
    blaze(this.g, this.prints!, x, y, {
      tall: (48 + fear * 36 + last * 30 + (run.leverage > 1 ? 12 : 0)) * (1 + thump), rage: fear, lean: -0.24 + fear * 0.44 + last * 0.16 + thrown * 0.5,
      // Redrawn twelve times a second, like an animation on paper.
      beat: still ? 0 : Math.floor(this.t * 12), still,
    })
  }
  private beatAt = 0

  private runner(run: Run, x: number, y: number, idle: boolean) {
    const { g } = this
    const p = this.prints!
    const zap = (this.t - this.lit) / 0.24
    const [ex, ey] = this.figure.eyes()
    if (zap < 1) beam(g, x + ex, -y + ey, this.camX + this.w / this.s + 40, zap, this.options.still ? 0 : Math.floor(this.t * 24))
    g.save()
    g.translate(x, -y)
    // The colour plates slip when things go quickly. After a trip, the red one flickers until it can happen again.
    const hurt = run.grace > 0 && run.mode !== 'fly' && !this.options.still
    if (hurt) {
      const side = Math.floor(this.t * 14) % 2 ? 6 : -6
      g.save()
      g.translate(side, 1)
      this.figure.draw(g, INK.red)
      g.restore()
    } else {
      // Never as far back as the spark: how close that is has to be plain to see.
      const room = Math.max(0, this.lag(run) - 30)
      const [red, violet] = [Math.min(this.offset.red, room), Math.min(this.offset.violet, room * 0.55)]
      if (red > 1.5) this.figure.echo(g, INK.red, red)
      if (violet > 1.5) this.figure.echo(g, INK.violet, violet)
      if (red > 1.5 || violet > 1.5) this.figure.clear(g)
    }
    this.figure.draw(g)
    this.gunplay.held(g, p, run, this.hold!)
    if (run.weapon === 'laser' && zap >= 1 && !idle) glint(g, ex, ey, this.t, this.options.still)
    if (run.guard > 0 && !idle) barrier(g, run.mode === 'slide' ? -18 : -31, this.t, run.guard / T.GUARD_S, this.options.still)
    if (run.diamond && !idle) {
      const low = run.mode === 'slide'
      g.strokeStyle = INK.cream
      g.lineWidth = 2
      const [rx, ry, cy] = low ? [30, 22, -14] : [27, 40, -30]
      g.beginPath()
      for (const [px, py] of [[-0.45, -1], [0.45, -1], [1, -0.35], [0, 1.08], [-1, -0.35]]) g.lineTo(px * rx, cy + py * ry)
      g.closePath()
      g.stroke()
    }
    g.restore()
  }

  /** The bag goes off. All of it is in finale.ts, as one picture. */
  private blast() {
    this.finale.draw(this.g, this.prints!, this.t - this.gone!.at, this.options.still, () => this.fx.debris(this.g, this.prints!))
  }

  /**
   * The side of the screen the chart leaves by, once somebody is getting close to it. It goes under the runner, so
   * that they are seen until the very edge: whoever is still on the screen is still in the run.
   */
  private edge() {
    const k = Math.max(0, (this.seenLate - 0.25) / 0.75)
    if (k <= 0 || this.gone) return
    const { g, h, dpr } = this
    const wide = 6 + k * Math.min(50, this.w * 0.1)
    g.save()
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    const beat = this.options.still ? 0 : Math.floor(this.t * 12)
    for (const [ink, by] of [[INK.paper, 7], [INK.red, 0]] as const) {
      g.fillStyle = ink
      g.beginPath()
      g.moveTo(0, 0)
      const n = Math.ceil(h / 46)
      for (let i = 0; i <= n; i++) {
        // Beside the score it keeps to the margin, like the fire does.
        const deep = i * 46 < this.safe() ? Math.min(wide, 9) : wide
        g.lineTo(deep * 0.35 + by, i * 46)
        g.lineTo(deep * (0.75 + hash(i + beat * 3) * 0.5) + by, i * 46 + 23)
      }
      g.lineTo(0, h)
      g.fill()
    }
    g.restore()
  }

  /** How far down the page the score goes, in pixels. */
  private safe(): number {
    return this.top + (this.w < 640 || this.h < 500 ? 86 : 112)
  }

  /** The sheet itself starts to burn, from the left. It eats bites out of the paper, never more than the runner can spare. */
  private scorched() {
    const k = Math.max(0, (this.near01 - 0.3) / 0.7) * 0.72 + this.last01 * 0.28
    if (k <= 0.01) return
    const { g, w, h } = this
    const wide = k * Math.min(78, 18 + w * 0.05)
    const step = 34
    // It creeps up the page, and is redrawn ten times a second.
    const t = this.options.still ? 0 : Math.floor(this.t * 10) / 10
    const rise = t * 26
    const first = Math.floor(rise / step)
    // The score is not for burning: beside it the fire keeps to the margin.
    const safe = this.safe()
    const bite = (i: number) => {
      const slow = 0.5 + 0.5 * Math.sin(i * 0.61 + t * 0.7)
      const deep = wide * (0.3 + slow * 0.45 + hash(i) * 0.4)
      return deep + (Math.min(deep, 5) - deep) * Math.min(1, Math.max(0, (safe + 40 - i * step + rise) / 60))
    }
    for (const [ink, by] of [[INK.amber, 7], [INK.red, 4], [INK.paper, 0]] as const) {
      g.fillStyle = ink
      g.beginPath()
      g.moveTo(-9, -step)
      for (let i = first - 1; (i - 1) * step - rise < h + step; i++) {
        const [y0, deep] = [i * step - rise, bite(i) + by]
        // A cusp between two bites, then the round of the next one.
        g.lineTo(deep * 0.62, y0)
        g.quadraticCurveTo(deep * 1.24, y0 + step * 0.5, bite(i + 1) * 0.62 + by, y0 + step)
      }
      g.lineTo(-9, h + step)
      g.fill()
    }
  }

  /** The score, the streak and what is held. */
  private panel: Panel | null = null

  /** Where the fire button is, in pixels. */
  private spot(): { x: number; y: number; r: number } {
    const small = !this.options.touch
    const r = small ? 30 : this.h < 500 ? 38 : 43
    return { x: this.w - r - (small ? 24 : 22), y: this.h - r - (small ? 24 : this.h < 500 ? 26 : 52), r }
  }

  /** Is this touch for the button? A thumb is not a mouse: close is enough, and the corner behind the button is all its own. */
  fires(x: number, y: number): boolean {
    const b = this.spot()
    if (!this.options.touch) return Math.hypot(x - b.x, y - b.y) < b.r + 8
    return Math.hypot(Math.min(0, x - b.x), Math.min(0, y - b.y)) < b.r + 26
  }

  /** What is in hand and how much of it, on the button that uses it. */
  private button(run: Run) {
    const { g } = this
    const { x, y, r } = this.spot()
    const left = run.weapon ? run.ammo : run.sticks
    const all = run.weapon ? T.AMMO[run.weapon] : T.STICKS_MAX
    const since = this.t - this.pressed
    const down = since < 0.09 ? 0.92 : 1
    const dry = this.t - this.dry
    const kind = run.weapon ?? 'stick'
    const { still } = this.options
    g.save()
    // Nothing happens, and it shakes its head about it.
    g.translate(x + (dry < 0.24 && !still ? (Math.floor(dry * 30) % 2 ? 4 : -4) : 0), y)
    g.scale(down, down)
    face(g, this.prints!, kind, left, all, r, this.dpr)
    if (since < 0.13 && left < all && this.gunplay.shot === kind && !still) {
      // The round just used jumps out.
      g.rotate(roundAt(left, all))
      g.translate(0, -r - 1 - since * 200)
      g.rotate(since * 18)
      g.scale(r / 43, r / 43)
      round(g, kind)
    }
    g.restore()
    if (!this.options.touch) {
      // The key, as a key.
      g.fillStyle = INK.paper
      g.fillRect(x + r - 14, y + r - 16, 22, 22)
      g.fillStyle = INK.cream
      g.fillRect(x + r - 11, y + r - 13, 16, 16)
      g.font = `600 12px ${this.mono}`
      g.textAlign = 'center'
      g.fillStyle = INK.paper
      g.fillText('F', x + r - 3, y + r - 1)
    }
  }

  private hud(run: Run) {
    const { w, h, dpr, top, t, flame } = this
    this.panel ??= new Panel(this.font, this.mono)
    this.panel.draw(this.g, run, this.prints!, { w, h, dpr, top, t, still: this.options.still, best: this.bestAt, flame })
  }

  /** Called before drawing, for the ropes. */
  pace(v: number) {
    this.speedNow = v
  }
}
