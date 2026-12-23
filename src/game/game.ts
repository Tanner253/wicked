import type { Bot } from './bot'
import { CourseMaker } from './generator'
import { save, saved } from './memory'
import { newRun, step } from './physics'
import { courseAhead, takeCourse, type Sendable } from './post'
import type { Shared } from './rival'
import { Scene } from './scene'
import { Sound } from './sound'
import { Synth } from './synth'
import { Recorder, pack } from './tape'
import * as T from './tune'
import type { GameEvent, Input, PhaseId, Run } from './types'
import { lastWords, rankFor, shareText } from './words'

/** Runs the whole thing in one canvas: the clock, the keys and fingers, the sound, and what is remembered between visits. */

export type Stage = 'show' | 'run' | 'pause' | 'over'

export interface Ending {
  score: number
  candles: number
  streak: number
  rank: string
  words: string
  /** Beat the best score there was before. Never on a first run. */
  ath: boolean
  best: number
  share: string
  /** The fuse from start to finish, as candles. */
  chart: Bar[]
  /** What goes on the picture of it. */
  picture: Shared
  /** The run itself, for the leaderboard to play again, and how long it was. */
  run: Sendable
  seconds: number
}

/** Where the fuse stood at the start and end of a stretch, and its extremes. 1 is a whole fuse. */
export interface Bar {
  open: number
  close: number
  low: number
  high: number
}

/** Squeezes a run into at most `most` candles. */
export function chartOf(trail: readonly number[], most = 30): Bar[] {
  if (trail.length < 2) return []
  const n = Math.min(most, trail.length - 1)
  return Array.from({ length: n }, (_, i) => {
    const part = trail.slice(Math.floor((i * (trail.length - 1)) / n), Math.floor(((i + 1) * (trail.length - 1)) / n) + 1)
    return { open: part[0], close: part[part.length - 1], low: Math.min(...part), high: Math.max(...part) }
  })
}
/** How often the fuse is noted down. */
const NOTE_S = 0.2

export interface Listener {
  stage: (stage: Stage) => void
  /** The end screen may come up. */
  ending: (ending: Ending) => void
}

const JUMP_KEYS = new Set(['Space', 'ArrowUp', 'KeyW', 'Enter'])
const DOWN_KEYS = new Set(['ArrowDown', 'KeyS'])
const FIRE_KEYS = new Set(['KeyF', 'KeyD', 'KeyX', 'KeyJ', 'ArrowRight', 'ShiftLeft', 'ShiftRight'])
/** A finger that has gone this far down is sliding, not tapping. */
const SWIPE_PX = 14
/** How long a new touch is watched for a swipe before it counts as a tap. */
const DECIDE_MS = 42
/** Long enough that a last frantic press doesn't skip the ending. */
const AGAIN_S = 0.45
/** The end card is there at least this long before a press can take it away again. */
const CARD_MS = 700
const ENDING_S = 1.15

export class Game {
  stage: Stage = 'show'
  readonly sound: Sound
  /** Where its keys are pressed. In a window on a page only what is pressed in there is meant for it; without one, everything is. */
  den: Element | null = null
  /** Left alone: silent, and once there is nothing left to show, its clock stands still. */
  away = false
  /** Behind the cover of its own page. Keys are the page's again until the run goes on, or a new one begins. */
  behind = false
  private readonly scene: Scene
  private maker!: CourseMaker
  private run!: Run
  /** A robot at the keys, for tests and pictures. */
  private bot: Bot | null = null
  private raf = 0
  private size = { w: 0, h: 0 }
  private last = 0
  private left = 0
  private freeze = 0
  private wake = 1
  private over = 0
  private told = false
  private toldAt = 0
  /** How many candles there are to beat, until they are beaten. */
  private mark = 0
  private trail: number[] = []
  private recorder = new Recorder()
  private course = { seed: 0, lesson: false }
  /** Shows that the server picked the course (post.ts). */
  private ticket: string | undefined
  private heard: PhaseId = 'open'
  private before: { x: number; y: number; late?: number } = { x: 0, y: 0 }
  private readonly input: Input = { jump: false, hold: false, down: false, downHold: false, fire: false }
  private touch: { id: number; x: number; y: number; at: number; as: 'wait' | 'jump' | 'down' } | null = null
  private readonly still: boolean

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly listener: Listener,
    /** Fixed courses, for tests and pictures. */
    private readonly seed: number | null = null,
    /** Opened in the press that asked for the game, before the game was there. */
    ear?: AudioContext,
  ) {
    const style = getComputedStyle(canvas)
    this.still = matchMedia('(prefers-reduced-motion: reduce)').matches
    this.sound = new Sound(saved().muted, ear && (() => new Synth(ear)))
    this.scene = new Scene(canvas, { still: this.still, touch: matchMedia('(pointer: coarse)').matches }, style.fontFamily, style.getPropertyValue('--font-jetbrains') || 'monospace')
    addEventListener('keydown', this.onKey)
    addEventListener('keyup', this.onKeyUp)
    addEventListener('blur', this.onAway)
    document.addEventListener('visibilitychange', this.onAway)
  }

  destroy() {
    cancelAnimationFrame(this.raf)
    removeEventListener('keydown', this.onKey)
    removeEventListener('keyup', this.onKeyUp)
    removeEventListener('blur', this.onAway)
    document.removeEventListener('visibilitychange', this.onAway)
    this.sound.destroy()
  }

  /** Pixels the page keeps for itself at the top of the screen during a run. */
  headroom(px: number) {
    this.scene.top = px
  }

  /** Everything is made again for a new size, so the same one twice costs nothing. */
  resize(w: number, h: number) {
    if (w < 2 || h < 2) return
    if (w !== this.size.w || h !== this.size.h) {
      this.size = { w, h }
      this.scene.resize(w, h)
    } else if (this.raf) return
    if (this.stage !== 'show') this.paint(0)
  }

  // ------------------------------------------------------------------- stages

  private lay(lesson: boolean) {
    // A course from the server if one is waiting. If not, one of its own: a run never waits.
    const given = this.seed !== null ? null : takeCourse()
    this.ticket = given?.ticket
    this.course = { seed: given?.seed ?? this.seed ?? Math.floor(Math.random() * 2 ** 31), lesson }
    this.recorder = new Recorder()
    this.maker = new CourseMaker(this.course)
    this.maker.extend(5_000)
    this.run = newRun(this.maker.course)
    this.before = { x: this.run.x, y: this.run.y }
    this.left = this.freeze = this.over = 0
    this.told = false
    this.trail = [1]
    this.heard = this.maker.course.phases[0].id
    this.wake = 1
    this.letGo()
  }

  /** Back to the cover. Behind it the game does nothing at all. */
  show() {
    cancelAnimationFrame(this.raf)
    this.raf = 0
    this.letGo()
    this.sound.sleep()
    this.to('show')
  }

  /** `held`: laid out and ready to be drawn, but its clock waits for go(). */
  start(held = false) {
    this.away = this.behind = false
    const { runs, candles } = saved()
    this.sound.wake()
    this.lay(runs === 0)
    this.sound.phase(this.heard, true)
    this.scene.reset(candles)
    // The stretch shown behind the title is not one to leave.
    this.scene.phase = this.heard
    this.mark = candles
    this.bot = null
    this.to('run')
    if (!held) this.go()
  }

  /** The clock starts. Whatever was pressed before that was not meant for the run. */
  go() {
    // Somebody may have left before it had begun.
    if (this.raf || this.away) return
    this.letGo()
    this.last = performance.now()
    this.raf = requestAnimationFrame(this.frame)
  }

  pause() {
    // One that is over has nothing left to wait for but its end card.
    if (this.stage !== 'run' || this.run.mode === 'dead') return
    this.letGo()
    this.to('pause')
  }

  /** Whoever was playing is busy with something else on the page. */
  rest() {
    if (this.stage === 'show' || this.away) return
    this.pause()
    this.away = true
    // The next frame silences it, if there is one.
    if (!this.raf) this.sound.sleep()
  }

  /** Back to the page. True if there is a run that waits there. */
  leave(): boolean {
    if ((this.stage === 'run' || this.stage === 'pause') && this.run.mode !== 'dead') {
      this.rest()
      return true
    }
    // It was over already, but nobody had been told. It counts.
    if (this.stage === 'run' && !this.told) this.end()
    this.show()
    return false
  }

  resume() {
    if (this.stage !== 'pause') return
    this.sound.wake()
    this.away = this.behind = false
    if (!this.raf) {
      this.last = performance.now()
      this.raf = requestAnimationFrame(this.frame)
    }
    // Picks up speed over a moment, so nobody comes back into a wall.
    this.wake = 0.15
    this.to('run')
  }

  mute(on: boolean) {
    save({ muted: on })
    this.sound.mute(on)
  }

  private to(stage: Stage) {
    this.stage = stage
    this.listener.stage(stage)
  }

  private end() {
    const { run } = this
    const old = saved()
    const ath = run.score > old.best
    save({ best: Math.max(old.best, run.score), candles: Math.max(old.candles, run.candles), runs: old.runs + 1 })
    this.told = true
    this.toldAt = performance.now()
    this.to('over')
    this.listener.ending({
      score: run.score,
      candles: run.candles,
      streak: run.best,
      rank: rankFor(run.candles),
      words: lastWords(run, run.score + run.candles),
      ath: ath && old.runs > 0,
      best: Math.max(old.best, run.score),
      share: shareText(run.candles, run.score),
      chart: chartOf([...this.trail, 0]),
      picture: { score: run.score, candles: run.candles, streak: run.best, fuse: [1, ...chartOf([...this.trail, 0], 25).map(b => b.close)] },
      run: { ...this.course, rules: T.RULES, keys: pack(this.recorder.keys), ticket: this.ticket },
      seconds: run.t,
    })
  }

  // -------------------------------------------------------------------- input

  private letGo() {
    this.input.hold = this.input.downHold = this.input.jump = this.input.down = this.input.fire = false
    this.touch = null
  }

  /** A press of any kind. Outside a run it means "go". */
  private press(kind: 'jump' | 'down' | 'fire') {
    if (this.stage === 'pause') return this.resume()
    if (this.run.mode === 'dead' && !this.bot) {
      if (kind !== 'jump' || (this.told ? performance.now() - this.toldAt < CARD_MS : this.over < AGAIN_S)) return
      // In a hurry: straight to the end card. No run is dropped before it has been counted.
      if (this.told) this.start()
      else this.end()
      return
    }
    if (this.stage !== 'run') return
    if (kind === 'fire') this.input.fire = true
    else if (kind === 'jump') this.input.jump = this.input.hold = true
    else this.input.down = this.input.downHold = true
  }

  private onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const on = e.target instanceof HTMLElement ? e.target : null
    if (this.den && !this.den.contains(on)) return
    // Somebody typing a name isn't jumping.
    if (this.stage === 'show' || this.behind || on?.closest('input')) return
    // On the end card the keys are the card's: they scroll it, and its button starts the next run.
    if (this.stage === 'over' && on?.closest('.run-end')) return
    // Escape is the page's: it leaves the game.
    if (e.code === 'KeyP') {
      if (e.repeat) return
      if (this.stage === 'run') this.pause()
      else if (this.stage === 'pause') this.resume()
      return
    }
    const kind = JUMP_KEYS.has(e.code) ? 'jump' : DOWN_KEYS.has(e.code) ? 'down' : FIRE_KEYS.has(e.code) ? 'fire' : null
    if (!kind) return
    // A focused button keeps its own keys. One that was clicked isn't focused (Corner in run/screens.tsx).
    if (on?.closest('a, button') && (e.code === 'Enter' || e.code === 'Space')) return
    e.preventDefault()
    if (!e.repeat) this.press(kind)
  }

  private onKeyUp = (e: KeyboardEvent) => {
    if (JUMP_KEYS.has(e.code)) this.input.hold = false
    else if (DOWN_KEYS.has(e.code)) this.input.downHold = false
  }

  private onAway = (e: Event) => {
    if (e.type === 'blur' || document.hidden) {
      this.pause()
      this.letGo()
      // The page may never come back from this. The run counts.
      if (document.hidden && this.stage === 'run' && this.run.mode === 'dead' && !this.told && !this.bot) this.end()
      // A page nobody sees gets no more frames, and the fuse would hiss on.
      if (document.hidden) this.sound.sleep()
    }
  }

  pointerDown(id: number, x: number, y: number, mouse: boolean, second = false) {
    if (this.stage === 'show') return
    if (this.stage === 'run' && this.run.mode !== 'dead' && (second || this.scene.fires(x, y))) return this.press('fire')
    if (second) return
    if (this.stage !== 'run' || this.run.mode === 'dead' || mouse) {
      this.touch = { id, x, y, at: performance.now(), as: 'jump' }
      this.press('jump')
      return
    }
    this.settle()
    this.touch = { id, x, y, at: performance.now(), as: 'wait' }
  }

  pointerMove(id: number, x: number, y: number) {
    const { touch } = this
    if (!touch || touch.id !== id || touch.as === 'down') return
    const dy = y - touch.y
    if (dy < SWIPE_PX || dy < Math.abs(x - touch.x)) {
      // Going up: the next way down is measured from here.
      if (dy < 0) touch.y = y
      return
    }
    touch.as = 'down'
    this.input.hold = false
    this.press('down')
  }

  pointerUp(id: number) {
    const { touch } = this
    if (!touch || touch.id !== id) return
    if (touch.as === 'wait') this.press('jump')
    this.input.hold = false
    this.input.downHold = false
    this.touch = null
  }

  /** A touch that has stayed put is a tap. */
  private settle() {
    const { touch } = this
    if (touch?.as !== 'wait' || performance.now() - touch.at < DECIDE_MS) return
    touch.as = 'jump'
    this.press('jump')
  }

  // --------------------------------------------------------------------- clock

  private happened = (e: GameEvent) => {
    this.scene.on(e, this.run)
    this.sound.on(e)
    if (this.still) return
    // The world holds its breath for a few hundredths when something lands.
    if (e.type === 'dead') this.hold(0.13)
    else if (e.type === 'hit') this.hold(0.08)
    else if (e.type === 'save' || e.type === 'snag') this.hold(0.075)
    else if (e.type === 'god') this.hold(0.06)
    else if (e.type === 'spring') this.hold(0.05)
    else if (e.type === 'hard') this.hold(0.045)
    else if (e.type === 'boom' && e.under) this.hold(0.045)
    else if (e.type === 'smash' && e.by !== 'laser') this.hold(e.close || e.by === 'hammer' ? 0.055 : 0.03)
    else if (e.type === 'trick') {
      // Not on a kick or at the top of a wall: the chart never waits at a wall.
      if (e.trick === 'vault') this.hold(0.025)
      if (e.streak === 5 || e.streak === 9) this.hold(0.035)
    }
  }

  /** Two things at once stop it for as long as the bigger one does. */
  private hold(s: number) {
    this.freeze = Math.max(this.freeze, s)
  }

  private frame = (ms: number) => {
    this.raf = requestAnimationFrame(this.frame)
    const dt = Math.min(0.05, Math.max(0, (ms - this.last) / 1000))
    this.last = ms
    if (document.hidden) return
    if (this.seed === null && this.run.mode === 'dead') courseAhead()
    if (this.stage === 'pause' || this.run.mode === 'dead') {
      // Somebody who has gone to another window has heard enough.
      if (!this.away && (this.stage === 'over' || document.hasFocus())) this.sound.idle()
      else this.sound.sleep()
    }
    if (this.away && (this.stage === 'pause' || this.told)) {
      cancelAnimationFrame(this.raf)
      this.raf = 0
      return
    }
    if (this.stage === 'pause') return
    this.settle()
    this.advance(dt)
    this.paint(dt)
  }

  private advance(dt: number) {
    const { run, maker } = this
    if (this.freeze > 0) {
      this.freeze -= dt
      return
    }
    if (run.mode === 'dead') {
      this.over += dt
      if (this.over > ENDING_S && !this.told) this.end()
      return
    }
    maker.extend(run.x + 4_000)
    this.wake = Math.min(1, this.wake + dt * 1.1)
    this.left += dt * this.wake
    while (this.left >= T.DT) {
      this.left -= T.DT
      this.before.x = run.x
      this.before.y = run.y
      this.before.late = run.late
      if (!this.bot) this.recorder.note(this.input)
      step(maker.course, run, this.bot ? this.bot.next(run) : this.input, this.happened)
      this.input.jump = this.input.down = this.input.fire = false
      if (this.freeze > 0 || (run as Run).mode === 'dead') break
    }
    if (run.t > this.trail.length * NOTE_S) this.trail.push(run.fuse)
    if (this.stage === 'run' && this.scene.phase !== this.heard) {
      this.heard = this.scene.phase
      this.sound.phase(this.heard)
    }
    if (this.mark && run.candles > this.mark && (run as Run).mode !== 'dead') {
      this.mark = 0
      this.scene.cheer(run)
      this.sound.cheer()
    }
    if (this.stage === 'run') this.sound.beat(run.fuse, T.quickness(maker.course.speed(run.x)), run.leverage, run.streak)
  }

  private paint(dt: number) {
    const { run, maker, before, scene } = this
    const k = Math.min(1, this.left / T.DT)
    const x = before.x + (run.x - before.x) * k
    const y = before.y + (run.y - before.y) * k
    const late = (before.late ?? run.late) + (run.late - (before.late ?? run.late)) * k
    scene.pace(maker.course.speed(run.x))
    // The end is worth watching: it starts at half speed.
    const slow = this.freeze > 0 ? 0.15 : run.mode === 'dead' && this.over < 0.4 && !this.still ? 0.45 : 1
    scene.update(maker.course, run, x, y, dt * slow, false, late)
    scene.draw(maker.course, run, x, y, this.stage !== 'show', false)
  }
}
