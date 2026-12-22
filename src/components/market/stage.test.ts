import { describe, expect, it } from 'vitest'
import { DemoMarket } from '@/demo/market'
import { STAGE, stageModel } from './stage'

describe('depth stage layout', () => {
  const market = new DemoMarket(123, undefined, 70)
  const model = stageModel(market, market.ranked())

  it('keeps every bubble inside the stage', () => {
    expect(model.bubbles.length).toBeGreaterThan(5)
    for (const b of model.bubbles) {
      expect(b.x).toBeGreaterThanOrEqual(STAGE.left)
      expect(b.x).toBeLessThanOrEqual(STAGE.right)
      expect(b.y).toBeGreaterThan(STAGE.skyBottom)
      expect(b.y).toBeLessThanOrEqual(STAGE.floor)
    }
  })

  it('puts wallets further underwater lower down', () => {
    const under = model.bubbles
      .filter(b => (b.row.verdict.drawdownPct ?? 0) < 0)
      .sort((a, b) => a.row.verdict.drawdownPct! - b.row.verdict.drawdownPct!)
    expect(under.length).toBeGreaterThan(2)
    for (let i = 1; i < under.length; i++) expect(under[i - 1].y).toBeGreaterThanOrEqual(under[i].y)
    for (const b of model.bubbles.filter(b => (b.row.verdict.drawdownPct ?? 0) > 0)) expect(b.y).toBeLessThan(STAGE.surface)
  })

  it('marks at most three wallets to be paid, in order, within the pot', () => {
    const paid = model.bubbles.filter(b => b.kind === 'paid').sort((a, b) => a.place! - b.place!)
    expect(paid.length).toBeGreaterThan(0)
    expect(paid.length).toBeLessThanOrEqual(3)
    expect(paid.map(b => b.place)).toEqual(paid.map((_, i) => i + 1))
    expect(paid.reduce((s, b) => s + b.payout!, 0)).toBeLessThanOrEqual(market.pot)
  })

  it('shows the hold period as the last stretch of the window', () => {
    const holding = model.bubbles.filter(b => b.kind === 'holding')
    for (const b of holding) {
      expect(b.x).toBeGreaterThanOrEqual(model.holdFrom - 0.01)
      expect(b.holdProgress).toBeGreaterThanOrEqual(0)
      expect(b.holdProgress).toBeLessThan(1)
    }
  })

  it('draws the price and marks past payouts', () => {
    expect(model.pricePath.startsWith('M')).toBe(true)
    expect(model.payouts.length).toBeGreaterThan(1)
  })
})
