import { describe, expect, it } from 'vitest'
import { newRun, roofAt } from './physics'
import { block, candle, flat, go, item, lay } from './rig'
import * as T from './tune'

/** A bear that meets the runner at `at`: it starts further off, and comes. */
const bear = (at: number) => {
  const [k, from] = [0.3, 640]
  return block('low', at + (k * from) / (1 + k), 0, { skin: 'bear', w: 62, h: 42, rush: { k, from } })
}

describe('stomping', () => {
  const road = lay([flat()], { blocks: [bear(500)] })
  // From 0.55 s before the bear, so the feet come down on it.
  const jump: ['jump', number, number] = ['jump', 0.52, 0.8]

  it('feet on a bear are a bounce, not a trip', () => {
    const { run, of, tricks } = go(road, 1.6, [jump])
    expect(of('tread')).toMatchObject([{ skin: 'bear', row: 1 }])
    expect(tricks).toEqual(['hop'])
    expect(run.stumbles).toBe(0)
  })

  it('pressing jump with it is a spring, and worth more', () => {
    const plain = go(road, 1.6, [jump])
    const at = plain.of('tread')[0].at
    const { tricks, run } = go(road, 1.6, [jump, ['jump', at - 0.03, at + 0.1]])
    expect(tricks).toContain('tread')
    expect(run.score).toBeGreaterThan(plain.run.score)
  })

  it('from one to the next without touching the ground pays more each time, up to three times over', () => {
    const bears = [bear(500)]
    const keys = [jump]
    // Each new bear stands where the last bounce comes down, and each one is jumped off.
    for (let n = 0; n < 4; n++) {
      const treads = go(lay([flat()], { blocks: bears }), 6, keys).of('tread')
      expect(treads).toHaveLength(n + 1)
      const at = treads[n].at
      keys.push(['jump', at - 0.03, at + 0.25])
      let down = 0
      go(lay([flat()], { blocks: bears }), 6, keys, {}, r => void (!down && r.t > at + 0.2 && r.vy < 0 && r.y < 46 && (down = r.x)))
      if (n < 3) bears.push(bear(down))
    }
    const { of } = go(lay([flat()], { blocks: bears }), 6, keys)
    expect(of('tread').map(e => e.row)).toEqual([1, 2, 3, 4])
    // On top of what the streak makes of it, as with any trick.
    expect(of('trick').filter(e => e.trick === 'tread').map(e => e.points / e.streak / T.POINTS.tread)).toEqual([1, 2, 3, 3])
  })

  it('does nothing for anybody who runs into it', () => {
    expect(go(road, 1.6).run).toMatchObject({ stumbles: 1, lastHit: 'bear' })
  })

  it('is only for what is coming: orders are not to be stood on', () => {
    const { of, run } = go(lay([flat()], { blocks: [block('low', 330, 0, { skin: 'orders', w: 200, h: 90 })] }), 1.4, [['jump', 0.4, 0.8]])
    expect(of('tread')).toHaveLength(0)
    expect(run.stumbles).toBe(1)
  })
})

describe('the roof that comes down', () => {
  // Room to stand until 600, and none from there.
  const course = lay([flat()], { roofs: [{ x0: 100, x1: 1_000, base: 0, jolts: [{ x: 300, room: 200 }, { x: 600, room: 36 }] }] })

  it('is as low as where the runner is says, never when', () => {
    expect(roofAt(course, 500)).toBeCloseTo(200)
    expect(roofAt(course, 900)).toBeCloseTo(36)
    expect(roofAt(course, 50)).toBe(Infinity)
    expect(roofAt(course, 1_100)).toBe(Infinity)
  })

  it('knocks down whoever is still standing, and they slide the rest', () => {
    const { run, of } = go(course, 2)
    expect(of('hit')).toMatchObject([{ skin: 'margin' }])
    expect(run.stumbles).toBe(1)
  })

  it('does nothing to somebody who is down in time, and lets nobody up until it is over', () => {
    const modes = new Set<string>()
    const { run } = go(course, 2.6, [['down', 1.2]], {}, r => void (r.x > 660 && r.x < 990 && modes.add(r.mode)))
    expect(run).toMatchObject({ stumbles: 0, mode: 'run' })
    expect([...modes]).toEqual(['slide'])
  })

  it('stops a jump at its underside', () => {
    expect(go(course, 1.2, [['jump', 0.7, 1.2]]).high).toBeLessThanOrEqual(200 - T.BODY.stand)
  })

  it('says when it comes down and when it shuts', () => {
    expect(go(course, 2.6, [['down', 1.2]]).of('jolt').map(e => e.last)).toEqual([false, false, true])
  })
})

describe('euphoria', () => {
  const road = lay(Array.from({ length: 90 }, (_, i) => candle(i, i * 60, 60)), { items: [item('euphoria', 100, 30)] })

  it('stops the fuse, and counts every candle double, until it wears off', () => {
    const plain = go({ ...road, items: [] }, 3).run
    const { run } = go(road, 3)
    expect(run.fuse).toBeGreaterThan(plain.fuse + 0.1)
    expect(run.score).toBeGreaterThan(plain.score * 1.8)
    const { of } = go(road, T.HIGH_S + 1)
    expect(of('sober')[0].at - of('item')[0].at).toBeCloseTo(T.HIGH_S, 1)
  })

  it('does not hold anybody up', () => {
    expect(go(lay([candle(0, 0, 200), candle(1, 900, 9_000)]), 2, [], { high: 5, fuse: 0.4 }).run.cause).toBe('fall')
    expect(go(lay([flat()], { blocks: [block('low', 300, 0)] }), 1, [], { high: 5 }).run.stumbles).toBe(1)
  })
})

describe('an airdrop', () => {
  const crate = item('airdrop', 300, 40, { drop: true, pack: 1 })
  const inside = [360, 420, 480].map(x => item('dot', x, 30, { drop: true, pack: 1 }))

  it('is a crate, and what is in it is only there once it is open', () => {
    expect(go(lay([flat()], { items: [crate, ...inside] }), 1.4).of('item').map(e => e.kind)).toEqual(['airdrop', 'dot', 'dot', 'dot'])
    // Over the top of the crate, and through where the rest would be.
    expect(go(lay([flat()], { items: [{ ...crate, y: 400 }, ...inside] }), 1.4).of('item')).toEqual([])
  })

  it('can be shot open', () => {
    const { of, run } = go(lay([flat()], { items: [{ ...crate, x: 420, y: 110 }, ...inside.map(i => ({ ...i, x: i.x + 160 }))] }), 1.6, [['fire', 0.3]])
    expect(of('item')[0]).toMatchObject({ kind: 'airdrop' })
    expect(of('item')[0].at).toBeLessThan(0.6)
    expect(run.dots).toBe(3)
  })

  it('opens only itself', () => {
    const other = item('dot', 440, 30, { drop: true, pack: 2 })
    expect(go(lay([flat()], { items: [crate, other] }), 1.2).run.dots).toBe(0)
  })
})

describe('leverage', () => {
  it('doubles with every one, up to eight times, and runs out', () => {
    const items = [100, 160, 220, 280].map(x => item('leverage', x, 30))
    const { run } = go(lay([flat()], { items }), 1)
    expect(run.leverage).toBe(T.LEVERAGE_MAX)
    expect(go(lay([flat()], { items }), T.LEVERAGE_S + 1.2).run.leverage).toBe(1)
  })

  it('burns the fuse faster the more there is', () => {
    const left = (leverage: number) => go(lay([flat()]), 3, [], { leverage, leverageLeft: 8 }).run.fuse
    expect(left(2)).toBeLessThan(left(1))
    expect(left(8)).toBeLessThan(left(2))
  })
})

describe('a stop loss', () => {
  const course = lay([flat()], { blocks: [block('stop', 300, 20, { skin: 'stop', w: 50, h: 50 })] })

  it('takes the leverage, the streak and a piece of the fuse', () => {
    const { run } = go(course, 0.8, [], { leverage: 8, leverageLeft: 8, streak: 6, streakLeft: 4 })
    expect(run).toMatchObject({ leverage: 1, leverageLeft: 0, streak: 0, lastHit: 'stop' })
    expect(run.fuse).toBeLessThan(1 + T.FUSE.stopLoss)
  })

  it('takes a jump out of the air', () => {
    const above = lay([flat()], { blocks: [block('stop', 220, 110, { skin: 'stop', w: 50, h: 50 })] })
    expect(go(above, 1.4, [['jump', 0.1, 0.6]]).high).toBeLessThan(T.JUMP_H - 5)
  })

  it('is no trouble to somebody who stays under it', () => {
    expect(go(lay([flat()], { blocks: [block('stop', 300, 142, { skin: 'stop', w: 56, h: 56 })] }), 1).run.stumbles).toBe(0)
  })
})

describe('gentle, and then not', () => {
  it('a trip costs more the further out it is', () => {
    expect(-T.tripAt(0)).toBeLessThan(0.21)
    expect(-T.tripAt(60_000)).toBeGreaterThan(0.32)
    const near = newRun(lay([flat()]))
    expect(near.fuse + 4 * T.tripAt(0)).toBeGreaterThan(0)
  })

  it('the fuse burns faster the further out it is, and in the end faster than anybody can win it back', () => {
    for (let x = 0; x < 300_000; x += 5_000) expect(T.burnAt(x + 5_000, 0.3)).toBeGreaterThan(T.burnAt(x, 0.3))
    // The best hands win back about three whole fuses a minute.
    expect(T.burnAt(60_000, 0) * 60).toBeLessThan(3)
    expect(T.burnAt(200_000, 0) * 60).toBeGreaterThan(3.5)
  })

  it('is slow enough to look around in at first', () => {
    expect(T.speedAt(0)).toBeLessThan(T.SPEED_FAST * 0.45)
    expect(T.hardAt(2_000)).toBeLessThan(0.2)
  })
})
