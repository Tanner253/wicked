import { describe, expect, it } from 'vitest'
import { burnTally, nextBurn } from './burn'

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

describe('nextBurn', () => {
  it('says how much is set aside, and when it is on its way', () => {
    const at = (over: Parameters<typeof market>[0]) => nextBurn(burnTally([market(over)], false), 0.2)
    expect(at({ burnOwedSol: 0.0255164781 })).toBe('first burn: 0.026 of 0.2 SOL')
    expect(at({ burnOwedSol: 0.05, burnedTokens: 9 })).toBe('next burn: 0.050 of 0.2 SOL')
    expect(at({ burning: true })).toBe('buying it back now')
    expect(nextBurn({ tokens: 0, fuse: 0 }, null)).toBeNull()
  })
})
