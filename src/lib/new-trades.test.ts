import { describe, expect, it } from 'vitest'
import { isBig, newTrades } from './new-trades'

const trade = (id: number, sol = 0.1) => ({ id: `t${id}`, sol })
const list = (n: number, sol?: number) => Array.from({ length: n }, (_, i) => trade(i, sol))

describe('new trades', () => {
  it('finds what the last answer didn’t have, and nothing on the first look', () => {
    const before = list(3)
    const seen = new Set(before.map(t => t.id))
    expect(newTrades(null, before)).toEqual([])
    expect(newTrades(seen, before)).toEqual([])
    expect(newTrades(seen, [trade(9), ...before])).toEqual([trade(9)])
    expect(newTrades(seen, list(80))).toHaveLength(77)
  })
  it('calls a trade big when it stands out from the latest ones', () => {
    expect(isBig(trade(99, 0.7), [trade(99, 0.7), ...list(59)])).toBe(true)
    expect(isBig(trade(99, 0.15), [trade(99, 0.15), ...list(59)])).toBe(false)
    expect(isBig(trade(99, 0.7), [trade(99, 0.7), ...list(59, 2)])).toBe(false)
  })
})
