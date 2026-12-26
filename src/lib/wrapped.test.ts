import { describe, expect, it } from 'vitest'
import { because, coil, crowd, kindOf, NAMES, numbers, spell, wrappedPost, type Facts, type Kind, type WalletYear, type Wrapped } from './wrapped'

const HOUR = 3_600_000
const facts = (more: Partial<Facts> = {}): Facts => ({ since: 30 * HOUR, buys: 2, sells: 0, top: null, paid: null, held: true, moved: false, holds: true, ...more })
const paid = (times: number) => ({ sol: 0.2123, times, place: 4, wallets: 55, amounts: Array.from({ length: times }, () => 0.1) })
const year = (more: Partial<WalletYear> = {}): WalletYear => ({
  wallet: 'BAvUrFA7Yv51TYhroyrfUkATq4QrPYTr7ukAaUs2Frnv', kind: 'believer', since: 0, heldMs: 5 * HOUR, rounds: 20, buys: 2, sells: 0, spent: 1, marks: [], top: null, drop: null, held: true, place: 3, line: null, paid: null, ...more,
})
const coin: Wrapped['coin'] = {
  ticker: 'WICK', since: 0, until: 100 * HOUR, rounds: 400, volumeSol: 2345, holders: 124, neverSold: 43, pot: 2.5, paused: true, paid: { sol: 5.4359, times: 24, wallets: 55, amounts: [] }, burned: { tokens: 8e6, times: 7 }, high: null, line: [],
}

describe('what a wallet’s year is called', () => {
  it('goes by what it did, the rarest first', () => {
    const cases: [Partial<Facts>, Kind][] = [
      [{ top: { share: 0.93, at: 1 }, paid: paid(5) }, 'top'],
      [{ top: { share: 0.89, at: 1 }, paid: paid(3) }, 'regular'],
      [{ paid: paid(1), since: HOUR }, 'comeback'],
      [{ since: 23 * HOUR, buys: 5 }, 'stacker'],
      [{ since: 23 * HOUR, buys: 4 }, 'dayone'],
      [{ buys: 1 }, 'statue'],
      [{}, 'believer'],
      [{ held: false, sells: 1, top: { share: 1, at: 1 } }, 'juggler'],
      [{ held: false, sells: 1, holds: false, paid: paid(4) }, 'balloon'],
      [{ held: false, moved: true }, 'traveler'],
      [{ held: false, moved: true, sells: 2, holds: false }, 'balloon'],
    ]
    for (const [f, kind] of cases) expect(kindOf(facts(f), 0)).toBe(kind)
  })

  it('says why in words that fit every kind', () => {
    for (const kind of Object.keys(NAMES) as Kind[]) {
      const line = because(year({ kind, top: { share: 0.978, at: 1 }, paid: paid(3), buys: 7 }), 'WICK')
      expect(line).toMatch(/\.$/)
      expect(line).not.toMatch(/undefined|NaN|null/)
    }
    // Never rounded up to a top it didn't buy.
    expect(because(year({ kind: 'top', top: { share: 0.978, at: 1 } }), 'WICK')).toContain('97%')
  })
})

describe('its words and numbers', () => {
  it('spells out a length of time in two units at most', () => {
    expect(spell(100 * HOUR)).toBe('4 days and 4 hours')
    expect(spell(24 * HOUR)).toBe('1 day')
    expect(spell(HOUR + 60_000)).toBe('1 hour and 1 minute')
    expect(spell(0)).toBe('1 minute')
  })

  it('shows what the pot paid if it did, else the rounds held', () => {
    expect(numbers(year({ buys: 1 }))).toEqual([{ n: '1', what: 'buy' }, { n: '0', what: 'sells' }, { n: '20', what: 'rounds held' }])
    expect(numbers(year({ paid: paid(2) }))[2]).toEqual({ n: '+0.212', what: 'SOL from the pot' })
  })

  it('writes the post for its owner, for anybody else and for the coin', () => {
    const wallet = year({ kind: 'stacker', buys: 12 })
    expect(wrappedPost({ coin, wallet }, null)).toBe('My 2026 on Wicked: The Stacker. 12 buys, 0 sells.')
    expect(wrappedPost({ coin, wallet: year({ kind: 'regular', paid: paid(3) }) }, 'BAvU…Frnv')).toBe('BAvU…Frnv’s 2026 on Wicked: The Regular. 2 buys, 0 sells, 0.212 SOL from the pot.')
    expect(wrappedPost({ coin, wallet: null }, null)).toBe('$WICK’s 2026, wrapped: 5.44 SOL paid to 55 wallets that were down. 43 holders never sold. What’s yours?')
  })
})

describe('its pictures', () => {
  it('has one figure for each holder, and as many standing as never sold', () => {
    const { size, standing } = crowd(124, 43, 200)
    expect(size).toBe(1)
    expect(standing).toHaveLength(124)
    expect(standing.filter(Boolean)).toHaveLength(43)
    expect(crowd(124, 43, 200)).toEqual({ size, standing })
    // Mixed, not in two blocks.
    expect(standing.slice(0, 43).filter(Boolean).length).toBeLessThan(30)
  })

  it('lets a figure stand for more once they don’t fit', () => {
    const { size, standing } = crowd(5_000, 1, 200)
    expect(size).toBe(25)
    expect(standing).toHaveLength(200)
    expect(standing.filter(Boolean)).toHaveLength(1)
    expect(crowd(0, 0, 200).standing).toEqual([])
  })

  it('winds the rope one turn a day, and thinner rather than off the picture', () => {
    const [short, long] = [coil(12 * HOUR), coil(400 * 24 * HOUR)]
    // Half a day is half a turn: from the top to the bottom.
    expect(short.end[1]).toBeGreaterThan(50)
    expect(short.width).toBeGreaterThan(long.width)
    for (const [, x, y] of long.d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)) expect(Math.hypot(Number(x) - 50, Number(y) - 50)).toBeLessThan(45)
  })
})
