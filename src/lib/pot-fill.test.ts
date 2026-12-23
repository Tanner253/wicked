import { describe, expect, it } from 'vitest'
import type { RoundResult } from '@/data/view'
import { wickRules } from '@/engine/listing'
import { DEFAULT_RULES } from '@/engine/rules'
import { potFill, stillNeeds } from './pot-fill'
import { carried } from './round-text'
import { paysOrEnds } from './why'

const round = (n: number, winners = 0) => ({ round: n, winners: Array(winners).fill({ wallet: 'A' }) }) as unknown as RoundResult
const market = (over: object) => ({ rules: wickRules(), pot: 0.1, minPot: 0.25, results: [round(9), round(8), round(7, 3), round(6)], counts: { qualify: 3, holding: 0, profit: 0 }, ranked: () => [], ...over })

describe('how full the pot is', () => {
  it('counts what it holds, and the rounds that rolled over since the last payout', () => {
    expect(potFill(market({}))).toEqual({ needs: 0.25, share: 0.4, full: false, rolled: 2, orMore: false })
    expect(potFill(market({ pot: 0.6 }))).toMatchObject({ share: 1, full: true })
    expect(potFill(market({ results: [round(9), round(8)] }))).toMatchObject({ rolled: 2, orMore: true })
    expect(potFill(market({ results: [round(2), round(1)] }))).toMatchObject({ rolled: 2, orMore: false })
    expect(potFill(market({ results: [] }))).toMatchObject({ rolled: 0, orMore: false })
    // The last payout is further back than the rounds here go, or there never was one.
    expect(potFill(market({ results: [round(9), round(8)], lastPaid: round(3, 2) }))).toMatchObject({ rolled: 6, orMore: false })
    expect(potFill(market({ results: [round(9), round(8)], lastPaid: null }))).toMatchObject({ rolled: 9, orMore: false })
  })

  it('says nothing where a pot of any size pays', () => {
    expect(potFill(market({ rules: DEFAULT_RULES, minPot: 0.01 }))).toBeNull()
    expect(stillNeeds(market({ rules: DEFAULT_RULES, minPot: 0.01 }))).toBeNull()
  })

  it('a round only pays with a full pot and somebody in line', () => {
    expect([stillNeeds(market({})), stillNeeds(market({ pot: 0.25 }))]).toEqual([0.25, null])
    expect(paysOrEnds(market({}))).toBe('ends')
    expect(paysOrEnds(market({ pot: 0.25 }))).toBe('pays')
    expect(paysOrEnds(market({ pot: 0.25, counts: { qualify: 0, holding: 0, profit: 0 } }))).toBe('ends')
  })

  it('nothing is said to pay while payouts are off, or while the shares are too small to send', () => {
    const any = { rules: DEFAULT_RULES, minPot: 0.01 }
    expect(paysOrEnds(market({ pot: 0.25, holdsBack: 'off' }))).toBe('ends')
    expect(paysOrEnds(market({ ...any, pot: 0.005 }))).toBe('ends')
    expect(paysOrEnds(market({ ...any, pot: 0.1 }))).toBe('pays')
    expect(paysOrEnds(undefined)).toBe('ends')
  })

  it('a round that rolled over says why', () => {
    const fmt = (n: number) => `${n} SOL`
    expect(carried({ status: 'rollover', potBefore: 0.1, small: { inLine: 8, min: 0.25 } }, fmt)).toBe('8 in line, but the pot held 0.1 SOL of the 0.25 SOL it takes to pay. It rolled into the next round.')
    expect(carried({ status: 'rollover', potBefore: 0.1 }, fmt)).toContain('Nobody qualified')
  })
})
