import { describe, expect, it } from 'vitest'
import { behind } from '@/data/burns'
import { everyBurn } from './early-burns'

const WICK = '7n6ZLMw5reZoFkhsjxVd5pjEw3d23EYpsZ7DTxCApump'

describe('the burns from before there was a record', () => {
  const early = everyBurn(WICK, [])

  it('add up to what the site had counted', () => {
    expect(early.reduce((s, b) => s + b.tokens, 0)).toBeCloseTo(4_927_628.742264, 5)
    expect(early.reduce((s, b) => s + b.buy!.sol, 0)).toBeCloseTo(0.826191, 6)
    expect(new Set(early.flatMap(b => [b.sig, b.buy!.sig])).size).toBe(2 * early.length)
  })

  it('come after the recorded ones, and never twice', () => {
    const later = { sig: 'later', buy: null, tokens: 5, at: Date.UTC(2027, 0, 1) }
    expect(everyBurn(WICK, [later, early[0]]).map(b => b.sig)).toEqual(['later', ...early.map(b => b.sig)])
    expect(everyBurn('another coin', [later])).toEqual([later])
  })
})

describe('a list of burns', () => {
  it('is asked for again only when the feed has counted one it lacks', () => {
    const burns = everyBurn(WICK, [])
    expect(behind({ burns, all: true }, 4_927_628.7)).toBe(false)
    expect(behind({ burns, all: true }, 5_500_000)).toBe(true)
    expect(behind({ burns, all: false }, 5_500_000)).toBe(false)
  })
})
