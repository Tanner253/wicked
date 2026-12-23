import { describe, expect, it } from 'vitest'
import type { LiveResult } from '@/live/snapshot'
import { STICKS, paidPost, payoutsTo, sticks, times, type PaidRound, type PaidWallet } from './paid-wallet'

const round = (n: number, winners: [string, number][]): LiveResult => ({
  round: n, at: n * 1_000, potBefore: 1, split: { payout: 1, burn: 0, platform: 0, winners: [], carry: 0 },
  winners: winners.map(([wallet, sol], i) => ({ wallet, place: i + 1, sol, tokens: 0, drawdownPct: -30 - i })), status: 'paid', sig: `tx${n}`,
})
const paid = (n: number, sol = 0.1): PaidRound => ({ round: n, at: n, place: 1, of: 3, sol, drawdownPct: -20, sig: null })
const wallet = (rounds: PaidRound[]): PaidWallet => ({ wallet: 'W', sol: rounds.reduce((s, r) => s + r.sol, 0), place: 1, wallets: 9, neverSold: true, rounds, now: 0 })

describe('what the pot paid one wallet', () => {
  it('picks its payouts out of the rounds, with the place, the amount and the transaction', () => {
    expect(payoutsTo('B', [round(9, [['A', 0.3], ['B', 0.2]]), round(7, [['A', 0.1]]), round(4, [['B', 0.5]])])).toEqual([
      { round: 9, at: 9_000, place: 2, of: 2, sol: 0.2, drawdownPct: -31, sig: 'tx9' },
      { round: 4, at: 4_000, place: 1, of: 1, sol: 0.5, drawdownPct: -30, sig: 'tx4' },
    ])
    expect(payoutsTo('C', [round(9, [['A', 0.3]])])).toEqual([])
  })

  it('draws the latest payouts oldest first, each next to the biggest of them', () => {
    expect(sticks([paid(9, 0.1), paid(4, 0.4)])).toEqual([{ round: 4, sol: 0.4, tall: 1 }, { round: 9, sol: 0.1, tall: 0.25 }])
    const many = sticks(Array.from({ length: 20 }, (_, i) => paid(100 - i)))
    expect([many.length, many[0].round, many.at(-1)!.round]).toEqual([STICKS, 101 - STICKS, 100])
  })

  it('says how often in words', () => {
    expect([1, 2, 3, 12].map(times)).toEqual(['once', 'twice', '3 times', '12 times'])
    expect(paidPost(wallet([paid(1, 0.08)]), null, 'WICK')).toBe('Got wicked, got paid: 0.080 SOL from the $WICK pot.')
    expect(paidPost(wallet([paid(1), paid(2), paid(3)]), null, 'WICK')).toBe('Got wicked 3 times, got paid 3 times: 0.300 SOL from the $WICK pot so far.')
    expect(paidPost(wallet([paid(1), paid(2)]), '5SaD…bJcQ', 'WICK')).toBe('5SaD…bJcQ got wicked twice and got paid twice: 0.200 SOL from the $WICK pot so far.')
  })
})
