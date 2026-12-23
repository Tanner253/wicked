import type { Synth } from './synth'
import type { PhaseId } from './types'

/**
 * The band. An upright bass, brushes, a heel on the pavement, a guitar with a tremble in it and a bell some
 * streets away: somebody is walking, in no hurry, and it is you he is walking towards. It only needs to be
 * told once a frame how things are going.
 */

const STEPS = 16
/** A bar of it, in semitones from D. Null is a rest. */
type Line = readonly (number | null)[]
/** A bar for the drums: X is struck, x is touched. */
type Beat = string
const _ = null

interface Part {
  bass: Line
  /** What the guitar says, and what it answers two bars on. In between it listens. */
  riff: readonly [Line, Line]
  /** How far the whole band moves, bar by bar. */
  form: readonly number[]
  heel: Beat
  brush: Beat
  /** How much of the light tapping there is, 0 to 1. */
  taps: number
  /** How late the steps in between come, as a part of one. */
  swing: number
}

const WALK: Beat = 'X...x...X...x...'
const BACK: Beat = '....X.......X..x'
/** Home, home, away, home; down, further down, and home again. */
const ROUND = [0, 0, 5, 0, -4, -5, 0, 0]

/** Every stretch has its own. */
const PARTS: Record<PhaseId, Part> = {
  // The walk itself.
  open: {
    bass: [0, _, _, _, 3, _, _, 0, 5, _, _, 6, 5, _, 3, _],
    riff: [[12, _, _, _, _, _, 11, _, _, _, _, _, 7, _, _, _], [_, _, _, _, 8, _, _, _, 7, _, _, _, 3, _, _, _]],
    form: ROUND, heel: WALK, brush: BACK, taps: 0.7, swing: 0.18,
  },
  // Nobody about.
  night: {
    bass: [0, _, _, _, _, _, _, _, 3, _, _, _, _, _, -2, _],
    riff: [[_, _, _, _, 12, _, _, _, _, _, 14, _, 15, _, _, _], [_, _, _, _, 14, _, _, _, 11, _, _, _, _, _, _, _]],
    form: [0, 0, -4, -4, 0, 0, -5, -5], heel: 'X.......x.......', brush: '............x...', taps: 0.35, swing: 0.2,
  },
  // Hands in his pockets.
  weekend: {
    bass: [0, _, _, 0, _, _, 7, _, 9, _, _, 7, _, _, 3, 4],
    riff: [[_, _, 7, _, _, 9, _, _, 12, _, _, _, _, _, _, _], [_, _, 12, _, _, 10, _, _, 9, _, _, 7, _, _, _, _]],
    form: [0, 0, 5, 5, 0, 0, -2, -2], heel: WALK, brush: '....X..x....X...', taps: 0.7, swing: 0.3,
  },
  // Two notes, back and forth, and sideways across the beat.
  crab: {
    bass: [0, _, _, 1, _, _, 0, _, _, 1, _, _, 0, _, 1, _],
    riff: [[_, _, _, _, 6, _, _, 7, _, _, 6, _, _, _, _, _], [_, _, _, _, 7, _, _, 6, _, _, 7, _, _, _, _, _]],
    form: [0], heel: 'X.....x.....X...', brush: '...x.....x....x.', taps: 0.6, swing: 0,
  },
  // Chin up. Only here is it nearly in major.
  bull: {
    bass: [0, _, 0, 4, _, 5, 7, _, 0, _, 7, _, 9, _, 10, _],
    riff: [[7, _, _, 7, _, _, 12, _, _, _, _, _, 10, _, _, _], [12, _, _, 10, _, _, 7, _, _, _, 9, _, 12, _, _, _]],
    form: [0, 0, 5, 5, 3, 5, 0, 0], heel: 'X...X...X...X.x.', brush: '....X..x....X..x', taps: 1, swing: 0.12,
  },
  // Major, wide awake, and it never comes down.
  euphoria: {
    bass: [0, _, 4, 7, _, 7, 12, _, 0, _, 4, 7, 9, _, 12, _],
    riff: [[12, _, 16, _, 19, _, 16, _, 12, _, _, _, 14, _, 16, _], [19, _, _, 16, _, _, 14, _, 12, _, 16, _, 19, _, 24, _]],
    form: [0, 0, 5, 5, 7, 7, 0, 0], heel: 'X...X...X...X...', brush: '..x...x...x...x.', taps: 1, swing: 0,
  },
  // Only ever down.
  crash: {
    bass: [12, _, 11, _, 10, _, 9, _, 8, _, 7, _, 6, _, 5, _],
    riff: [[15, _, _, _, 14, _, _, _, 13, _, _, _, 12, _, _, _], [15, 15, _, _, 14, 14, _, _, 13, 13, _, _, 12, 12, _, _]],
    form: [0, -8], heel: 'X.x.X.x.X.x.X.x.', brush: '....X.......X.xx', taps: 1, swing: 0,
  },
  // Heavy, and not on your side.
  bear: {
    bass: [0, _, _, 0, _, _, _, _, -4, _, _, _, -5, _, _, _],
    riff: [[_, _, _, _, _, _, 3, _, 2, _, _, _, _, _, _, _], [_, _, _, _, _, _, -1, _, 0, _, _, _, _, _, _, _]],
    form: [0, 0, 0, -2, 0, 0, -4, -5], heel: 'X..x....X.....x.', brush: '........X.......', taps: 0.45, swing: 0.1,
  },
  // Both directions, at once.
  chop: {
    bass: [0, 12, _, 0, 11, _, 0, _, 12, 0, _, 10, _, 0, 12, _],
    riff: [[_, _, 15, _, _, _, _, 3, _, _, _, 14, _, _, _, _], [_, _, 2, _, _, 14, _, _, _, 3, _, _, _, 12, _, _]],
    form: [0, 0, 3, 0, -4, 0, -5, 0], heel: 'X..x..X..x..X...', brush: '....X..x..x.X...', taps: 0.9, swing: 0.08,
  },
  // Half a bar of floor. Then none.
  rug: {
    bass: [0, _, 0, 3, _, 6, _, _, _, _, _, _, _, _, -1, _],
    riff: [[_, _, _, _, _, _, _, _, 6, _, 3, _, 0, _, _, _], [_, _, _, _, _, _, _, _, 12, _, 11, _, 6, _, _, _]],
    form: ROUND, heel: 'X..x..X.......x.', brush: '....X...........', taps: 0.5, swing: 0.16,
  },
  // Hardly anybody turned up to play.
  thin: {
    bass: [0, _, _, _, 7, _, _, _, 5, _, _, _, 3, _, _, 10],
    riff: [[_, _, _, _, _, _, 19, _, _, _, _, _, _, _, _, _], [_, _, _, _, _, _, 17, _, _, _, 14, _, _, _, _, _]],
    form: [0, 0, -4, 0, 5, 5, -5, 0], heel: 'x.......x.......', brush: '................', taps: 0.5, swing: 0.2,
  },
  // Machines: dead on the beat, and pleased about it.
  bots: {
    bass: [0, 0, 0, _, 3, 3, 3, _, 5, 5, 5, _, 3, _, 0, _],
    riff: [[12, _, 15, _, 12, _, 19, _, 12, _, 15, _, _, _, _, _], [12, _, 17, _, 12, _, 15, _, 12, _, 11, _, _, _, _, _]],
    form: [0, 0, 0, 0, 5, 5, 0, 0], heel: 'X...X...X...X...', brush: '....x..x....x..x', taps: 1, swing: 0,
  },
  // One note, and nowhere to go.
  margin: {
    bass: [0, _, 0, _, 0, _, 0, 0, 0, _, 0, _, 0, 0, 0, 0],
    riff: [[0, _, _, _, _, _, _, _, 0, _, _, _, _, _, _, _], [0, _, _, _, 0, _, _, _, 0, _, 0, _, 0, 0, 0, 0]],
    form: [0], heel: 'X.......X.......', brush: '............x.xx', taps: 0.4, swing: 0,
  },
}
/** Under everything else once the streak is long: fast, muted, and hardly there. */
const RUN = [0, 7, 12, 7, 3, 7, 12, 15, 0, 7, 12, 7, 5, 10, 12, 17]

/** How many steps a note has to itself, `most` at most. */
const wait = (line: Line, i: number, most: number) => {
  let n = 1
  while (n < most && line[(i + n) % STEPS] === null) n++
  return n
}
/** So many semitones above D, in hertz. */
export const note = (semis: number, base = 73.42) => base * 2 ** (semis / 12)
/** The guitar and the bell play two octaves over the bass. */
const HIGH = 293.66

export interface Mood {
  /** 0 to 1: how fast it goes. */
  fast: number
  streak: number
  /** 0 to 1: how near the spark is. */
  near: number
  /** More of everything. */
  busy: boolean
  /** Heard from the next room: between runs, and while paused. */
  far: boolean
}
export const AT_REST: Mood = { fast: 0, streak: 0, near: 0, busy: false, far: true }

/** How much is played ahead of time, so that a slow frame can't be heard. */
const AHEAD = 0.12
/** As loud as the band ever is: everything he does has to be heard over it. */
const FULL = 0.44
/** Through an open door, and through a shut one. */
const [NEAR_HZ, FAR_HZ] = [11_000, 720]

export class Music {
  /** The stretch of market it plays for. */
  phase: PhaseId = 'open'
  private playing = false
  /** Shut, it is in the next room. */
  private readonly door: BiquadFilterNode
  /** How loud all of it is: it steps back for the guns, and holds its breath. */
  private readonly level: GainNode
  private readonly guitar: GainNode
  private readonly tremble: OscillatorNode
  private next = 0
  private step = 0
  private gap = 0.13
  /** Nothing is played before this. */
  private held = 0
  private gasped = false
  private ducked = { to: 1, till: 0 }
  /** What comes on the next beat. */
  private turning: { id: PhaseId; step: number } | null = null
  private heat = 0
  private shut = false
  private runs = 0
  private began = 0

  constructor(private readonly synth: Synth) {
    const { ctx } = synth
    this.level = ctx.createGain()
    this.level.gain.value = FULL
    this.level.connect(synth.out)
    this.door = ctx.createBiquadFilter()
    this.door.type = 'lowpass'
    this.door.frequency.value = NEAR_HZ
    this.door.connect(this.level)
    // The guitar goes through an old amplifier that trembles, and an alley that answers.
    this.guitar = ctx.createGain()
    this.guitar.gain.value = 0.72
    this.tremble = ctx.createOscillator()
    this.tremble.frequency.value = 6
    const depth = ctx.createGain()
    depth.gain.value = 0.28
    this.tremble.connect(depth).connect(this.guitar.gain)
    this.tremble.start()
    const alley = ctx.createDelay(0.5)
    alley.delayTime.value = 0.19
    const brick = ctx.createBiquadFilter()
    brick.type = 'lowpass'
    brick.frequency.value = 1700
    const back = ctx.createGain()
    back.gain.value = 0.34
    this.guitar.connect(this.door)
    this.guitar.connect(alley).connect(brick).connect(back)
    back.connect(alley)
    back.connect(this.door)
  }

  stop() {
    this.playing = false
  }

  /** Whether the run has been going for long enough to have changed its mind. */
  get settled() {
    return this.playing && this.synth.ctx.currentTime > this.began + 0.4
  }

  /** A run begins: from the top, but not always from the same bar. */
  top(id: PhaseId) {
    this.phase = id
    this.turning = null
    this.playing = false
    this.held = this.heat = this.ducked.till = 0
    this.gasped = false
    this.began = this.synth.ctx.currentTime
    this.loud(1, 0.02)
    this.step = (this.runs++ % 3) * 2 * STEPS
  }

  /** A new stretch: its line starts on the next beat. Says when that is. */
  turn(id: PhaseId): number {
    const left = (4 - (this.step % 4)) % 4
    this.turning = { id, step: this.step + left }
    return Math.max(this.next + left * this.gap, this.synth.ctx.currentTime)
  }

  /** Everybody stops, for so many seconds, and comes back in on the beat. */
  hold(long: number) {
    const now = this.synth.ctx.currentTime
    if (now + long <= this.held) return
    this.held = now + long
    this.gasped = long > 0.3
    this.loud(0, 0.012)
    this.level.gain.setTargetAtTime(FULL, this.held - 0.03, 0.006)
  }

  /** A knock on the head: for a moment it all comes from far away. */
  daze(long: number) {
    const now = this.synth.ctx.currentTime
    if (this.shut) return
    this.door.frequency.cancelScheduledValues(now)
    this.door.frequency.setTargetAtTime(430, now, 0.012)
    this.door.frequency.setTargetAtTime(NEAR_HZ, now + long, 0.14)
  }

  /** Steps back for a moment, for something louder. A small thing doesn't bring it forward again before a big one is over. */
  duck(to: number, long: number) {
    const now = this.synth.ctx.currentTime
    if (now < this.held || (now < this.ducked.till && to > this.ducked.to)) return
    this.ducked = { to, till: now + long }
    this.loud(to, 0.008)
    this.level.gain.setTargetAtTime(FULL, now + long, 0.11)
  }

  private loud(to: number, soon: number) {
    const now = this.synth.ctx.currentTime
    this.level.gain.cancelScheduledValues(now)
    this.level.gain.setTargetAtTime(to * FULL, now, soon)
  }

  /** Once a frame. Plays the next tenth of a second. */
  play(mood: Mood) {
    const now = this.synth.ctx.currentTime
    if (!this.playing) {
      this.playing = true
      this.next = now + 0.05
      this.step -= this.step % STEPS
    }
    if (mood.far !== this.shut) {
      this.shut = mood.far
      this.door.frequency.cancelScheduledValues(now)
      this.door.frequency.setTargetAtTime(mood.far ? FAR_HZ : NEAR_HZ, now, mood.far ? 0.16 : 0.05)
    }
    // After a pause nobody wants to hear what was missed.
    if (this.next < now) this.next = now + 0.02
    while (this.next < now + AHEAD) {
      if (this.step === this.turning?.step) {
        this.phase = this.turning.id
        this.turning = null
        this.step = 0
      }
      this.gap = 60 / (118 + 34 * mood.fast + 6 * mood.near) / 4
      // It warms up over a bar or so, and cools down the same way.
      const want = Math.min(1, 0.05 * mood.streak + 0.2 * mood.fast + 0.4 * mood.near + (mood.busy ? 0.15 : 0))
      this.heat += (want - this.heat) * 0.09
      if (this.step % 8 === 0) this.tremble.frequency.setTargetAtTime(0.75 / this.gap, now, 0.1)
      // After a long breath they all wait for the beat.
      if (this.next >= this.held && !(this.gasped && this.step % 4)) this.strike(mood)
      this.next += this.gap
      this.step++
    }
  }

  /** One step of it. */
  private strike({ streak, near, far }: Mood) {
    const { synth, door: to, guitar, gap, step, heat } = this
    const part = PARTS[this.phase]
    const i = step % STEPS
    const bar = Math.floor(step / STEPS)
    const at = this.next + (i % 2 ? gap * part.swing : 0)
    const shift = part.form[bar % part.form.length]
    const beat = i % 4 === 0
    // Nobody plays the same thing twice in quite the same way. Next door they take it easy.
    const hand = (far ? 0.6 : 0.9) + Math.random() * 0.2
    const back = this.gasped && beat
    if (back) this.gasped = false

    // Feet.
    const heel = back ? 'X' : part.heel[i]
    if (heel !== '.') synth.play('heel', at, (heel === 'X' ? 0.6 : 0.38) * hand, { rate: 0.94 + Math.random() * 0.08, to })
    // A heart that comes after the foot, when the spark is close.
    if (near > 0.45 && i % 8 === 2) synth.play('heel', at, 0.5 * near, { rate: 0.8, cut: 420, to })

    // Brushes.
    if (i % 8 === 0) synth.play('swirl', at, 0.07 * hand, { rate: 0.32 / Math.max(0.24, gap * 3.4), to })
    const brush = part.brush[i]
    if (brush !== '.' && (bar > 0 || step > 8)) synth.play('brush', at, (brush === 'X' ? 0.32 : 0.14) * hand, { rate: 0.95 + Math.random() * 0.1, to })
    const often = part.taps * (0.45 + heat)
    if (i % 4 === 2 || (often > 0.6 && i % 2 === 0 && !beat) || (often > 0.95 && i % 2 === 1)) synth.play('tap', at, (i % 4 === 2 ? 0.16 : 0.085) * hand, { rate: 0.92 + Math.random() * 0.16, to })

    // The bell counts the bars, and leans on every fourth.
    if (i === 0 || back) synth.sing('bell', at, note(shift, HIGH), (bar % 4 === 0 || back ? 0.2 : 0.09) * hand, { to })

    // The bass.
    const n = part.bass[i]
    if (n !== null) {
      synth.sing('bass', at, note(n + shift), (beat ? 0.29 : 0.24) * hand, { long: Math.min(0.42, gap * wait(part.bass, i, 4) * 0.92), to })
    } else if (heat > 0.55 && i % 4 === 3) synth.sing('bass', at, note(shift + 12), 0.12 * hand, { long: 0.05, to })

    // The guitar: it says something, waits, answers, and now and then leaves it alone.
    const phrase = Math.floor(bar / 4)
    const talks = bar % 2 === 0 && (phrase % 3 !== 2 || heat > 0.6)
    const riff = part.riff[(bar >> 1) % 2]
    const says = talks ? riff[i] : null
    if (says !== null) {
      const long = gap * wait(riff, i, 9)
      synth.sing('guitar', at, note(says + shift, HIGH), 0.44 * hand, { long, to: guitar })
      if (heat > 0.5) synth.sing('guitar', at + 0.012, note(says + shift - 12, HIGH), 0.24 * hand, { long: long * 0.6, to: guitar })
    }
    // On a streak it chops along on the off beat, then runs.
    if (streak >= 5 && !talks && (i === 6 || i === 14)) for (const k of [0, 7]) synth.sing('guitar', at + k * 0.0012, note(shift + k, HIGH / 2), 0.2, { long: 0.09, to: guitar })
    if (streak >= 9 && !talks) synth.sing('guitar', at, note(this.phase === 'margin' ? 0 : RUN[(i + bar * 3) % STEPS] + shift, HIGH), 0.1 * hand, { long: 0.1, cut: 2600, to: guitar })
    // Half a tone that wants to go home, over and over: it is right behind.
    if (near > 0.55 && i % 4 === 2) synth.sing('guitar', at, note(i % 8 === 2 ? 1 : 0, HIGH), 0.2 * near, { long: 0.14, to: guitar })
  }
}
