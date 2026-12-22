import { describe, expect, it } from 'vitest'
import { potStep } from './pot-step'

describe('what came into the pot', () => {
  const mark = { round: 7, sol: 1, at: 0 }
  it('shows a rise once, and adds up what came too soon', () => {
    expect(potStep(mark, { round: 7, sol: 1.01, at: 3_000 })).toEqual({ came: null, mark })
    const later = { round: 7, sol: 1.02, at: 5_000 }
    const step = potStep(mark, later)
    expect(step.came).toBeCloseTo(0.02)
    expect(step.mark).toEqual(later)
  })
  it('waits for a crumb to grow', () => {
    expect(potStep(mark, { round: 7, sol: 1.00005, at: 9_000 })).toEqual({ came: null, mark })
  })
  it('says nothing on the first look, after a payout or in a new round', () => {
    for (const [before, sol, round] of [[null, 1, 7], [mark, 0.9, 7], [mark, 1.5, 8]] as const) {
      const now = { round, sol, at: 9_000 }
      expect(potStep(before, now)).toEqual({ came: null, mark: now })
    }
  })
})
