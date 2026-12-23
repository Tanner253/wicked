import { describe, expect, it } from 'vitest'
import { chartGeometry, niceTicks, priceAt, spread } from './chart'

describe('the area under the average buy', () => {
  const prices = [{ at: 0, price: 4 }, { at: 50, price: 4 }, { at: 100, price: 2 }]
  const at = (buys: number[], entry: number | null = 3) => chartGeometry({ prices, from: 0, to: 100, entry, buys }, 100, 100, { x: 0, top: 0, bottom: 0 })
  it('starts when the wallet bought, not at the left edge', () => {
    const g = at([50])
    expect(g.entryX).toBe(50)
    expect(g.under).toMatch(/^M50\.0 /)
    expect(at([25]).under).toMatch(/^M25\.0 /)
  })
  it('spans the whole chart for a buy from before it, or when no buy is known', () => {
    for (const buys of [[-5], []]) {
      expect(at(buys).entryX).toBe(0)
      expect(at(buys).under).toMatch(/^M0\.0 /)
    }
    expect(at([50], null)).toMatchObject({ under: null, entryX: 0 })
  })
})

describe('a price the chart has to show', () => {
  const prices = [{ at: 0, price: 4 }, { at: 100, price: 3 }]
  const at = (dip?: number | null) => chartGeometry({ prices, from: 0, to: 100, entry: null, buys: [], dip }, 100, 100, { x: 0, top: 0, bottom: 0 })
  it('makes room for one below everything that was traded', () => {
    expect(at(2)).toMatchObject({ dipY: 100, end: [100, 50] })
    expect(at(3.5)).toMatchObject({ dipY: 50, end: [100, 100] })
  })
  it('is left alone without one', () => {
    for (const none of [undefined, null]) expect(at(none)).toMatchObject({ dipY: null, end: [100, 100] })
  })
})

describe('chart helpers', () => {
  it('reads the price at any moment, between samples and past the ends', () => {
    const prices = [{ at: 0, price: 1 }, { at: 10, price: 3 }, { at: 20, price: 2 }, { at: 40, price: 6 }]
    expect([-5, 0, 5, 10, 15, 30, 40, 99].map(t => priceAt(prices, t))).toEqual([1, 1, 2, 3, 2.5, 4, 6, 6])
    expect(priceAt([{ at: 3, price: 7 }], 1)).toBe(7)
  })
  it('picks round numbers for the scale', () => {
    expect(niceTicks(1830, 4210)).toEqual([2000, 3000, 4000])
    expect(niceTicks(0.9, 1.31).map(v => Number(v.toFixed(3)))).toEqual([1, 1.2])
    expect(niceTicks(5, 5)).toEqual([])
  })
  it('keeps labels apart, in order and inside the chart', () => {
    expect(spread([50, 52, 10], 16, 0, 200)).toEqual([50, 66, 10])
    const low = spread([190, 195, 199], 16, 0, 200)
    expect(low).toEqual([168, 184, 200])
    expect(spread([], 16, 0, 200)).toEqual([])
  })
})
