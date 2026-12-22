import { describe, expect, it } from 'vitest'
import { money, signedMoney, solText, usd } from './money'

describe('money', () => {
  it('writes dollars the way traders do', () => {
    expect([15_000, 15_340, 1_240_000, 2_000_000, 250_400, 999.6, 412, 4.1, 0.324, 0.001, 0, -8.4].map(usd)).toEqual([
      '$15k', '$15.3k', '$1.24M', '$2M', '$250k', '$1k', '$412', '$4.10', '$0.32', '<$0.01', '$0', '\u2212$8.40',
    ])
  })
  it('keeps SOL readable at both ends', () => {
    expect([0.0324, 1.412, 46.6, 1250.4, 26_100, -0.5, 0].map(solText)).toEqual(['0.032 SOL', '1.41 SOL', '46.6 SOL', '1250.4 SOL', '26.1k SOL', '\u22120.500 SOL', '0 SOL'])
  })
  it('falls back to SOL until there is a dollar price', () => {
    expect(money(2, 'usd', 57.5)).toBe('$115')
    expect(money(2, 'usd', null)).toBe('2.00 SOL')
    expect(money(2, 'sol', 57.5)).toBe('2.00 SOL')
    expect(signedMoney(2, 'usd', 57.5)).toBe('+$115')
    expect(signedMoney(-2, 'sol', null)).toBe('\u22122.00 SOL')
  })
})
