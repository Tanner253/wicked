import { describe, expect, it } from 'vitest'
import type { MarketView } from '@/data/view'
import { wickRules } from '@/engine/listing'
import { rankAtZero } from '@/engine/ranking'
import type { Holder } from '@/engine/types'
import { whatIf } from './what-if'

const rules = wickRules()
const NOW = 1_800_000_000_000
/** Paid `sol` for a million tokens, long ago. */
const holder = (wallet: string, sol: number, more: Partial<Holder> = {}): Holder => ({ wallet, balance: 1e6, bought: 1e6, spent: sol, firstBuyAt: NOW - 5 * 3_600_000, sold: false, movedOut: false, gotTransfer: false, lastWinRound: null, ...more })
const market = (pot: number, holders: Holder[], price = 1e-6) =>
  ({
    rules,
    pot,
    minPot: rules.minPotSol,
    price,
    results: [],
    lineAt: (p: number) => rankAtZero(holders, { price: p, pot, now: NOW, round: 5 }, NOW + 60_000, rules),
  }) as unknown as MarketView

describe('what a dip would pay', () => {
  const holders = [holder('top', 2), holder('mid', 1), holder('low', 0.5), holder('seller', 3, { sold: true })]

  it('puts wallets in line as the price falls, the deepest first', () => {
    const who = (down: number) => whatIf(market(1, holders), down)!.pays.map(p => p.wallet)
    expect(who(0)).toEqual(['top'])
    expect(who(20)).toEqual(['top', 'mid'])
    expect(who(70)).toEqual(['top', 'mid', 'low'])
  })

  it('never pays more than the pot, or anybody more than it would be down', () => {
    for (const down of [0, 20, 40, 60, 80]) {
      const w = whatIf(market(1, holders), down)!
      expect(w.pays.reduce((s, p) => s + p.sol, 0)).toBeLessThanOrEqual(1)
      for (const p of w.pays) expect(p.sol).toBeLessThanOrEqual(holders.find(h => h.wallet === p.wallet)!.spent - 1e6 * w.price + 1e-9)
    }
  })

  it('uses the smallest pot that pays while this one is still filling, and says so', () => {
    expect(whatIf(market(rules.minPotSol / 2, holders), 20)).toMatchObject({ pot: rules.minPotSol, full: false })
    expect(whatIf(market(3, holders), 20)).toMatchObject({ pot: 3, full: true })
  })

  it('marks where each of the others joins, never the one that sold', () => {
    const { joins } = whatIf(market(1, holders), 0)!
    expect(joins).toHaveLength(2)
    expect(joins[0]).toBeLessThan(joins[1])
    // At its mark a wallet is in line.
    expect(whatIf(market(1, holders), joins[1] + 0.01)!.pays).toHaveLength(3)
  })

  it('is nothing without a price', () => {
    expect(whatIf(market(1, holders, 0), 20)).toBeNull()
  })
})
