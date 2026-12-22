import { describe, expect, it } from 'vitest'
import { splitPot } from '@/engine/payout'
import { DEFAULT_RULES } from '@/engine/rules'
import { capOf } from './cap'

describe('capOf', () => {
  const pot = 10
  const paidAt = (losses: number[], places: number[]) => {
    const { winners } = splitPot(pot, losses.length, DEFAULT_RULES, losses)
    return places.map(place => ({ place, sol: winners[place - 1] }))
  }

  it('says who the loss cap cut, and how much of the pot that left', () => {
    const losses = [100, 0.5, 100]
    const cap = capOf(pot, paidAt(losses, [1, 2, 3]))
    expect(cap.capped).toEqual([false, true, false])
    expect(cap.heldBack).toBeCloseTo(splitPot(pot, 3, DEFAULT_RULES).payout - splitPot(pot, 3, DEFAULT_RULES, losses).payout, 9)
  })

  it('goes by place when one was left unpaid', () => {
    // First place couldn't be checked in time: second and third are paid their own shares in full.
    expect(capOf(pot, paidAt([100, 100, 100], [2, 3]))).toMatchObject({ capped: [false, false], heldBack: 0 })
    expect(capOf(pot, paidAt([100, 0.5, 100], [2, 3])).capped).toEqual([true, false])
  })
})
