import { describe, expect, it } from 'vitest'
import { applyReward, applyTrade, newHolder } from '@/engine/ledger'
import type { Trade } from '@/engine/types'
import { foldWallet } from '@/live/fold'
import type { LedgerEvent } from '@/live/parse'
import { pnlOf } from './pnl'

const trade = (side: 'buy' | 'sell', tokens: number, sol: number, at: number): Trade => ({ id: `${at}`, wallet: 'A', side, tokens, sol, at, venue: 'curve' })

describe('profit and loss', () => {
  it('counts the bag, every sale and every payout against what was put in', () => {
    let h = applyTrade(newHolder('A'), trade('buy', 1000, 2, 1))
    expect(pnlOf(h, 0.001)).toMatchObject({ putIn: 2, worth: 1, sold: 0, paid: 0, net: -1, netPct: -50 })
    h = applyReward(h, 0, 3, 0.25)
    expect(pnlOf(h, 0.001)).toMatchObject({ paid: 0.25, net: -0.75 })
    h = applyTrade(h, trade('sell', 400, 1.5, 2))
    expect(pnlOf(h, 0.001).net).toBeCloseTo(0.6 + 1.5 + 0.25 - 2)
  })

  it('comes out the same from the live ledger, and says when transfers leave a gap', () => {
    const e = (kind: LedgerEvent['kind'], tokens: number, sol: number, slot: number): LedgerEvent => ({ id: `${slot}`, sig: `${slot}`, slot, ix: 0, at: slot, wallet: 'A', kind, tokens, sol, venue: 'curve', pre: null, post: null })
    const live = foldWallet('A', [e('buy', 1000, 2, 1), e('sell', 300, 0.9, 2), e('sell', 100, 0.6, 3)], { lastWinRound: 3, paidSol: 0.25 })
    expect(live.soldSol).toBeCloseTo(1.5)
    expect(pnlOf(live, 0.001)).toMatchObject({ putIn: 2, paid: 0.25, partial: false })
    expect(pnlOf(live, 0.001).net).toBeCloseTo(0.35)
    expect(pnlOf(foldWallet('A', [e('in', 500, 0, 1)]), 0.001)).toMatchObject({ netPct: null, partial: true })
  })
})
