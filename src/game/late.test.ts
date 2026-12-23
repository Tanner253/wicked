import { describe, expect, it } from 'vitest'
import { CourseMaker } from './generator'
import { newRun, step } from './physics'
import { PACE, block, candle, flat, go, lay, often, wall, type Held } from './rig'
import * as T from './tune'
import type { Input, Run } from './types'

/** The foot of the wall is reached after this long: 400 less half a body, from 60. */
const AT = (400 - T.BODY.half - 60) / PACE
/** Into the air just before a wall, then a kick this long after touching it. */
const over = (h: number, wait: number, hold = 0.02) => {
  let touched = -1
  const run = newRun(wall(h))
  const course = wall(h)
  let [top, late] = [0, 0]
  for (let i = 0; i < 3 / T.DT && run.mode !== 'dead' && run.x < 700; i++) {
    if (run.mode === 'wall' && touched < 0) touched = run.t
    const jump = i === Math.round((AT - 0.12) / T.DT) || (touched > 0 && run.t - touched >= wait && run.t - touched < wait + T.DT)
    const input: Input = { jump, hold: touched < 0 || (run.t - touched >= wait && run.t - touched < wait + hold), down: false, downHold: false, fire: false }
    step(course, run, input)
    top = Math.max(top, run.y)
    late = Math.max(late, run.late)
  }
  return { over: run.y >= h, top, late }
}

describe('kicking off a wall', () => {
  it('gets over either way, but a clean one loses far less ground', () => {
    const [clean, slow] = [over(300, 0.05), over(300, T.CLEAN_S + 0.12)]
    expect([clean.over, slow.over]).toEqual([true, true])
    expect(clean.late).toBeLessThan(slow.late * 0.8)
  })

  it('a clean one goes higher with the key held', () => {
    expect(over(250, 0.05, 0.4).top).toBeGreaterThan(over(250, 0.05).top + 50)
  })

  it('a clean one is a breakout, and is paid as one', () => {
    const { tricks, of } = go(wall(250), 1.4, [['jump', AT - 0.12, AT + 0.02], ['jump', AT + 0.06, AT + 0.4]])
    expect(tricks).toContain('breakout')
    expect(of('trick')[0].points).toBe(T.POINTS.breakout)
  })

  it('hammering the key is not a clean one', () => {
    const { tricks } = go(wall(250), 1.4, often('jump', AT - 0.2, 0.04, 12))
    expect(tricks).toContain('kick')
    expect(tricks).not.toContain('breakout')
  })
})

describe('nobody climbs for ever', () => {
  it.each([0.1, 0.14, 0.2, 0.3])('up one wall, kicking every %f s', every => {
    const { run, high } = go(wall(40_000), 20, often('jump', AT - 0.1, every, 200, every * 0.7))
    expect(run.cause).toBe('edge')
    expect(run.t).toBeLessThan(AT + 2)
    expect(high).toBeLessThan(600)
  })

  it.each([0.1, 0.14, 0.2, 0.3])('or up between two, kicking every %f s', every => {
    const shaft = lay([candle(0, 0, 400), candle(9, 240, 80, 40_000, { bottom: 150, role: 'hang' }), candle(1, 400, 9_000, 40_000, { bottom: -200 })].sort((a, b) => a.x - b.x))
    const { run, high } = go(shaft, 20, often('jump', AT - 0.1, every, 200, every * 0.7))
    expect(run.cause).toBe('edge')
    expect(high).toBeLessThan(900)
  })
})

describe('the chart never waits', () => {
  /** How far the chart has come on every step: what was run, and what was lost. */
  const chart = (keys: Held[], h: number, given: Partial<Run> = {}, rest = {}) => {
    const steps: { by: number; late: number }[] = []
    let last = { x: 60, late: 0 }
    const { run } = go(wall(h, rest), 3, keys, given, r => {
      steps.push({ by: (r.x - last.x + r.late - last.late) / T.DT, late: r.late - last.late })
      last = { x: r.x, late: r.late }
    })
    return { run, steps }
  }

  it('goes by at full speed all the while somebody is held up, on a wall or off one', () => {
    const { steps } = chart([['jump', AT - 0.12, AT], ['jump', AT + 0.25, AT + 0.3]], 330)
    const held = steps.filter(s => s.late > 0)
    expect(held.length).toBeGreaterThan(50)
    // The last step to a wall may be a short one.
    for (const { by } of held.slice(1)) expect(by).toBeCloseTo(PACE, 0)
  })

  it('goes by at full speed through a trip and a stop loss', () => {
    const blocks = [block('low', 150, 0), block('stop', 360, 20, { skin: 'stop', w: 50, h: 50 })]
    const { run, steps } = chart([], 0, {}, { blocks })
    expect(run.stumbles).toBe(2)
    const held = steps.filter(s => s.late > 0)
    expect(held.length).toBeGreaterThan(60)
    for (const { by } of held) expect(by).toBeCloseTo(PACE, 0)
  })

  it('ends the run exactly when somebody has been carried off the screen', () => {
    const { run, steps } = chart([], 200)
    expect(run.cause).toBe('edge')
    expect(run.t).toBeCloseTo(AT + T.LATE_MAX / PACE, 1)
    expect(run.late).toBeGreaterThanOrEqual(T.LATE_MAX)
    expect(run.late - steps[steps.length - 1].late).toBeLessThan(T.LATE_MAX)
  })

  it('gives the ground back to whoever runs on, a bit at a time', () => {
    const { run, steps } = chart([], -1, { late: 200 })
    expect(run.late).toBe(0)
    for (const { late } of steps.slice(1)) expect(Math.abs(late)).toBeLessThanOrEqual(T.LATE_BACK * PACE * T.DT + 1e-6)
  })

  it('forgives being carried off once, with diamond hands', () => {
    const { run, of } = go(lay([candle(0, 0, 400), candle(1, 400, 92, 200, { bottom: -200 }), candle(2, 498, 900, 200), candle(3, 1_404, 900, 200), candle(4, 2_310, 9_000, 200)]), 3.2, [], { diamond: true })
    expect(of('save')).toHaveLength(1)
    expect(run).toMatchObject({ mode: 'run', diamond: false })
  })

  it('no trip alone throws anybody off, however fast it goes', () => {
    const fast = T.SPEED_MAX * 1.1
    for (const kind of ['low', 'stop'] as const) {
      let most = 0
      go({ ...lay([flat()], { blocks: [block(kind, 400, 0, { h: 60 })] }), speed: () => fast }, 2, [], {}, r => (most = Math.max(most, r.late)))
      expect(most, kind).toBeGreaterThan(50)
      expect(most, kind).toBeLessThan(T.lateMax(fast) * 0.7)
    }
  })
})

describe('no wall asks for faster hands than people have', () => {
  /** Jumps a fifth of a second before a wall, and kicks 0.15 s after every touch. */
  const climbs = (id: 'wall' | 'chimney' | 'above', v: number, seed: number, hard = Math.min(1, T.quickness(v))) => {
    const maker = new CourseMaker({ seed, speed: () => v, hardness: () => hard })
    maker.lay(id)
    const { course } = maker
    const face = course.candles.find((c, i) => i > 0 && c.role === 'road' && c.top - 200 > course.candles[0].top)!
    const run = newRun(course)
    let [touched, pressed] = [-1, -9]
    while (run.mode !== 'dead' && run.x < face.x + 100) {
      const on = run.mode === 'wall' || run.stuck
      if (!on) touched = -1
      else if (touched < 0) touched = run.t
      const jump = on ? run.t - touched >= 0.15 && run.t - pressed > 0.1 : pressed < 0 && face.x - T.BODY.half - run.x <= 0.2 * v
      if (jump) pressed = run.t
      step(course, run, { jump, hold: run.t - pressed < 0.3, down: false, downHold: false, fire: false })
    }
    return run.mode !== 'dead'
  }
  it.each([T.SPEED_MIN, 520, 640, 760, 880, T.SPEED_FAST, 1150, T.SPEED_MAX])('at %i', v => {
    for (const id of ['wall', 'chimney', 'above'] as const) for (let seed = 1; seed <= 20; seed++) expect(climbs(id, v, seed), `${id}, seed ${seed}`).toBe(true)
  })
  it('nor the tall ones, which only come early on', () => {
    for (let seed = 1; seed <= 60; seed++) expect(climbs('wall', 610, seed, 0.5), `seed ${seed}`).toBe(true)
  })
})
