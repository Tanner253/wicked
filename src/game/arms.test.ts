import { describe, expect, it } from 'vitest'
import { block, candle, flat, go, item, lay, often } from './rig'
import * as T from './tune'
import type { Block } from './types'

/** Orders to sell: too tall to hop, and worth shooting. */
const pile = (x: number) => block('low', x, 0, { skin: 'orders', w: 34, h: 90 })
const plane = (x: number, y: number) => block('high', x, y, { skin: 'plane', w: 40, h: 22 })
const road = (blocks: Block[]) => lay([flat()], { blocks })
const downed = (r: ReturnType<typeof go>) => r.of('smash').map(e => e.id - 100)

describe('firing', () => {
  it('starts with a pistol, and goes on to the sticks when that is empty', () => {
    const { run, of } = go(lay([flat()]), 3, often('fire', 0.1, 0.2, T.AMMO.pistol + 1))
    expect(of('fire').map(e => e.kind)).toEqual([...Array(T.AMMO.pistol).fill('pistol'), 'stick'])
    expect(run).toMatchObject({ weapon: null, sticks: T.STICKS - 1 })
  })

  it('a press too soon after the last waits its turn', () => {
    const shots = go(lay([flat()]), 1, [['fire', 0.1], ['fire', 0.2]]).of('fire')
    expect(shots).toHaveLength(2)
    expect(shots[1].at - shots[0].at).toBeCloseTo(T.COOL_S.pistol, 1)
  })

  it('says so when there is nothing left, and throws nothing', () => {
    const { of } = go(lay([flat()]), 0.5, [['fire', 0.1]], { weapon: null, sticks: 0 })
    expect(of('empty')).toHaveLength(1)
    expect(of('fire')).toHaveLength(0)
  })

  it('ten slices make a stick, and six is all the bag holds', () => {
    const items = Array.from({ length: 50 }, (_, i) => item('dot', 100 + i * 30, 20))
    expect(go(lay([flat()], { items: items.slice(0, 9) }), 1).run.sticks).toBe(T.STICKS)
    expect(go(lay([flat()], { items: items.slice(0, 10) }), 1).run.sticks).toBe(T.STICKS + 1)
    expect(go(lay([flat()], { items }), 4.2).run.sticks).toBe(T.STICKS_MAX)
  })

  it('from close enough to feel it pays double, and pushes the spark further back', () => {
    // A pile at 400 is 0.16 s away at x = 336, after 0.69 s.
    const far = go(road([pile(400)]), 0.74, [['fire', 0.2]])
    const close = go(road([pile(400)]), 0.74, [['fire', 0.71]])
    expect(far.of('smash')[0].close).toBe(false)
    expect(close.of('smash')[0].close).toBe(true)
    expect(close.of('trick')[0].points).toBe(far.of('trick')[0].points * 2)
    expect(close.run.fuse).toBeGreaterThan(far.run.fuse)
  })
})

describe('each weapon', () => {
  it('a pistol takes the first thing in the way and nothing else', () => {
    expect(downed(go(road([pile(300), pile(360)]), 0.4, [['fire', 0.1]]))).toEqual([300])
  })

  it('a pistol aims: up at a plane as well as along the road', () => {
    expect(downed(go(road([plane(400, 150)]), 0.5, [['fire', 0.1]]))).toEqual([400])
  })

  it('a pistol does not reach the far end of the screen', () => {
    expect(downed(go(road([pile(1_300)]), 0.9, [['fire', 0.1]]))).toEqual([])
  })

  it('a shotgun takes everything in front of it at once, and nothing further off', () => {
    const { of } = go(road([pile(200), plane(260, 60), pile(380), pile(100 + T.SHOTGUN_REACH + 40)]), 0.2, [['fire', 0.1]], { weapon: 'shotgun', ammo: 5 })
    expect(of('smash').map(e => e.id - 100)).toEqual([200, 260, 380])
    expect(new Set(of('smash').map(e => e.at)).size).toBe(1)
  })

  it('a laser takes the whole screen', () => {
    expect(downed(go(road([pile(300), plane(600, 200), pile(900), pile(1_300)]), 0.2, [['fire', 0.1]], { weapon: 'laser', ammo: 1 }))).toEqual([300, 600, 900])
  })

  it('a launcher follows what flies', () => {
    expect(downed(go(road([plane(620, 128)]), 0.7, [['fire', 0.1]], { weapon: 'launcher', ammo: 1 }))).toEqual([620])
  })

  it('a hammer only takes what is within arm’s length, for as long as it swings', () => {
    const swung = (x: number) => downed(go(road([pile(x)]), 0.4, [['fire', 0.1]], { weapon: 'hammer', ammo: 6 })).length
    expect(swung(200)).toBe(1)
    // Out of reach when it starts, in reach before it ends.
    expect(swung(100 + T.HAMMER_REACH + 40)).toBe(1)
    expect(swung(100 + T.HAMMER_REACH + 120)).toBe(0)
  })

  it('a stick takes everything its blast reaches', () => {
    const thrown = downed(go(road([pile(400), pile(450), pile(620)]), 0.6, [['fire', 0.1]], { weapon: null }))
    expect(thrown).toEqual([400, 450])
  })

  it('a new weapon takes the place of the old one, full', () => {
    const { run } = go(lay([flat()], { items: [item('shotgun', 200, 20)] }), 0.6, [], { ammo: 2 })
    expect(run).toMatchObject({ weapon: 'shotgun', ammo: T.AMMO.shotgun })
  })
})

describe('a stick underfoot', () => {
  const hole = lay([candle(0, 0, 200), candle(1, 900, 9_000)])
  it('throws the runner back up out of a fall that ends on nothing, once', () => {
    const { of, run } = go(hole, 1.2, often('fire', 0.6, 0.3, 3), { fuse: 0.45 })
    expect(of('boom').filter(e => e.under === 'gap')).toHaveLength(1)
    expect(run.sticks).toBeLessThan(T.STICKS)
    expect(run.blown).toBe(true)
  })

  it('is kept for later when there is ground below', () => {
    const { of } = go(lay([flat()]), 0.8, [['jump', 0.1, 0.4], ['fire', 0.6]])
    expect(of('boom').filter(e => e.under)).toHaveLength(0)
  })
})

describe('the barrier', () => {
  const blocks = [pile(300), block('high', 500, 33), block('stop', 700, 20, { skin: 'stop', w: 50, h: 50 })]
  it('goes through everything, a stop loss too, and stops the fuse', () => {
    const { run, of } = go(road(blocks), 2, [], { guard: T.GUARD_S, fuse: 0.5 })
    expect(of('smash').map(e => e.by)).toEqual(['wallet', 'wallet', 'wallet'])
    expect(run.stumbles).toBe(0)
    expect(run.fuse).toBeGreaterThan(0.5)
  })

  it('wears off, and does not hold up over a hole', () => {
    expect(go(road([pile(60 + 400 * (T.GUARD_S + 0.2))]), T.GUARD_S + 0.6, [], { guard: T.GUARD_S }).run.stumbles).toBe(1)
    expect(go(lay([candle(0, 0, 200), candle(1, 900, 9_000)]), 2, [], { guard: T.GUARD_S, fuse: 0.4 }).run.cause).toBe('fall')
  })
})

describe('kegs on one fuse', () => {
  const keg = (x: number) => block('low', x, 0, { skin: 'keg', w: 28, h: 38, chain: 7 })
  const row = [keg(400), keg(700), block('low', 760, 0, { skin: 'fud' }), keg(1_000)]
  it('go one after the other once the first is hit, and take what stands beside them', () => {
    const { of } = go(road(row), 1.6, [['fire', 0.1]])
    expect(of('smash').map(e => e.id - 100)).toEqual([400, 700, 760, 1_000])
    const when = of('smash').map(e => e.at)
    expect(when[3] - when[0]).toBeCloseTo(600 / (T.CORD_K * 400), 1)
    expect(of('chain')).toMatchObject([{ n: 4 }])
  })

  it('pay more for every one that goes, but count as one move', () => {
    const { of, run } = go(road(row), 1.6, [['fire', 0.1]])
    expect(run.tricks).toBe(1)
    expect(of('chain')[0].points).toBe((2 + 3 + 4) * T.POINTS.smash)
  })

  it('go off as well under somebody who trips over the first', () => {
    const { of, run } = go(road(row), 1.6)
    expect(run.stumbles).toBe(1)
    expect(of('smash').map(e => e.id - 100)).toEqual([700, 760, 1_000])
  })

  it('leave a keg on another fuse alone', () => {
    expect(downed(go(road([keg(400), block('low', 700, 0, { skin: 'keg', w: 28, h: 38, chain: 8 })]), 0.9, [['fire', 0.1]]))).toEqual([400])
  })
})
