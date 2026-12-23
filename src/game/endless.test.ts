import { describe, expect, it } from 'vitest'
import { LOOK, play } from './bot'
import { CourseMaker } from './generator'
import { newRun } from './physics'
import * as T from './tune'

/**
 * Proof that the course can always be passed, however long it gets. The bot
 * plays with the game's own physics and may only press on every eighth step,
 * 15 times a second: a way through that it finds never hangs on a single
 * frame. A trip, a fall or the spark catching up counts as a failure.
 */
const COARSE = { ...LOOK, every: 8 }

const course = (seed: number, to: number, lesson = false) => {
  const maker = new CourseMaker({ seed, lesson })
  maker.extend(to + 3_000)
  return maker.course
}

describe('long courses can be passed, whatever the seed', () => {
  // 100,000 is two minutes of running, by when it has got to 1,000.
  const seeds = Array.from({ length: 40 }, (_, i) => 1 + i * 7_919)
  it.each(seeds)('seed %i', seed => {
    const c = course(seed, 100_000)
    const { ok, run } = play(c, newRun(c), 100_000, COARSE)
    expect(ok, `stopped at ${Math.round(run.x)}: ${run.cause ?? run.lastHit ?? run.mode}`).toBe(true)
  })

  it.each([300_000, 1_300_000])('and so can what comes %i further out, where hardly anybody gets', far => {
    for (const seed of [5, 77, 4_242, 90_001]) {
      const maker = new CourseMaker({ seed, speed: x => T.speedAt(x + far), hardness: () => 1 })
      maker.extend(43_000)
      const { ok, run } = play(maker.course, newRun(maker.course), 40_000, COARSE)
      expect(ok, `seed ${seed} stopped at ${Math.round(run.x)}: ${run.cause ?? run.lastHit ?? run.mode}`).toBe(true)
    }
  })

  it('and so can the first run, with its lesson', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const c = course(seed, 14_000, true)
      expect(play(c, newRun(c), 14_000, COARSE).ok, `seed ${seed}`).toBe(true)
    }
  })
})
