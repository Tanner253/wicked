import { afterEach, describe, expect, it, vi } from 'vitest'
import { CLOCK_AHEAD_MS, SIGNATURE_GOOD_MS } from '@/live/listing-message'
import { hearClock, siteNow } from './bits'

const answer = (at: number) => new Response(null, { headers: { date: new Date(at).toUTCString() } })
const REAL = 1_800_000_000_000

afterEach(() => void vi.useRealTimers())

describe('the time a listing is signed with', () => {
  it('is the server’s, on a computer whose clock is wrong either way', () => {
    vi.useFakeTimers()
    for (const off of [0, 45 * 60_000, -3 * 3_600_000]) {
      vi.setSystemTime(REAL + off)
      hearClock(answer(REAL))
      expect(siteNow()).toBeGreaterThan(REAL - SIGNATURE_GOOD_MS)
      expect(siteNow()).toBeLessThan(REAL + CLOCK_AHEAD_MS)
      expect(Math.abs(siteNow() - REAL)).toBeLessThan(4_000)
    }
  })

  it('doesn’t jump with every answer, and does without one that has no time', () => {
    vi.useFakeTimers()
    vi.setSystemTime(REAL)
    hearClock(answer(REAL))
    const before = siteNow()
    hearClock(answer(REAL - 2_000))
    hearClock(new Response(null))
    expect(siteNow()).toBe(before)
  })
})
