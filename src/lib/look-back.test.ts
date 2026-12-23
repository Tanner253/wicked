import { describe, expect, it } from 'vitest'
import { about, aboutUsd, dayOf, lookBackPost, readTrading, rhythm, type FeeTables } from './look-back'

const MINT = '3Uy5Cjyp687zxnt3uYi1uBPRJeteU1scDQTWksJkpump'
const POOL = '7wqKtk5EXDjkMeHMV2BxiMvki4HDFf8Rt34ebUW251jh'
const SOL = 'So11111111111111111111111111111111111111112'
const NOW = 1_800_000_000_000
/** As pump.fun's tables stood on the chain on December 23, 2026, the first rows. */
const TABLES: FeeTables = { curve: [{ from: 0, bps: 30 }], pool: [{ from: 0, bps: 30 }, { from: 420, bps: 95 }, { from: 1470, bps: 90 }] }

/** A pair at 50 dollars a SOL and a market cap of 1,000 SOL. */
const pair = (over: object = {}) => ({
  chainId: 'solana', dexId: 'pumpswap', pairAddress: POOL, baseToken: { address: MINT }, quoteToken: { address: SOL },
  priceNative: '0.000001', priceUsd: '0.00005', marketCap: 50_000, volume: { h24: 24_000, h6: 6_000, h1: 1_000 }, priceChange: {}, pairCreatedAt: NOW - 5 * 86_400_000, ...over,
})

describe('a coin’s last day of trading', () => {
  it('is read in stretches, each at its own market cap', () => {
    const t = readTrading(MINT, POOL, [pair({ priceChange: { h1: 0, h6: -50, h24: 100 } })], NOW)!
    expect(t.solUsd).toBeCloseTo(50)
    expect(t.hours).toBe(24)
    expect(t.stretches.map(s => [s.venue, Math.round(s.sol), Math.round(s.cap)])).toEqual([['pool', 20, 1000], ['pool', 100, 1414], ['pool', 360, 1000]])
  })

  it('counts pump.fun’s curve and the coin’s own pool, and nobody else’s', () => {
    const curve = pair({ dexId: 'pumpfun', pairAddress: 'curve', volume: { h24: 5_000 }, pairCreatedAt: NOW - 6.2 * 3_600_000 })
    const others = [{ pairAddress: 'somebody else’s' }, { dexId: 'raydium' }, { quoteToken: { address: 'USDC' } }, { baseToken: { address: SOL } }, { chainId: 'base' }].map(pair)
    const t = readTrading(MINT, POOL, [curve, pair({ pairCreatedAt: NOW - 2 * 3_600_000 }), ...others], NOW)!
    expect(t.stretches.map(s => s.venue)).toEqual(['curve', 'pool', 'pool', 'pool'])
    expect(t.stretches.reduce((s, x) => s + x.sol, 0)).toBeCloseTo(580)
    expect(t.hours).toBe(6)
  })

  it('survives any answer', () => {
    for (const odd of [null, {}, [], 'x', [null], [pair({ priceUsd: 'abc' })], [pair({ priceNative: '0' })]]) expect(readTrading(MINT, POOL, odd, NOW)).toBeNull()
    const t = readTrading(MINT, POOL, [pair({ volume: { h24: 100, h6: 900, h1: 'x' }, priceChange: { h24: -100 } })], NOW)!
    expect(t.stretches.every(s => s.sol >= 0 && Number.isFinite(s.cap))).toBe(true)
    expect(t.stretches.reduce((s, x) => s + x.sol, 0)).toBeCloseTo(2)
    expect(dayOf(readTrading(MINT, POOL, [pair({ volume: undefined })], NOW)!, TABLES)).toMatchObject({ volumeSol: 0, feesSol: 0, payouts: 0 })
  })
})

describe('what it would have put in a pot', () => {
  it('goes by the table of the place and the market cap, or by the rate the creator set', () => {
    const at = (venue: 'curve' | 'pool', cap: number, own?: number) => dayOf({ stretches: [{ venue, sol: 1_000, cap }], hours: 24 }, TABLES, own).feesSol
    expect([at('curve', 5_000), at('pool', 419), at('pool', 420), at('pool', 9_000), at('pool', 9_000, 100)].map(n => +n.toFixed(4))).toEqual([3, 3, 9.5, 9, 10])
  })

  it('splits all of the fees the way a listing does', () => {
    const d = dayOf({ stretches: [{ venue: 'pool', sol: 1_000, cap: 500 }], hours: 24 }, TABLES)
    expect([d.holdersSol, d.burnSol, d.platformSol].map(n => +n.toFixed(4))).toEqual([8.36, 0.76, 0.38])
    expect(d.holdersSol + d.burnSol + d.platformSol).toBeCloseTo(d.feesSol)
    expect(d.payouts).toBe(96)
  })

  it('never says more rounds could have paid than there were, or than the fees would fill', () => {
    const rounds = (sol: number, hours: number) => dayOf({ stretches: [{ venue: 'curve', sol, cap: 100 }], hours }, TABLES).payouts
    expect([rounds(100_000, 2), rounds(1, 24)]).toEqual([8, 0])
    expect(rounds(10, 24)).toBeLessThanOrEqual(3)
  })
})

it('says what that is round by round', () => {
  expect(rhythm({ feesSol: 5.6, payouts: 96 }, 24)).toBe('Enough for a pot of about 0.058 SOL every 15 minutes.')
  expect(rhythm({ feesSol: 0.1, payouts: 7 }, 24)).toBe('Enough to fill the pot about 7 times.')
  expect(rhythm({ feesSol: 0.02, payouts: 1 }, 24)).toBe('Enough to fill the pot about once.')
  expect(rhythm({ feesSol: 0.001, payouts: 0 }, 1)).toBe('Not enough to fill the pot once.')
})

it('an estimate has two figures, or three after a 1', () => {
  expect([aboutUsd(4.93, 59.4), aboutUsd(0.026, 59.4), aboutUsd(0.01, 59.4)]).toEqual(['$290', '$2', 'under $1'])
  expect([0, 0.004, 0.0523, 4.931, 58.2, 4_567].map(about)).toEqual(['0', 'under 0.01', '0.052', '4.9', '58', '4,600'])
  // Shown one above the other: 88% of the first is the second.
  expect([104.5, 91.96].map(about)).toEqual(['105', '92'])
  expect([11.89, 10.46, 0.118, 1_271, 99.96].map(about)).toEqual(['11.9', '10.5', '0.118', '1,270', '100'])
  expect(lookBackPost('POPCAT', 4.93, 24)).toBe('If $POPCAT was on Wicked, the last 24 hours of trading would have put about 4.9 SOL aside for holders who are down and never sold.')
  expect(lookBackPost('NEW', 0.4, 1)).toContain('the last hour of trading')
})
