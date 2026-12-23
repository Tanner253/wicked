import { describe, expect, it } from 'vitest'
import { newRun, step, topOf } from './physics'
import * as T from './tune'
import type { Block, Candle, Course, GameEvent, Input, Item, Run } from './types'
import { lastWords, rankFor, shareText } from './words'

const candle = (id: number, x: number, w: number, top = 0, extra: Partial<Candle> = {}): Candle => ({ id, x, w, top, bottom: top - 300, kind: 'solid', role: 'road', n: id, lift: 0, to: null, label: null, ...extra })
const block = (kind: Block['kind'], x: number, y: number, w = 14, h = 44): Block => ({ id: 100 + Math.round(x), x, w, y, h, kind, skin: 'wick' })
const item = (kind: Item['kind'], x: number, y: number): Item => ({ id: 900 + Math.round(x), x, y, kind })

const lay = (candles: Candle[], rest: Partial<Course> = {}): Course => ({ candles, blocks: [], ropes: [], items: [], signs: [], roofs: [], phases: [], speed: () => 400, ...rest })
const flat = () => candle(0, 0, 20_000)

type Key = 'jump' | 'down'
/** Runs for some seconds with keys held between given times. */
function go(course: Course, seconds: number, keys: [Key, from: number, to: number][] = [], run: Run = newRun(course)) {
  const events: GameEvent[] = []
  let high = run.y
  const start = run.t
  for (let i = 0; i < seconds / T.DT; i++) {
    const t = i * T.DT
    const at = (k: Key, edge: boolean) => keys.some(([key, a, b]) => key === k && (edge ? t >= a && t - T.DT < a : t >= a && t < b))
    const input: Input = { jump: at('jump', true), hold: at('jump', false), down: at('down', true), downHold: at('down', false), fire: false }
    step(course, run, input, e => events.push(e))
    high = Math.max(high, run.y)
    if (run.mode === 'dead') break
  }
  return { run, events, high, took: run.t - start, tricks: events.flatMap(e => (e.type === 'trick' ? [e.trick] : [])) }
}

describe('jumping', () => {
  it('goes higher the longer it is held', () => {
    const tap = go(lay([flat()]), 1, [['jump', 0.1, 0.12]]).high
    const half = go(lay([flat()]), 1, [['jump', 0.1, 0.25]]).high
    const full = go(lay([flat()]), 1, [['jump', 0.1, 1]]).high
    expect(tap).toBeGreaterThan(46)
    expect(tap).toBeLessThan(75)
    expect(half).toBeGreaterThan(tap + 30)
    expect(full).toBeCloseTo(T.JUMP_H, -1)
  })

  it('still works a moment after running off an edge, and is remembered a moment before landing', () => {
    const gap = lay([candle(0, 0, 200), candle(1, 330, 9_000)])
    // The edge is reached at about 0.37 s.
    expect(go(gap, 1.6, [['jump', 0.42, 1]]).run.mode).toBe('run')
    expect(go(gap, 0.55, [['jump', 0.52, 1]]).run.vy).toBeLessThan(0)
    const early = go(lay([flat()]), 1.6, [['jump', 0.1, 0.3], ['jump', 0.62, 0.9]])
    expect(early.events.filter(e => e.type === 'jump')).toHaveLength(2)
  })

  it('needs a cat to jump again in the air', () => {
    const twice: [Key, number, number][] = [['jump', 0.1, 0.4], ['jump', 0.45, 0.8]]
    const without = go(lay([flat()]), 1.2, twice)
    const run = newRun(lay([flat()]))
    run.cats = 1
    const with1 = go(lay([flat()]), 1.2, twice, run)
    expect(with1.high).toBeGreaterThan(without.high + 80)
    expect(with1.run.cats).toBe(0)
  })
})

describe('what is in the way', () => {
  it('trips a runner who does nothing, and lets the spark closer', () => {
    const { run, events } = go(lay([flat()], { blocks: [block('low', 300, 0)] }), 1)
    expect(run.stumbles).toBe(1)
    expect(run.fuse).toBeLessThan(0.75)
    expect(events.some(e => e.type === 'hit')).toBe(true)
  })

  it('is vaulted by jumping late, and only hopped by jumping early', () => {
    const course = lay([flat()], { blocks: [block('low', 300, 0)] })
    // The runner starts at 60 and is at the hurdle after about 0.57 s.
    expect(go(course, 1.4, [['jump', 0.5, 0.52]]).tricks).toEqual(['vault'])
    expect(go(course, 1.4, [['jump', 0.2, 0.6]]).tricks).toEqual(['hop'])
  })

  it('is slid under, and never stood up into', () => {
    const course = lay([flat()], { blocks: [block('high', 260, 33, 320, 200)] })
    const { run, tricks } = go(course, 1.8, [['down', 0.42, 0.45]])
    expect(run.stumbles).toBe(0)
    expect(tricks).toEqual(['slide'])
  })

  it('is forgiven once with diamond hands, whether tripping, falling or caught', () => {
    const trip = lay([flat()], { blocks: [block('low', 300, 0)] })
    const a = newRun(trip)
    a.diamond = true
    expect(go(trip, 1, [], a).run).toMatchObject({ stumbles: 0, diamond: false })

    const fall = lay([candle(0, 0, 200), candle(1, 700, 200), candle(2, 906, 9_000)])
    const b = newRun(fall)
    b.diamond = true
    expect(go(fall, 3, [], b).run.mode).toBe('run')

    const c = newRun(lay([flat()]))
    c.diamond = true
    c.fuse = 0.001
    const caught = go(lay([flat()]), 1, [], c)
    expect(caught.run.mode).not.toBe('dead')
    expect(caught.run.fuse).toBeGreaterThan(0.5)
  })

  it('a stop loss ends the leverage and the streak', () => {
    const course = lay([flat()], { blocks: [{ ...block('stop', 300, 20, 50, 50), skin: 'stop' }] })
    const run = newRun(course)
    run.leverage = 4
    run.leverageLeft = 8
    run.streak = 5
    run.streakLeft = 4
    expect(go(course, 1, [], run).run).toMatchObject({ leverage: 1, streak: 0, lastHit: 'stop' })
  })
})

describe('walls', () => {
  const wall = (h: number) => lay([candle(0, 0, 400), candle(1, 400, 9_000, h, { bottom: -200 })])

  it('too high to jump are kicked over', () => {
    const only = go(wall(230), 2.2, [['jump', 0.6, 1]])
    expect(only.run.y).toBeLessThan(200)
    const kicked = go(wall(230), 2.2, [['jump', 0.6, 1], ['jump', 1.05, 1.2]])
    expect(kicked.tricks).toContain('kick')
    expect(kicked.run.y).toBe(230)
  })

  it('stop paying after a few kicks, so nobody can live on one', () => {
    const course = wall(40_000)
    const keys: [Key, number, number][] = Array.from({ length: 250 }, (_, i) => ['jump', 0.6 + i * 0.3, 0.7 + i * 0.3])
    const { tricks, run } = go(course, 70, keys)
    expect(tricks.filter(t => t === 'kick').length).toBeLessThanOrEqual(4)
    expect(run.cause).toBe('edge')
  })
})

describe('candles', () => {
  it('red ones drop once stepped on, green ones rise', () => {
    const course = lay([candle(0, 0, 200), candle(1, 206, 900, 0, { kind: 'red' }), candle(2, 1_112, 9_000)])
    const { run } = go(course, 0.95)
    expect(run.y).toBeLessThan(-60)
    const up = lay([candle(0, 0, 200), candle(1, 206, 900, 0, { kind: 'green', lift: 120 }), candle(2, 1_112, 9_000, 120)])
    const rose = go(up, 1.2)
    expect(rose.run.y).toBeCloseTo(120)
    expect(topOf(rose.run, up.candles[1])).toBeCloseTo(120)
    expect(go(up, 3.5).run.mode).toBe('run')
  })

  it('jumping off a rising one goes further than legs can', () => {
    const up = lay([candle(0, 0, 200), candle(1, 206, 900, 0, { kind: 'green', lift: 120 })])
    const { high, tricks } = go(up, 1.2, [['jump', 0.46, 1]])
    expect(tricks).toContain('lift')
    expect(high).toBeGreaterThan(T.JUMP_H + 60)
  })

  it('a god candle throws the runner to where it points', () => {
    const course = lay([candle(0, 0, 200), candle(1, 206, 100, 0, { kind: 'god', to: { x: 900, y: 80, h: 400 } }), candle(9, 800, 9_000, 80)])
    const { run, high, tricks } = go(course, 2.2, [['jump', 0.7, 0.75], ['jump', 1.1, 1.15]])
    expect(high).toBeGreaterThan(400)
    expect(tricks).toEqual(['flip', 'flip'])
    expect(run).toMatchObject({ mode: 'run', y: 80, candles: 9 })
  })

  it('a gap nobody jumps is the end, unless there is enough fuse to be pulled back up by', () => {
    const course = lay([candle(0, 0, 200), candle(1, 900, 300), candle(2, 1_206, 9_000)])
    const short = newRun(course)
    short.fuse = 0.45
    expect(go(course, 3, [], short).run).toMatchObject({ mode: 'dead', cause: 'fall' })
    const { run, events } = go(course, 3)
    expect(events.filter(e => e.type === 'snag')).toHaveLength(1)
    expect(run).toMatchObject({ mode: 'run', stumbles: 1 })
    expect(run.fuse).toBeLessThan(0.5)
  })
})

describe('swinging', () => {
  it('grabs a hanging fuse in the air and lets go on a press', () => {
    const course = lay([candle(0, 0, 300), candle(1, 760, 9_000)], { ropes: [{ id: 5, x: 430, y: 308, len: 190 }] })
    const { events, tricks, run } = go(course, 2.4, [['jump', 0.58, 1], ['jump', 1.25, 1.3]])
    expect(events.some(e => e.type === 'grab')).toBe(true)
    expect(tricks).toContain('swing')
    expect(run.mode).toBe('run')
  })

  it('a short tap near the edge is enough to catch it, and it lets go by itself', () => {
    const course = lay([candle(0, 0, 300), candle(1, 760, 9_000)], { ropes: [{ id: 5, x: 430, y: 308, len: 190 }] })
    const { events, run } = go(course, 2.6, [['jump', 0.6, 0.66]])
    expect(events.some(e => e.type === 'grab')).toBe(true)
    expect(run.mode).toBe('run')
  })

  it('cannot be caught without leaving the ground', () => {
    const course = lay([flat()], { ropes: [{ id: 5, x: 430, y: 308, len: 190 }] })
    expect(go(course, 2).events.some(e => e.type === 'grab')).toBe(false)
  })
})

describe('the fuse and the score', () => {
  it('burns out on its own, slower as it gets short', () => {
    expect(T.burnAt(0, 1)).toBeGreaterThan(T.burnAt(0, 0.1))
    const { run } = go(lay([flat()]), 80)
    expect(run.cause).toBe('spark')
  })

  it('counts double under leverage, and burns faster', () => {
    const plain = go(lay([flat()], { items: [item('dot', 200, 20)] }), 1).run
    const run = newRun(lay([flat()]))
    const levered = go(lay([flat()], { items: [item('leverage', 100, 20), item('dot', 200, 20)] }), 1, [], run).run
    expect(levered.score).toBe(plain.score * 2)
    expect(levered.fuse).toBeLessThan(plain.fuse)
  })

  it('a streak multiplies what a move is worth, up to a limit, and a stumble ends it', () => {
    const blocks = Array.from({ length: 14 }, (_, i) => block('low', 400 + i * 420, 0))
    const course = lay([flat()], { blocks })
    const keys: [Key, number, number][] = blocks.map((b, i) => ['jump', (b.x - 60 - 40) / 400 - 0.03 * i, (b.x - 60 - 40) / 400 - 0.03 * i + 0.02])
    const { events } = go(course, 15, keys)
    const streaks = events.flatMap(e => (e.type === 'trick' ? [e.streak] : []))
    expect(Math.max(...streaks)).toBeLessThanOrEqual(T.STREAK_MAX)
    expect(streaks.slice(0, 4)).toEqual([1, 2, 3, 4])
  })

  it('is the same every time for the same presses', () => {
    const course = lay([candle(0, 0, 300), candle(1, 420, 9_000, 30)], { blocks: [block('low', 900, 30)] })
    const keys: [Key, number, number][] = [['jump', 0.55, 0.9], ['jump', 1.95, 2.1]]
    expect(go(course, 3, keys).run).toEqual(go(course, 3, keys).run)
  })
})

describe('words', () => {
  it('always has something to say about the end', () => {
    const skins = ['wick', 'strike', 'trap', 'gas', 'fud', 'sandwich', 'resistance', 'stop', 'rug', null] as const
    for (const cause of ['fall', 'spark'] as const) for (const lastHit of skins) for (const leverage of [1, 4]) for (let n = 0; n < 12; n++) expect(lastWords({ cause, lastHit, leverage, stumbles: 1 }, n)).toMatch(/\S/)
  })

  it('names a rank and fits a post', () => {
    expect(rankFor(0)).toBe('Tourist')
    expect(rankFor(5_000)).toBe('Unkillable')
    expect(shareText(1, 10)).toContain('1 candle ')
    // X counts any link as 23.
    expect(shareText(12_345, 9_876_543).length + 24).toBeLessThan(280)
  })
})
