import { describe, expect, it } from 'vitest'
import { burnedBy, graduationOf } from './graduation'

const wick = graduationOf('7n6ZLMw5reZoFkhsjxVd5pjEw3d23EYpsZ7DTxCApump')!

describe('graduation', () => {
  it('knows only coins that graduated', () => {
    expect(graduationOf('81LiD2GCMd8EeBP4EpYhqfmTaMrBqBakhoA3vzffpump')).toBeNull()
    expect(graduationOf(null)).toBeNull()
  })

  it('adds up: the burns make the total, and the curve paid for the pool and the boost', () => {
    const { boost, curveSol, poolSol } = wick
    expect(boost.burns).toHaveLength(30)
    // Each was rounded to a whole token.
    expect(Math.abs(boost.burns.reduce((s, [, n]) => s + n, 0) - boost.tokens)).toBeLessThan(15)
    expect(boost.burns.every(([at], i) => i === 0 || at > boost.burns[i - 1][0])).toBe(true)
    // What is missing paid for the new accounts and the network.
    expect(curveSol - poolSol - boost.sol).toBeGreaterThan(0)
    expect(curveSol - poolSol - boost.sol).toBeLessThan(0.02)
  })

  it('counts up from nothing to all of it', () => {
    expect(burnedBy(wick, 0)).toBe(0)
    expect(burnedBy(wick, 0.5 / 30)).toBeCloseTo(1218736 / 2, 0)
    expect(burnedBy(wick, 2 / 30)).toBeCloseTo(1218736 + 1986974, 0)
    expect(burnedBy(wick, 1)).toBe(wick.boost.tokens)
    expect(burnedBy(wick, 2)).toBe(wick.boost.tokens)
    let last = -1
    for (let s = 0; s <= 1; s += 0.01) {
      expect(burnedBy(wick, s)).toBeGreaterThan(last)
      last = burnedBy(wick, s)
    }
  })
})
