import { describe, expect, it } from 'vitest'
import { LOOK, play } from './bot'
import { CourseMaker } from './generator'
import { newRun } from './physics'
import * as T from './tune'

/** Presses only land on every eighth step, 15 times a second: a way through never hangs on a single frame. */
const COARSE = { ...LOOK, every: 8 }

/** The top speed, in the fastest stretch there is. */
const FASTEST = T.SPEED_MAX * 1.1

const course = (seed: number, to: number, lesson = false) => {
  const maker = new CourseMaker({ seed, lesson })
  maker.extend(to + 3_000)
  return maker.course
}

describe('every pattern can be passed at every speed', () => {
  const speeds = [T.SPEED_MIN, 500, 600, 720, 850, T.SPEED_FAST, 1150, T.SPEED_MAX, FASTEST]
  it.each(CourseMaker.patterns)('%s', id => {
    for (const v of speeds)
      for (const seed of [11, 22, 33]) {
        const maker = new CourseMaker({ seed, speed: () => v, hardness: () => Math.min(1, T.quickness(v)) })
        maker.lay(id)
        maker.lay(id)
        const to = maker.end
        // Somewhere to run on to, so the last one is judged like the first.
        for (let i = 0; i < 3; i++) maker.lay('hop')
        const { ok, run } = play(maker.course, newRun(maker.course), to, COARSE)
        expect(ok, `${id} at ${v} with seed ${seed} stopped at ${Math.round(run.x)}: ${run.cause ?? run.lastHit ?? run.mode}`).toBe(true)
      }
  })
})

describe('where the road splits', () => {
  const split = (v: number, seed: number) => {
    const maker = new CourseMaker({ seed, speed: () => v, hardness: () => Math.min(1, T.quickness(v)) })
    maker.lay('routes')
    const to = maker.end
    for (let i = 0; i < 3; i++) maker.lay('hop')
    const planks = maker.course.candles.filter(c => c.role === 'ledge')
    return { course: maker.course, to, from: planks[0].x, end: planks[planks.length - 1].x + planks[planks.length - 1].w }
  }
  it.each([T.SPEED_MIN, 640, 840, T.SPEED_FAST, 1150, FASTEST])('both ways can be passed at %i', v => {
    for (const seed of [1, 2, 3, 4]) {
      const low = split(v, seed)
      // Without the planks there is only the low way.
      low.course.candles = low.course.candles.filter(c => c.role !== 'ledge')
      expect(play(low.course, newRun(low.course), low.to, COARSE).ok, `below, seed ${seed}`).toBe(true)
      const high = split(v, seed)
      // Without the road underneath, falling off is the end.
      high.course.candles = high.course.candles.filter(c => c.role === 'ledge' || c.x + c.w < high.from + 0.1 * v || c.x > high.end)
      const { ok, run } = play(high.course, newRun(high.course), high.to, COARSE)
      expect(ok, `above, seed ${seed}, stopped at ${Math.round(run.x)} of ${Math.round(high.from)}-${Math.round(high.end)}: ${run.cause ?? run.lastHit ?? run.mode}`).toBe(true)
    }
  })

  it('pays more up above', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const { course, from, end } = split(500, seed)
      const deck = course.candles.find(c => c.role === 'ledge')!.top
      const inside = course.items.filter(i => i.x > from && i.x < end)
      expect(inside.filter(i => i.kind === 'bar').length).toBeGreaterThan(1)
      expect(inside.every(i => i.y > deck)).toBe(true)
    }
  })
})

describe('how a course is laid', () => {
  it('is the same for the same seed, however it is asked for', () => {
    const a = new CourseMaker({ seed: 5 })
    const b = new CourseMaker({ seed: 5 })
    a.extend(20_000)
    for (let x = 500; x <= 20_000; x += 500) b.extend(x)
    expect({ ...a.course, speed: null }).toEqual({ ...b.course, speed: null })
  })

  it('is in order, numbered, and stands every obstacle on something that stays put', () => {
    for (const seed of [3, 4, 5]) {
      const { candles, blocks, items, ropes } = course(seed, 60_000)
      for (const list of [candles, blocks, items, ropes]) for (let i = 1; i < list.length; i++) expect(list[i].x >= list[i - 1].x && list[i].id > list[i - 1].id).toBe(true)
      for (const b of blocks) {
        const under = candles.filter(c => c.role === 'road' && c.x < b.x + b.w && c.x + c.w > b.x)
        expect(under.length).toBeGreaterThan(0)
        expect(under.every(c => c.kind === 'solid')).toBe(true)
      }
    }
  })

  it('brings in every kind of candle, hazard and power-up', () => {
    const seen = new Set<string>()
    for (let seed = 1; seed <= 40; seed++) {
      const c = course(seed, 60_000)
      for (const x of [...c.candles, ...c.items]) seen.add(x.kind)
      for (const b of c.blocks) seen.add(b.skin)
      expect(c.phases.length).toBeGreaterThan(5)
    }
    for (const kind of ['red', 'green', 'god', 'spring', 'bar', 'rug', 'diamond', 'cat', 'leverage', 'copium', 'dot', 'wick', 'strike', 'trap', 'gas', 'fud', 'sandwich', 'resistance', 'stop', 'keg', 'pistol', 'shotgun', 'launcher', 'laser', 'hammer', 'wallet']) expect(seen).toContain(kind)
  })

  it('opens differently, and turns a corner every quarter of a minute or so', () => {
    const openings = new Set<string>()
    const orders = new Set<string>()
    for (let seed = 1; seed <= 24; seed++) {
      const { phases } = course(seed, 60_000)
      openings.add(phases[0].name)
      orders.add(phases.map(p => p.id).join())
      for (let i = 1; i < phases.length; i++) expect(phases[i].id).not.toBe(phases[i - 1].id)
    }
    expect(openings.size).toBe(3)
    expect(orders.size).toBe(24)
  })

  it('ends a crash with a dead cat', () => {
    let crashes = 0
    for (let seed = 1; seed <= 30; seed++) {
      const { phases, candles } = course(seed, 80_000)
      phases.forEach((p, i) => {
        if (p.id !== 'crash' || !phases[i + 1]) return
        crashes++
        const inside = candles.filter(c => c.x > p.x && c.x < phases[i + 1].x)
        expect(inside.filter(c => c.kind === 'spring')).toHaveLength(1)
        expect(inside.filter(c => c.kind === 'red').length).toBeGreaterThan(7)
        expect(inside[inside.length - 1].top).toBeLessThan(inside[0].top - 300)
      })
    }
    expect(crashes).toBeGreaterThan(6)
  })

  it('changes pace smoothly, and is never slower for being later', () => {
    const { phases, speed } = course(9, 60_000)
    expect(new Set(phases.map(p => p.pace)).size).toBeGreaterThan(3)
    for (let x = 0; x < 60_000; x += 40) {
      expect(Math.abs(speed(x + 40) - speed(x))).toBeLessThan(22)
      expect(speed(x)).toBeLessThanOrEqual(FASTEST)
    }
  })

  it('gets faster for ever, but never past its limit', () => {
    expect(T.speedAt(0)).toBe(T.SPEED_MIN)
    expect(T.speedAt(100_000)).toBeGreaterThan(T.SPEED_FAST)
    for (let x = 0; x < 2_000_000; x += 20_000) expect(T.speedAt(x + 20_000)).toBeGreaterThan(T.speedAt(x))
    expect(T.speedAt(1e9)).toBeLessThanOrEqual(T.SPEED_MAX)
  })
})
