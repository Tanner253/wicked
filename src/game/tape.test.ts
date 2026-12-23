import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Bot, LOOK } from './bot'
import { cos, doublings, exp, sin } from './exact'
import { CourseMaker } from './generator'
import { newRun, step } from './physics'
import { Recorder, pack, replay, unpack, type Tape } from './tape'
import { RULES } from './tune'
import type { Input } from './types'

/** Somebody who plays well for a while and then lets go of everything. */
function played(seed: number, lesson: boolean, seconds: number) {
  const maker = new CourseMaker({ seed, lesson })
  const run = newRun((maker.extend(5_000), maker.course))
  const bot = new Bot(maker.course, { ...LOOK, budget: 8_000 }, true)
  const recorder = new Recorder()
  const none: Input = { jump: false, hold: false, down: false, downHold: false, fire: false }
  while (run.mode !== 'dead') {
    // Laid in other pieces than the replay does: it must not matter.
    maker.extend(run.x + 4_000)
    const input = run.t < seconds ? bot.next(run) : none
    recorder.note(input)
    step(maker.course, run, input)
  }
  const tape: Tape = { rules: RULES, seed, lesson, keys: recorder.keys }
  return { tape, run }
}

describe('a tape of a run', () => {
  it.each([[1, true, 24], [2, false, 30], [77, false, 12], [1234567, false, 40]] as const)('plays out exactly the same (%i)', (seed, lesson, seconds) => {
    const { tape, run } = played(seed, lesson, seconds)
    // How far down its lists the run had looked depends on how much was laid at the time, and changes nothing.
    const places = { ii: 0, bi: 0, ci: 0, ri: 0 }
    expect({ ...replay(tape), ...places }).toEqual({ ...run, ...places })
    expect(unpack(pack(tape.keys))).toEqual(tape.keys)
  })

  it('is worth nothing once somebody has been at it', () => {
    const { tape, run } = played(5, false, 14)
    const other = replay({ ...tape, seed: 6 })
    expect(other?.score).not.toBe(run.score)
    expect(replay({ ...tape, rules: RULES + 1 })).toBeNull()
    expect(replay({ ...tape, keys: [...tape.keys, 1] })).toBeNull()
    // Keys pressed after the end.
    expect(replay({ ...tape, keys: [...tape.keys, 50_000, 1] })).toBeNull()
    expect(unpack('not a tape!')).toBeNull()
  })
})

describe('arithmetic that is the same everywhere', () => {
  it('is right', () => {
    for (let x = -9; x < 9; x += 0.173) {
      expect(sin(x)).toBeCloseTo(Math.sin(x), 11)
      expect(cos(x)).toBeCloseTo(Math.cos(x), 11)
      expect(exp(x) / Math.exp(x)).toBeCloseTo(1, 11)
    }
    expect(exp(-900)).toBe(0)
    expect([1, 2, 4, 8].map(doublings)).toEqual([0, 1, 2, 3])
  })

  it('is all the rules use', () => {
    for (const file of ['physics', 'generator', 'tune', 'tape']) {
      const code = readFileSync(new URL(`./${file}.ts`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*/g, '')
      expect(code.match(/Math\.(?!PI|abs|min|max|floor|ceil|round|sqrt|sign|trunc)\w+|\*\*/g), file).toBeNull()
    }
  })
})
