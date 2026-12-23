import { CourseMaker } from './generator'
import { newRun, step } from './physics'
import { DT, RULES } from './tune'
import type { Input, Run } from './types'

/**
 * A run, written down as the course it was on and every key pressed. The rules
 * play out the same everywhere, so whoever has the tape can run it again and
 * see for themselves what it scored.
 */
export interface Tape {
  rules: number
  seed: number
  lesson: boolean
  /** Pairs: steps since the last pair, and what was pressed. */
  keys: number[]
}

/** What is held stays held until the next pair; a press lasts one step. */
const HELD = 0b01010
const mask = (i: Input): number => (i.jump ? 1 : 0) | (i.hold ? 2 : 0) | (i.down ? 4 : 0) | (i.downHold ? 8 : 0) | (i.fire ? 16 : 0)

export class Recorder {
  readonly keys: number[] = []
  private held = 0
  private since = 0

  /** Before every step. */
  note(input: Input) {
    const now = mask(input)
    if (now !== this.held) {
      this.keys.push(this.since, now)
      this.since = 0
      this.held = now & HELD
    }
    this.since++
  }
}

/** Nobody has ever lasted this long. */
const LONGEST_S = 20 * 60
/** With no more keys to press, every run is over well before this. */
const AFTER_S = 90

/** Plays a tape to its end. Null when it isn't one, or when nothing ends it. */
export function replay(tape: Tape): Run | null {
  const { keys } = tape
  if (tape.rules !== RULES || keys.length % 2 || keys.some(k => !Number.isInteger(k) || k < 0)) return null
  const maker = new CourseMaker({ seed: tape.seed, lesson: tape.lesson })
  maker.extend(5_000)
  const run = newRun(maker.course)
  const input: Input = { jump: false, hold: false, down: false, downHold: false, fire: false }
  let [at, wait, held, quiet] = [0, keys.length ? keys[0] : Infinity, 0, 0]
  for (let i = 0; i < LONGEST_S / DT && quiet < AFTER_S / DT; i++) {
    let now = held
    if (wait === 0) {
      now = keys[at + 1]
      at += 2
      wait = at < keys.length ? keys[at] : Infinity
      if (wait === 0) return null
    }
    if (at >= keys.length) quiet++
    wait--
    held = now & HELD
    input.jump = (now & 1) > 0
    input.hold = (now & 2) > 0
    input.down = (now & 4) > 0
    input.downHold = (now & 8) > 0
    input.fire = (now & 16) > 0
    if (i % 60 === 0) maker.extend(run.x + 6_000)
    step(maker.course, run, input)
    if (run.mode === 'dead') return at >= keys.length ? run : null
  }
  return null
}

const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

/** Six bits a letter: five of number, and whether there is more of it. */
export function pack(keys: readonly number[]): string {
  let out = ''
  for (let i = 0; i < keys.length; i += 2) {
    let n = keys[i] * 32 + keys[i + 1]
    while (n > 31) {
      out += DIGITS[32 + (n % 32)]
      n = Math.floor(n / 32)
    }
    out += DIGITS[n]
  }
  return out
}
export function unpack(text: string): number[] | null {
  const keys: number[] = []
  let [n, by] = [0, 1]
  for (const c of text) {
    const v = DIGITS.indexOf(c)
    if (v < 0 || by > 33_554_432) return null
    n += (v % 32) * by
    if (v >= 32) by *= 32
    else {
      keys.push(Math.floor(n / 32), n % 32)
      ;[n, by] = [0, 1]
    }
  }
  return by === 1 ? keys : null
}
