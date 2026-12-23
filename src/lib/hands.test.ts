import { describe, expect, it } from 'vitest'
import type { Holder } from '@/engine/types'
import { HANDS_CHART_MS, handsFrom, handsOf, worstDrop } from './hands'

const holder = (wallet: string, more: Partial<Holder> = {}): Holder => ({
  wallet,
  balance: 5_000,
  bought: 5_000,
  spent: 1,
  firstBuyAt: 1_000,
  sold: false,
  movedOut: false,
  gotTransfer: false,
  lastWinRound: null,
  ...more,
})

describe('who never sold', () => {
  it('lists the longest held first, and the bigger bag of two that bought at once', () => {
    const list = handsOf([holder('late', { firstBuyAt: 9_000 }), holder('small'), holder('big', { balance: 8_000 })], 1_000)
    expect(list.map(h => h.wallet)).toEqual(['big', 'small', 'late'])
  })

  it('leaves out whoever sold, sent any away, only received some, holds too little, or is skipped', () => {
    const list = handsOf(
      [
        holder('ok'),
        holder('sold', { sold: true }),
        holder('moved', { movedOut: true }),
        holder('gift', { bought: 0, firstBuyAt: null, gotTransfer: true }),
        holder('dust', { balance: 999 }),
        holder('creator'),
      ],
      1_000,
      w => w === 'creator',
    )
    expect(list).toEqual([{ wallet: 'ok', since: 1_000, balance: 5_000 }])
  })

  it('never lists an empty wallet, even where any bag counts', () => {
    expect(handsOf([holder('empty', { balance: 0 })], 0)).toEqual([])
  })
})

describe('the drop a wallet sat through', () => {
  const prices = [10, 20, 8, 12, 30, 24].map((price, i) => ({ at: i * 100, price }))

  it('is the deepest fall from a high to a later low', () => {
    expect(worstDrop(prices, 0)).toEqual({ pct: 60, high: { at: 100, price: 20 }, low: { at: 200, price: 8 } })
  })

  it('counts only from the first buy, at the price of that moment', () => {
    // Bought at 14, halfway down.
    expect(worstDrop(prices, 150)?.pct).toBeCloseTo((1 - 8 / 14) * 100)
    expect(worstDrop(prices, 250)?.pct).toBeCloseTo(20)
  })

  it('is nothing while the price only rose, or before there is one', () => {
    expect(worstDrop(prices.slice(0, 2), 0)).toBeNull()
    expect(worstDrop(prices, 600)).toBeNull()
    expect(worstDrop([], 0)).toBeNull()
  })
})

describe('the chart behind the board', () => {
  it('starts just before the first buy, a week back at most, and is never empty', () => {
    const now = 10 * HANDS_CHART_MS
    const at = (since: number) => handsFrom([{ wallet: 'a', since, balance: 1 }], now)
    expect(at(now - 100 * 60_000)).toBe(now - 102 * 60_000)
    expect(at(now - 2 * HANDS_CHART_MS)).toBe(now - HANDS_CHART_MS)
    expect(at(now)).toBe(now - 10 * 60_000)
    expect(handsFrom([], now)).toBeLessThan(now)
  })
})
