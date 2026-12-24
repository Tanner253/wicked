import { describe, expect, it } from 'vitest'
import type { RoundResult } from '@/data/view'
import { wickRules } from '@/engine/listing'
import { DEFAULT_RULES } from '@/engine/rules'
import { potFill, potPace, stillNeeds } from './pot-fill'
import { carried } from './round-text'
import { paysOrEnds } from './why'

const round = (n: number, winners = 0) => ({ round: n, winners: Array(winners).fill({ wallet: 'A' }) }) as unknown as RoundResult
const market = (over: object) => ({ rules: wickRules(), now: 0, pot: 0.1, minPot: 0.25, results: [round(9), round(8), round(7, 3), round(6)], counts: { qualify: 3, holding: 0, profit: 0 }, ranked: () => [], ...over })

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

  it('says when it will be full, going by what came in since the last payout', () => {
    const HOUR = 3_600_000
    // Round n ended n quarters of an hour in, with this much in the pot.
    const ended = (n: number, potBefore: number, winners = 0) => ({ ...round(n, winners), at: (n * HOUR) / 4, potBefore })
    const at = (now: number, pot: number, ...results: RoundResult[]) => potPace(market({ now: now * HOUR, pot, results }))
    const three = [ended(12, 0.15), ended(11, 0.14), ended(4, 0.05), ended(3, 0.3, 5)]
    expect(at(4, 0.2, ...three)).toEqual({ left: 'about an hour', over: 'the last 3 hours' })
    expect(at(4, 0.11, ...three)).toEqual({ left: 'about 7 hours', over: 'the last 3 hours' })
    expect(at(4, 0.24, ...three)).toEqual({ left: 'less than an hour', over: 'the last 3 hours' })
    expect(at(2, 0.1, ended(7, 0.08), ended(4, 0.05))).toEqual({ left: 'about 3 hours', over: 'the last hour' })
    // Too short a time to go by, not filling, more than a day, already full, and no round since the payout.
    expect(at(1.9, 0.1, ended(7, 0.08), ended(4, 0.05))).toBeNull()
    expect(at(4, 0.05, ...three)).toBeNull()
    expect(at(4, 0.06, ...three)).toBeNull()
    expect(at(4, 0.25, ...three)).toBeNull()
    expect(at(4, 0.1, ended(3, 0.3, 5))).toBeNull()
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
    expect(carried({ status: 'paused', potBefore: 1, locked: { inLine: 8 } }, fmt)).toBe('8 in line, but payouts were paused until a new all-time high. The pot carried into the next round.')
  })
})
