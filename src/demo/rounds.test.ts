import { describe, expect, it, vi } from 'vitest'

vi.mock('next/cache', () => ({ cacheLife: () => {} }))


import { DemoMarket } from './market'
import { demoRound } from './rounds'
import { findToken, rulesOf } from './tokens'

describe('demoRound', () => {
  it('rebuilds the same result a long-running market recorded', async () => {
    const token = findToken('sunk')!
    // A visitor's market: warmed up in one go, then advanced in uneven steps.
    const live = new DemoMarket(token.seed, rulesOf(token), 40)
    for (const step of [7_000, 61_000, 3_000, 900_000, 1_234_567, 45_000]) live.advance(step)
    for (const seen of live.results) {
      expect((await demoRound('sunk', seen.round))?.result).toEqual(seen)
    }
  })

  it('frames every paid round so the top winner\'s buys are on the chart', async () => {
    for (const slug of ['sunk', 'brine', 'wick']) {
      for (let round = 3; round <= 8; round++) {
        const r = await demoRound(slug, round)
        if (!r?.result.winners.length) continue
        expect(r.buys.length).toBeGreaterThan(0)
        for (const t of r.buys) {
          expect(t).toBeGreaterThanOrEqual(r.from)
          expect(t).toBeLessThanOrEqual(r.result.at)
        }
        expect(r.prices[0].at).toBeGreaterThanOrEqual(r.from)
        expect(r.prices.at(-1)!.at).toBeLessThanOrEqual(r.result.at)
      }
    }
  })

  it('refuses rounds that cannot exist', async () => {
    expect(await demoRound('sunk', 0)).toBeNull()
    expect(await demoRound('sunk', 1.5)).toBeNull()
    expect(await demoRound('nope', 3)).toBeNull()
  })
})
