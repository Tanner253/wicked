import * as T from './tune'
import { IDLE, step, target } from './physics'
import type { Course, Input, Item, Run } from './types'

/**
 * Plays the game by looking ahead with the real physics. The tests use it to
 * prove a course can be passed; the start screen uses it to show one being run.
 */

export type Move = 'tap' | 'half' | 'full' | 'duck' | 'long'
export interface Press {
  /** Steps from now. */
  at: number
  move: Move
}

/** How many steps each move holds its key for. */
const HOLD: Record<Move, number> = { tap: 6, half: 20, full: 48, duck: 4, long: 84 }
const JUMPS: readonly Move[] = ['full', 'half', 'tap']
const isJump = (m: Move) => m === 'tap' || m === 'half' || m === 'full'

export interface Keys {
  jumpFor: number
  downFor: number
}

/** The input for one step, given what is pressed on it and what is still held. */
export function press(keys: Keys, move: Move | null): Input {
  const jump = move !== null && isJump(move)
  const down = move !== null && !jump
  if (jump) keys.jumpFor = HOLD[move]
  if (down) keys.downFor = HOLD[move]
  const input = { jump, hold: keys.jumpFor > 0, down, downHold: keys.downFor > 0, fire: false }
  keys.jumpFor = Math.max(0, keys.jumpFor - 1)
  keys.downFor = Math.max(0, keys.downFor - 1)
  return input
}

export interface Look {
  /** Presses only land on every n-th step: the coarser, the more room for error a plan has. */
  every: number
  /** How many steps ahead a plan must stay clean. */
  ahead: number
  /** How many presses a plan may have. */
  depth: number
  /** Gives up after this many simulated steps. */
  budget: number
}

export const LOOK: Look = { every: 6, ahead: 150, depth: 5, budget: 120_000 }

/** Something went wrong between two moments of a run. */
const spoiled = (a: Run, b: Run) => b.mode === 'dead' || b.stumbles > a.stumbles || (a.diamond && !b.diamond)

/** Hanging on a wall, or held up at the foot of one: a press is needed, though nothing has gone wrong yet. */
const waiting = (s: Run) => s.stuck || (s.mode === 'wall' && s.vy <= 0 && s.t - s.since > 0.16)

/** Holding on to the side of a gap that should have been jumped. */
const inPit = (s: Run) => s.mode === 'wall' && s.y < s.stood - 12

/**
 * A list of presses that keeps the run clean for `ahead` steps, or null when
 * there is none on this grid of moments.
 */
export function plan(course: Course, from: Run, held: Keys, look: Look = LOOK): Press[] | null {
  // First the way a good player would go. Climbing out of a gap and diving are for when that fails.
  return seek(course, from, held, look, true) ?? seek(course, from, held, look, false)
}

/** An airdrop that comes past while this plan runs, and is still shut. */
function crate(course: Course, s: Run, look: Look): Item | null {
  const [from, to] = [s.x + 30, s.x + look.ahead * T.DT * course.speed(s.x) * 0.9]
  for (let i = s.ii; i < course.items.length && course.items[i].x < to; i++) {
    const it = course.items[i]
    if (it.kind === 'airdrop' && it.x > from && !s.opened.includes(it.pack!)) return it
  }
  return null
}

/** `want` is a crate the plan may not go past without opening. */
function seek(course: Course, from: Run, held: Keys, look: Look, tidy: boolean, want: Item | null = null): Press[] | null {
  let spent = 0
  const goal = from.x + look.ahead * T.DT * course.speed(from.x) * 0.4
  const dead = new Set<string>()
  const missed = (s: Run) => want !== null && s.x > want.x + 30 && !s.opened.includes(want.pack!)
  const search = (start: Run, keys: Keys, at: number, depth: number, end: number): Press[] | null => {
    const key = `${at}|${Math.round(start.x / 3)}|${Math.round(start.y / 4)}|${Math.round(start.vy / 40)}|${start.mode}|${depth}`
    if (dead.has(key)) return null
    // Run on without touching anything, and note each moment a press could go.
    const s: Run = { ...start }
    const k: Keys = { ...keys }
    const moments: { at: number; s: Run; k: Keys }[] = []
    let i = at
    // A plan has to end with both feet down, further along: hanging in the air over a gap is not a way out.
    const settled = () => i >= end && (s.mode === 'run' || s.mode === 'slide') && s.x > goal
    // Thrown off the great stick it is a long way down.
    const most = () => end + (s.mode === 'climb' || s.mode === 'fly' ? 460 : 220)
    for (; !settled() && i < most(); i++) {
      if (i % look.every === 0) moments.push({ at: i, s: { ...s }, k: { ...k } })
      step(course, s, press(k, null))
      spent++
      if (spoiled(start, s) || waiting(s) || (tidy && inPit(s)) || missed(s)) break
    }
    if (settled() && !missed(s)) return []
    if (depth === 0 || spent > look.budget || i >= most()) return null
    if (waiting(s) && s.mode !== 'dead' && !(tidy && inPit(s))) moments.push({ at: i + 1, s: { ...s }, k: { ...k } })
    // Just before the last moment is tried first, then further out: that is where a person aims, and where vaults are.
    const aim = i - 14
    moments.sort((a, b) => Math.abs(a.at - aim) - Math.abs(b.at - aim))
    for (const m of moments) {
      const { at: when, s: then, k: down } = m
      const options: Move[] = then.mode === 'air' ? [...(then.coyote > 0 || then.cats > 0 ? JUMPS : []), ...(tidy ? [] : (['duck'] as const))] : then.mode === 'wall' || then.mode === 'swing' ? ['full'] : then.mode === 'fly' || then.mode === 'climb' ? [] : [...JUMPS, 'duck', 'long']
      for (const move of options) {
        const next: Run = { ...then }
        const nk: Keys = { ...down }
        step(course, next, press(nk, move))
        spent++
        if (spoiled(then, next)) continue
        const rest = search(next, nk, when + 1, depth - 1, end)
        if (rest) return [{ at: when, move }, ...rest]
        if (spent > look.budget) return null
      }
    }
    dead.add(key)
    return null
  }
  return search(from, held, 0, look.depth, look.ahead)
}

/** A player that plans, then follows the first part of the plan, then plans again. */
export class Bot {
  readonly keys: Keys = { jumpFor: 0, downFor: 0 }
  private queue: Press[] = []
  private age = 0
  /** Set when no clean way was found: the course, or the plan before it, painted the bot into a corner. */
  lost = false

  constructor(
    private readonly course: Course,
    private readonly look: Look = LOOK,
    /** Uses what it picks up. It plans as if it had nothing, so a miss costs nothing. */
    private readonly armed = false,
  ) {}

  /** The input for this step. Call once per step, before stepping. */
  next(s: Run): Input {
    if (s.mode === 'dead') return IDLE
    if (this.age >= this.look.ahead * 0.4 || (this.age === 0 && this.queue.length === 0)) this.replan(s)
    const due = this.queue.length > 0 && this.queue[0].at <= this.age ? this.queue.shift()! : null
    this.age++
    const input = press(this.keys, due?.move ?? null)
    if (this.armed && s.cool <= 0 && (s.weapon || s.sticks > 1)) {
      const at = target(this.course, s, s.weapon === 'hammer' ? T.HAMMER_REACH - 10 : 330)
      input.fire = at !== null && s.shots.length === 0
    }
    return input
  }

  private replan(s: Run) {
    // Presents are worth a jump, as long as it is a clean one.
    const want = this.armed ? crate(this.course, s, this.look) : null
    const treat = want && seek(this.course, s, { ...this.keys }, { ...this.look, budget: Math.min(this.look.budget, 9_000) }, true, want)
    const found = treat ?? plan(this.course, s, { ...this.keys }, this.look)
    this.lost = found === null
    if (found) this.queue = found
    else this.queue = this.queue.map(p => ({ ...p, at: p.at - this.age })).filter(p => p.at >= 0)
    this.age = 0
  }
}

/** Runs a course from a given run until it reaches `to`, or something goes wrong. */
export function play(course: Course, s: Run, to: number, look: Look = LOOK): { run: Run; ok: boolean } {
  const bot = new Bot(course, look)
  // Going nowhere for this long counts as stuck.
  const patience = 4 / T.DT
  let [far, since] = [s.x, 0]
  while (s.x < to && since < patience) {
    const before = s.stumbles
    step(course, s, bot.next(s))
    if (s.mode === 'dead' || s.stumbles > before) return { run: s, ok: false }
    if (s.x > far + 1) [far, since] = [s.x, 0]
    else since++
  }
  return { run: s, ok: s.x >= to }
}
