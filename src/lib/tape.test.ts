import { describe, expect, it } from 'vitest'
import { candleHeight, labelledTrades } from './tape'

describe('the trade tape', () => {
  it('draws small trades small but visible, and nothing taller than the tape', () => {
    expect([0, 0.01, 1, 5, 20].map(candleHeight)).toEqual([6, 8, 28, 56, 56])
  })
  it('labels the largest trades, far enough apart, and never the newest', () => {
    const trades = [9, 1, 1, 1, 5, 4, 1, 1, 1, 3].map(sol => ({ sol }))
    expect([...labelledTrades(trades, 4, 3)]).toEqual([4, 9])
  })
})
