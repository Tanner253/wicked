import { describe, expect, it } from 'vitest'
import { wickRules } from '@/engine/listing'
import { rank } from '@/engine/ranking'
import type { Holder } from '@/engine/types'
import { nextInLine } from './next-in-line'

const NOW = 1_800_000_000_000
const holder = (wallet: string, spent: number, more: Partial<Holder> = {}): Holder => ({
  wallet,
  balance: 1_000_000,
  bought: 1_000_000,
  spent,
  firstBuyAt: NOW - 3_600_000,
  sold: false,
  movedOut: false,
  gotTransfer: false,
  lastWinRound: null,
  ...more,
})
/** Everybody ranked at this price. */
const at = (price: number, ...holders: Holder[]) => rank(holders, { price, pot: 1, now: NOW, round: 9 }, wickRules())

describe('who a dip puts in line first', () => {
  it('goes by the price each wallet needs, not by who is up the least', () => {
    // Both are in profit at 2e-6. B paid more per token, but holds so little that it takes a deeper dip to be down 0.05 SOL.
    const rows = at(2e-6, holder('A', 1.8), holder('B', 0.19, { balance: 100_000, bought: 100_000 }), holder('C', 1.5))
    const next = nextInLine(rows, 2e-6)
    expect(next.map(n => n.wallet)).toEqual(['A', 'C', 'B'])
    expect(next[0].at).toBeCloseTo(1.75e-6, 12)
    expect(next[0].away).toBeCloseTo(12.5, 6)
    // And at that price it is in line.
    expect(at(1.7499e-6, holder('A', 1.8))[0].verdict.eligible).toBe(true)
    expect(at(1.7501e-6, holder('A', 1.8))[0].verdict.eligible).toBe(false)
  })

  it('leaves out whoever the price alone would not put in line, and whoever is in it already', () => {
    const rows = at(
      2e-6,
      holder('SOLD', 1.9, { sold: true }),
      holder('MOVED', 1.9, { movedOut: true }),
      holder('NEW', 1.9, { firstBuyAt: NOW - 60_000 }),
      holder('SMALL', 0.0019, { balance: 500, bought: 500 }),
      holder('TINY', 0.04, { balance: 20_000, bought: 20_000 }),
      holder('IN', 5),
    )
    expect(nextInLine(rows, 2e-6)).toEqual([])
    expect(nextInLine(rows, 0)).toEqual([])
  })

  it('says a wallet is there once the price is, while the average still has to follow', () => {
    expect(nextInLine(at(2e-6, holder('A', 1.8)), 1.7e-6)).toEqual([{ wallet: 'A', at: expect.closeTo(1.75e-6, 12), away: 0 }])
  })
})
