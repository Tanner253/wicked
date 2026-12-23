import { describe, expect, it } from 'vitest'
import { saying, tuneOf } from './tune'

const NOW = 10_000 * 60_000
const ago = (min: number) => NOW - min * 60_000
type Heard = Parameters<typeof tuneOf>[0]
/** Half an hour ago the price was 1. */
const market = (price: number, over: Partial<Heard> = {}): Heard => ({
  now: NOW, price, prices: [{ at: ago(90), price: 7 }, { at: ago(31), price: 1 }, { at: ago(12), price: 3 }],
  round: 9, msLeft: 8 * 60_000, rules: { roundMinutes: 15 }, results: [], trades: [{ at: ago(2) }], ...over,
})
const result = (round: number, winners: number) => ({ round, winners: Array(winners).fill({}) }) as unknown as Heard['results'][number]

describe('the tune', () => {
  it('follows the last half hour of the price', () => {
    expect([1.2, 1.03, 1.005, 0.95, 0.8].map(p => tuneOf(market(p)).phase)).toEqual(['bull', 'open', 'crab', 'bear', 'crash'])
  })
  it('is a quiet one while nobody trades, whatever the price did', () => {
    expect(tuneOf(market(1.4, { trades: [{ at: ago(11) }] }))).toMatchObject({ phase: 'night', fast: 0 })
    expect(tuneOf(market(1.4, { trades: [] })).phase).toBe('night')
  })
  it('gets faster with every trade, up to a point', () => {
    const with_ = (n: number) => tuneOf(market(1, { trades: Array.from({ length: n }, () => ({ at: ago(1) })) })).fast
    expect(with_(5)).toBeCloseTo(0.2)
    expect(with_(90)).toBe(1)
  })
  it('tightens over the last minute, and not before', () => {
    const near = (msLeft: number) => tuneOf(market(1, { msLeft })).near
    expect(near(61_000)).toBe(0)
    expect(near(60_000)).toBeCloseTo(0.35)
    expect(near(30_000)).toBeCloseTo(0.675)
    expect([near(0), near(-500)]).toEqual([1, 1])
    const last = tuneOf(market(1.2, { msLeft: 20_000 }))
    expect(last.phase).toBe('bull')
    expect(saying(last)).toBe('The round is about to end')
    expect(saying({ ...last, near: 0 })).toBe('The price is climbing')
  })
  it('celebrates a payout for a while, and only a payout', () => {
    const start = { msLeft: 14 * 60_000 }
    expect(tuneOf(market(0.8, { ...start, results: [result(8, 3)] }))).toMatchObject({ phase: 'euphoria', word: 'Holders just got paid' })
    expect(tuneOf(market(0.8, { ...start, results: [result(8, 0)] })).phase).toBe('crash')
    expect(tuneOf(market(0.8, { ...start, results: [result(7, 3)] })).phase).toBe('crash')
    expect(tuneOf(market(0.8, { msLeft: 11 * 60_000, results: [result(8, 3)] })).phase).toBe('crash')
  })
  it('copes with a market that has no past yet', () => {
    expect(tuneOf(market(1, { prices: [] })).phase).toBe('crab')
    expect(tuneOf(market(1.5, { prices: [{ at: ago(4), price: 1 }] })).phase).toBe('bull')
  })
})
