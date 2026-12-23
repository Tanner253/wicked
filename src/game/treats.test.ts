import { describe, expect, it } from 'vitest'
import { Bot, LOOK, play } from './bot'
import { CourseMaker } from './generator'
import { newRun, step, topOf } from './physics'
import * as T from './tune'
import type { Candle, Course, GameEvent, Input, Run } from './types'

/** The good things in the course: airdrops, euphoria, green stretches and the great stick. */

const COARSE = { ...LOOK, every: 8 }
const FASTEST = T.SPEED_MAX * 1.1
const SPEEDS = [T.SPEED_MIN, 500, 600, 720, 850, T.SPEED_FAST, 1150, T.SPEED_MAX, FASTEST]
const NONE: Input = { jump: false, hold: false, down: false, downHold: false, fire: false }

const candle = (id: number, x: number, w: number, top = 0, extra: Partial<Candle> = {}): Candle => ({ id, x, w, top, bottom: top - 300, kind: 'solid', role: 'road', n: id, lift: 0, to: null, label: null, ...extra })
const lay = (candles: Candle[], rest: Partial<Course> = {}): Course => ({ candles, blocks: [], ropes: [], items: [], signs: [], roofs: [], phases: [], speed: () => 400, ...rest })

/** One pattern by itself at a fixed speed, and some road after it. */
function only(id: (typeof CourseMaker.patterns)[number], v: number, seed: number) {
  const maker = new CourseMaker({ seed, speed: () => v, hardness: () => Math.min(1, T.quickness(v)) })
  const from = maker.end
  maker.lay(id)
  const to = maker.end
  for (let i = 0; i < 3; i++) maker.lay('hop')
  return { course: maker.course, from, to }
}

/** Runs without touching anything, or with `press` on one step, until `x` or the end of patience. */
function run(course: Course, to: number, s: Run = newRun(course), press: (s: Run) => boolean = () => false) {
  const events: GameEvent[] = []
  for (let i = 0; i < 40 / T.DT && s.x < to && s.mode !== 'dead'; i++) step(course, s, press(s) ? { ...NONE, jump: true, hold: true } : NONE, e => events.push(e))
  return { s, events, got: (type: GameEvent['type']) => events.filter(e => e.type === type) }
}

describe('the great stick', () => {
  it.each(SPEEDS)('at %i it takes whoever runs into it up and over, with no key pressed', v => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const { course, to } = only('tower', v, seed)
      const c = course.candles.find(k => k.kind === 'tower')!
      const { s, got } = run(course, to - 40)
      expect(s).toMatchObject({ mode: 'run', stumbles: 0 })
      expect(got('climb')).toHaveLength(1)
      expect(got('wicked')).toMatchObject([{ points: T.POINTS.tower }])
      // It is gone, and what is left is the road it stood on.
      expect(topOf(s, c)).toBeLessThanOrEqual(c.bottom + 1)
    }
  })

  it('takes a jump into the side of it just as well, high or low', () => {
    for (const v of [T.SPEED_MIN, 580, FASTEST])
      for (const before of [0.05, 0.12, 0.2, 0.3, 0.4, 0.5]) {
        const { course, to } = only('tower', v, 7)
        const c = course.candles.find(k => k.kind === 'tower')!
        let done = false
        const { s, got } = run(course, to - 40, newRun(course), r => !done && r.x > c.x - before * v && (done = true))
        expect(s, `${before} s before it at ${v}`).toMatchObject({ mode: 'run', stumbles: 0 })
        expect(got('wicked')).toHaveLength(1)
      }
  })

  it('throws past where the moon is, onto a long green stretch with nothing in the way', () => {
    for (const v of SPEEDS)
      for (const seed of [1, 2, 3]) {
        const { course, to } = only('tower', v, seed)
        const c = course.candles.find(k => k.kind === 'tower')!
        let high = 0
        let down = 0
        run(course, to - 40, newRun(course), s => {
          high = Math.max(high, s.y)
          if (!down && high > c.top + 200 && s.mode === 'run') down = s.x
          return false
        })
        expect(high).toBeGreaterThan(c.top + T.TOWER.up * 0.8)
        const landing = course.candles.filter(k => k.role === 'road' && k.x + k.w > down && k.x < to - 1)
        expect(landing.every(k => k.kind === 'solid' && k.glad)).toBe(true)
        expect(to - down).toBeGreaterThan(2.4 * v)
        expect(course.blocks.filter(b => b.x > c.x - v && b.x < to)).toHaveLength(0)
        expect(course.items.filter(i => i.x > down && i.x < to).length).toBeGreaterThan(9)
      }
  })

  it('comes round every minute or so', () => {
    const apart: number[] = []
    for (let seed = 1; seed <= 20; seed++) {
      const maker = new CourseMaker({ seed })
      maker.extend(150_000)
      const { candles, speed } = maker.course
      const at = candles.filter(c => c.kind === 'tower').map(c => c.x)
      expect(at.length).toBeGreaterThan(0)
      const clock = (from: number, to: number) => {
        let t = 0
        for (let x = from; x < to; x += 100) t += 100 / speed(x)
        return t
      }
      // Never in the first half minute, never two close together.
      expect(clock(0, at[0])).toBeGreaterThan(30)
      for (let i = 1; i < at.length; i++) apart.push(clock(at[i - 1], at[i]))
    }
    expect(Math.min(...apart)).toBeGreaterThan(45)
    const mean = apart.reduce((a, b) => a + b, 0) / apart.length
    expect(mean).toBeGreaterThan(60)
    expect(mean).toBeLessThan(90)
  })
})

describe('euphoria', () => {
  const dots = (n: number) => Array.from({ length: n }, (_, i) => ({ id: 50 + i, x: 400 + i * 60, y: 30, kind: 'dot' as const }))

  it('pays double and burns no fuse, and then it is over', () => {
    const items = [{ id: 1, x: 100, y: 30, kind: 'euphoria' as const }, ...dots(10)]
    const road = () => Array.from({ length: 120 }, (_, i) => candle(i, i * 60, 60))
    const plain = run(lay(road(), { items: dots(10) }), 3_000)
    const high = run(lay(road(), { items }), 3_000)
    expect(high.s.t).toBeLessThan(T.HIGH_S)
    expect(high.s.score).toBeGreaterThan(plain.s.score * 1.8)
    expect(high.s.fuse).toBeGreaterThan(plain.s.fuse)
    const { s, got } = run(lay(road(), { items }), 6_000)
    expect(got('sober')).toHaveLength(1)
    expect(s.high).toBe(0)
  })

  it('starts where the sheet turns green, with the needle in the way, and the sheet lasts as long', () => {
    let seen = 0
    for (let seed = 1; seed <= 12; seed++) {
      const maker = new CourseMaker({ seed })
      maker.extend(60_000)
      const { phases, items, speed } = maker.course
      phases.forEach((p, i) => {
        if (p.id !== 'euphoria' || !phases[i + 1]) return
        seen++
        const needle = items.find(it => it.kind === 'euphoria' && Math.abs(it.x - p.x) < 1)
        expect(needle).toBeDefined()
        expect((phases[i + 1].x - p.x) / speed(p.x)).toBeGreaterThan(T.HIGH_S)
      })
    }
    expect(seen).toBeGreaterThan(11)
  })
})

describe('airdrops', () => {
  it('hold nothing until they are opened, and a jump opens them', () => {
    const { course, to } = only('airdrop', 500, 3)
    const box = course.items.find(i => i.kind === 'airdrop')!
    const inside = course.items.filter(i => i.pack === box.pack && i !== box)
    expect(inside.length).toBeGreaterThan(15)
    expect(inside.every(i => i.x > box.x)).toBe(true)
    const hops = (s: Run) => course.blocks.some(b => b.x - s.x < 60 && b.x > s.x) && s.mode === 'run'
    const shut = run(course, to - 40, newRun(course), hops)
    expect(shut.got('item').filter(e => e.type === 'item' && e.x > box.x - 40)).toHaveLength(0)
    const again = only('airdrop', 500, 3).course
    const open = run(again, to - 40, newRun(again), s => hops(s) || (s.mode === 'run' && Math.abs(s.x - (box.x - 90)) < 8))
    const got = open.got('item').flatMap(e => (e.type === 'item' ? [e.kind] : []))
    expect(got).toContain('airdrop')
    expect(got.filter(k => k === 'dot').length).toBeGreaterThan(5)
  })

  it('are worth a jump to the robot that is armed', () => {
    let [seen, opened] = [0, 0]
    for (const v of [420, 560, 700])
      for (const seed of [1, 2, 3, 4]) {
        const { course, to } = only('airdrop', v, seed)
        const s = newRun(course)
        const bot = new Bot(course, { ...COARSE, budget: 20_000 }, true)
        while (s.x < to && s.mode !== 'dead') step(course, s, bot.next(s), e => e.type === 'item' && e.kind === 'airdrop' && opened++)
        expect(s).toMatchObject({ stumbles: 0 })
        seen++
      }
    expect(opened).toBeGreaterThan(seen * 0.8)
  })
})

describe('green stretches', () => {
  it('are plain road in green ink, and never in a crash or a call', () => {
    let glad = 0
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const maker = new CourseMaker({ seed })
      maker.extend(100_000)
      const { candles, phases, speed } = maker.course
      for (const c of candles) {
        if (!c.glad) continue
        glad++
        expect(c.kind).toBe('solid')
        // A stretch is marked 60 units into its first candles, and what the last pattern before it left behind may still be green.
        const phase = phases.findLast(p => p.x <= c.x + 60)
        if (phase?.id === 'crash') expect(c.x - phase.x).toBeLessThan(0.6 * speed(c.x))
      }
      expect(glad / candles.length).toBeGreaterThan(0.08)
    }
  })

  it('a ramp only goes up, in steps the feet take by themselves', () => {
    for (const v of SPEEDS)
      for (const seed of [1, 2, 3, 4]) {
        const { course, from, to } = only('ramp', v, seed)
        const road = course.candles.filter(c => c.x >= from && c.x < to)
        expect(road[road.length - 1].top - road[0].top).toBeGreaterThan(90)
        for (let i = 1; i < road.length; i++) expect(road[i].top - road[i - 1].top).toBeLessThan(T.STEP)
        expect(play(course, newRun(course), to, COARSE).ok).toBe(true)
      }
  })
})
