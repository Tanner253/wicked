import { describe, expect, it } from 'vitest'
import { judge, DEFAULT_RULES } from '@/engine/rules'
import { newHolder } from '@/engine/ledger'
import type { Holder } from '@/engine/types'
import { answerFor, type Holds } from './answer'
import { addressIn } from './my-wallet'

const MIN = 60_000
const now = 100 * MIN
const ctx = { price: 1e-6, pot: 1, now, round: 5 }
const deep: Holder = { ...newHolder('W'), balance: 1e6, bought: 1e6, spent: 2, firstBuyAt: now - 60 * MIN }
const ask = (over: Partial<Holder>, place: number | null = null, practice = false, price = 1e-6, holds: Holds = null) => {
  const holder = { ...deep, ...over }
  return answerFor({ holder, verdict: judge(holder, { ...ctx, price }, DEFAULT_RULES), place, gets: place ? '$4.20' : null, rules: DEFAULT_RULES, practice, holds, cap: p => `$${(p * 1e9).toFixed(0)}` })
}

describe('do I qualify?', () => {
  it('says what the wallet’s place would pay, and never promises it in a practice run', () => {
    expect(ask({}, 2)).toEqual({ word: 'Yes', tone: 'in', text: 'You’re #2 in line: $4.20 is yours at 0:00 if the price stays here.' })
    expect(ask({}, 2, true).text).toContain('would be yours')
    expect(ask({}, 7)).toMatchObject({ word: 'Yes', tone: 'line', text: expect.stringContaining('#7 in line. The pot pays the first 3') })
    expect(ask({}, null)).toMatchObject({ tone: 'line', text: expect.stringContaining('further back') })
  })
  it('names no amount a round ending now wouldn’t pay', () => {
    expect(ask({}, 1, false, 1e-6, 'small')).toEqual({ word: 'Yes', tone: 'in', text: 'You’re #1 in line, but the pot is still filling. This round would roll over.' })
    expect(ask({}, 1, false, 1e-6, 'off').text).toBe('You’re #1 in line: $4.20 would be yours if payouts were switched on.')
    expect(ask({}, 1, false, 1e-6, 'high').text).toBe('You’re #1 in line, but payouts are paused until a new all-time high. This round rolls over.')
  })
  it('names the one thing in the way, and whether it can change', () => {
    expect(ask({ sold: true })).toMatchObject({ word: 'No', tone: 'out', text: expect.stringContaining('sold') })
    expect(ask({ movedOut: true })).toMatchObject({ word: 'No', tone: 'out' })
    expect(ask({ firstBuyAt: now - 5 * MIN, recent: [{ at: now - 5 * MIN, tokens: 1e6, sol: 2 }] })).toEqual({ word: 'Not yet', tone: 'wait', text: '10:00 left to hold.' })
    expect(ask({}, null, false, 3e-6)).toMatchObject({ word: 'Not now', text: 'You’re up 50.0%. The pot pays wallets below their average buy. You’d qualify at a market cap of $1950 or lower, 35.0% under where it is now.' })
    expect(ask({ balance: 500 })).toMatchObject({ word: 'Not now', text: expect.stringContaining('holds 500 tokens') })
    expect(ask({ bought: 0, spent: 0, firstBuyAt: null, gotTransfer: true })).toMatchObject({ word: 'Not now', text: expect.stringContaining('was sent') })
    expect(ask({ lastWinRound: 4 })).toMatchObject({ word: 'Not yet', text: expect.stringContaining('won last round') })
    expect(ask({ paidSol: 0.98 })).toMatchObject({ word: 'Not now', text: expect.stringContaining('0.020 SOL is left, and it takes 0.05 to be paid again.') })
    expect(ask({ paidSol: 1.2 })).toMatchObject({ word: 'Not now', text: expect.stringContaining('back all you’re down. You’d have to be down another 0.05 SOL to be paid again.') })
    expect(ask({ balance: 6e4, bought: 6e4, spent: 0.1 })).toMatchObject({ text: 'You’re down 0.040 SOL, and it takes at least 0.05. You’d qualify at a market cap of $833 or lower, 16.7% under where it is now.' })
  })
  it('says so when the buys are too small to ever qualify', () => {
    const never = 'Your counted buys come to no more than the 0.05 SOL you’d have to be down, so they can’t qualify.'
    expect(ask({ balance: 2e4, bought: 2e4, spent: 0.04 })).toMatchObject({ word: 'Not now', text: never })
    expect(ask({ balance: 2e4, bought: 2e4, spent: 0.04 }, null, false, 3e-6)).toMatchObject({ word: 'Not now', text: never })
  })
})

it('finds the address in whatever was pasted', () => {
  const a = '4Vc5R4YfL6gvGhXGmCAwF5xobeEqwgHxgtsW4sWfEF15'
  for (const text of [a, `  ${a}\n`, `https://solscan.io/account/${a}`, `https://pump.fun/profile/${a}?tab=coins`]) expect(addressIn(text)).toBe(a)
  for (const text of ['', 'hello', a.slice(0, 20), a + a, a.replace('4', '0'), a.slice(0, -1), `${a.slice(0, 20)}${a.slice(21)}`]) expect(addressIn(text)).toBeNull()
})
