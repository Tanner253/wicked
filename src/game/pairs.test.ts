import { describe, expect, it } from 'vitest'
import { Rng } from '@/demo/rng'
import { LOOK, play } from './bot'
import { CourseMaker } from './generator'
import { newRun } from './physics'
import * as T from './tune'

/**
 * generator.test.ts passes each pattern after itself. This is any of them
 * straight after any other, which is what a run is made of: what one leaves
 * behind, a fall, a rise or some lost ground, must never be too much for the next.
 */
const COARSE = { ...LOOK, every: 8 }
const A_SPEED = 64

describe('any pattern can be passed straight after any other', () => {
  it.each([T.SPEED_MIN, 460, 580, 700, T.SPEED_MAX * 1.07])('at %i', v => {
    const rng = new Rng(Math.round(v))
    for (let n = 0; n < A_SPEED; n++) {
      const [a, b] = [rng.pick(CourseMaker.patterns), rng.pick(CourseMaker.patterns)]
      const seed = 1 + Math.floor(rng.next() * 1e6)
      const maker = new CourseMaker({ seed, speed: () => v, hardness: () => Math.min(1, (v - T.SPEED_MIN) / (T.SPEED_MAX - T.SPEED_MIN)) })
      maker.lay(a)
      maker.lay(b)
      const to = maker.end
      for (let i = 0; i < 3; i++) maker.lay('hop')
      const { ok, run } = play(maker.course, newRun(maker.course), to, COARSE)
      expect(ok, `${a}, then ${b}, seed ${seed}, stopped at ${Math.round(run.x)}: ${run.cause ?? run.lastHit ?? run.mode}`).toBe(true)
    }
  }, 60_000)
})
