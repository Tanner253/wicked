import { describe, expect, it } from 'vitest'
import { burnedSince, burnTally, nextBurn, type Seen } from './burn'

const market = (over: Partial<Parameters<typeof burnTally>[0][number]> = {}) => ({ burnedTokens: 0, burnSpentSol: 0, burnOwedSol: 0, minBurnSol: 0.2, ...over })

describe('burnTally', () => {
  it('adds up every listing, and follows the one closest to its next buyback', () => {
    const t = burnTally([market({ burnedTokens: 5_000, burnSpentSol: 0.4, burnOwedSol: 0.05 }), market({ burnedTokens: 1_000, burnSpentSol: 0.2, burnOwedSol: 0.15 })], false)
    expect(t.tokens).toBe(6_000)
    expect(t.mark).toBe(6_000)
    expect(t.sol).toBeCloseTo(0.8)
    expect(t.fuse).toBeCloseTo(0.75)
  })
  it('holds at the end while a buyback waits or is on its way, until its tokens are counted as burned', () => {
    expect(burnTally([market({ burnOwedSol: 0.31 })], false)).toMatchObject({ fuse: 1, mark: 0 })
    expect(burnTally([market({ burnOwedSol: 0.001, burnSpentSol: 0.31, burning: true })], false)).toMatchObject({ fuse: 1, mark: 0 })
  })
  it('counts a pretend burn for each full buyback in a practice run', () => {
    const at = (burnOwedSol: number) => burnTally([market({ burnOwedSol })], true)
    expect([at(0.149).mark, at(0.2).mark, at(0.6).mark]).toEqual([0, 1, 3])
    expect(at(0.149).fuse).toBeCloseTo(0.745)
    expect(at(0.25).fuse).toBeCloseTo(0.25)
    expect(at(0.25)).toMatchObject({ tokens: 0, sol: 0.25, burnedSol: 0.2 })
  })
  it('counts what anybody else burned: it is gone from the supply', () => {
    const own = market({ burnedTokens: 1_000 })
    expect(burnTally([own], false, { supply: 997_074_151 })).toMatchObject({ tokens: 2_925_849, mark: 2_925_849 })
    // Our own burn is booked before the supply is read again.
    expect(burnTally([own], false, { supply: 1_000_000_000 }).tokens).toBe(1_000)
    expect(burnTally([own], false, {}).tokens).toBe(1_000)
  })
  it('leaves out a market that never buys, but not what it set aside', () => {
    expect(burnTally([market({ burnOwedSol: 0.19, minBurnSol: undefined })], false)).toEqual({ tokens: 0, sol: 0.19, burnedSol: 0, fuse: 0, mark: 0 })
  })
})

describe('burnedSince', () => {
  const at = (slug: string, over: Parameters<typeof market>[0]) => ({ token: { slug }, market: market(over) })
  const wick = at('wick', { burnedTokens: 1_000, burnSpentSol: 0.2 })

  it('says nothing about a listing that only just turned up, or came back', () => {
    const first = burnedSince(null, [wick], false)
    expect(first).toMatchObject({ mark: 0, sol: 0 })
    const second = burnedSince(first.seen, [wick, at('other', { burnedTokens: 9_000, burnSpentSol: 3 })], false)
    expect(second).toMatchObject({ mark: 0, sol: 0 })
    const third = burnedSince(second.seen, [wick], false)
    expect(burnedSince(third.seen, [wick, at('other', { burnedTokens: 9_000, burnSpentSol: 3 })], false)).toMatchObject({ mark: 0, sol: 0 })
  })
  it('counts what any of them burned and set aside since', () => {
    const { seen } = burnedSince(null, [wick, at('other', { burnedTokens: 9_000, burnSpentSol: 3 })], false)
    const now = burnedSince(seen, [wick, at('other', { burnedTokens: 9_500, burnSpentSol: 3, burnOwedSol: 0.1 })], false)
    expect(now.mark).toBe(500)
    expect(now.sol).toBeCloseTo(0.1)
  })
  it('sees what anybody else burned, though we booked nothing', () => {
    const { seen } = burnedSince(null, [wick], false, { supply: 997_000_000 })
    expect(burnedSince(seen, [wick], false, { supply: 997_000_000 }).mark).toBe(0)
    expect(burnedSince(seen, [wick], false, { supply: 996_990_000 }).mark).toBe(10_000)
  })
  it('counts a burn of ours once: when it is booked, or when the supply shows it, whichever the total follows', () => {
    const bought = (by: string, tokens: number) => [at('wick', { burnedTokens: by === 'wick' ? 1_000 + tokens : 1_000 }), at('other', { burnedTokens: by === 'other' ? 9_000 + tokens : 9_000 })]
    // A listing's buyback is gone from the same supply as one of $WICK's own.
    for (const by of ['wick', 'other']) {
      for (const elsewhere of [0, 50_000]) {
        const supply = 1_000_000_000 - 10_000 - elsewhere
        const steps = [
          { listings: bought(by, 500.6), supply }, // booked, the supply not read again yet
          { listings: bought(by, 500.6), supply: supply - 501 },
          { listings: bought(by, 500.6), supply: supply - 501 },
          { listings: bought(by, 0), supply }, // an older answer
          { listings: bought(by, 500.6), supply: supply - 501 },
        ]
        let seen: Seen = burnedSince(null, bought(by, 0), false, { supply }).seen
        const news = steps.map(s => {
          const now = burnedSince(seen, s.listings, false, s)
          seen = now.seen
          return Math.round(now.mark)
        })
        expect(news).toEqual(elsewhere ? [0, 501, 0, 0, 0] : [501, 0, 0, 0, 0])
      }
    }
  })
  it('says nothing about the past when the supply is read for the first time', () => {
    const { seen } = burnedSince(null, [wick], false, {})
    const first = burnedSince(seen, [wick], false, { supply: 997_000_000 })
    expect(first.mark).toBe(0)
    expect(burnedSince(first.seen, [wick], false, { supply: 996_999_000 }).mark).toBe(1_000)
  })
})

describe('nextBurn', () => {
  it('says how much is set aside, and when it is on its way', () => {
    const at = (over: Parameters<typeof market>[0]) => nextBurn(burnTally([market(over)], false), 0.2)
    expect(at({ burnOwedSol: 0.0255164781 })).toBe('first burn: 0.026 of 0.2 SOL')
    expect(at({ burnOwedSol: 0.05, burnedTokens: 9 })).toBe('next burn: 0.050 of 0.2 SOL')
    expect(at({ burning: true })).toBe('buying it back now')
    expect(nextBurn({ tokens: 0, fuse: 0 }, null)).toBeNull()
  })
})
