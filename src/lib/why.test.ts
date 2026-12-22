import { describe, expect, it } from 'vitest'
import { judge, DEFAULT_RULES } from '@/engine/rules'
import type { RoundResult } from '@/demo/market'
import type { Holder } from '@/engine/types'
import { blockedBy, nobodyPaidYet, qualifying, whyNobody, whyShort } from './why'

const MIN = 60_000
const NOW = 1_800_000_000_000
const holder = (over: Partial<Holder> = {}): Holder => ({ wallet: 'W', balance: 1_000_000, bought: 1_000_000, spent: 1, firstBuyAt: NOW - 60 * MIN, sold: false, movedOut: false, gotTransfer: false, lastWinRound: null, ...over })
const rows = (price: number, ...holders: Holder[]) => holders.map(h => ({ verdict: judge(h, { price, pot: 1, now: NOW, round: 5 }) }))

describe('why nobody qualifies', () => {
  it('counts every wallet once, at the first rule it does not meet', () => {
    // Paid 0.000001 each, so everybody still in is in profit at twice that.
    const blocked = blockedBy(rows(0.000002, holder(), holder(), holder({ firstBuyAt: NOW - 5 * MIN }), holder({ sold: true, balance: 0 }), holder({ movedOut: true })))
    expect(blocked).toEqual({ inLoss: 2, held: 1, neverSold: 1, neverMoved: 1 })
    expect(whyNobody(blocked, DEFAULT_RULES).map(l => `${l.n} ${l.text}`)).toEqual([
      '2 in profit, and the pot only pays wallets below their average buy',
      '1 still in the first 15 minutes after buying',
      '1 out for good: sold',
      '1 out for good: sent tokens to another wallet',
    ])
    expect(whyShort(blocked, DEFAULT_RULES)).toBe('2 in profit, 1 held under 15 min')
  })
  it('leaves out wallets that qualify', () => {
    expect(blockedBy(rows(0.0000005, holder()))).toEqual({})
    expect(whyShort({}, DEFAULT_RULES)).toBeNull()
    expect(whyShort({ neverSold: 3 }, DEFAULT_RULES)).toBeNull()
  })
  it('says nobody has been paid yet only while every round carried over for want of a holder who qualifies', () => {
    const round = (status: 'paid' | 'rollover' | 'failed' | 'missed') => ({ status }) as RoundResult
    const m = { round: 4, paidOutSol: 0, results: [round('rollover'), round('rollover'), round('rollover')] }
    expect(nobodyPaidYet(m)).toBe(true)
    expect(nobodyPaidYet({ ...m, round: 1, results: [] })).toBe(false)
    expect(nobodyPaidYet({ ...m, paidOutSol: 0.5 })).toBe(false)
    expect(nobodyPaidYet({ ...m, holdsBack: 'off' })).toBe(false)
    expect(nobodyPaidYet({ ...m, results: [round('failed'), round('rollover')] })).toBe(false)
  })
  it('counts who is in line from the whole board when it can', () => {
    expect(qualifying({ counts: { qualify: 7, holding: 1, profit: 0 }, ranked: () => [] })).toBe(7)
  })
  it('says when a loss is too small to be paid', () => {
    expect(whyShort(blockedBy(rows(0.00000099, holder())), DEFAULT_RULES)).toBe('1 down under 0.05 SOL')
  })
})
