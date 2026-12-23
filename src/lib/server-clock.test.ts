import { describe, expect, it } from 'vitest'
import { ServerClock } from './server-clock'

/** How far off the real answers were, measured on 23 Dec 2026. */
const ERRORS = [-1900, -1200, -300, 400, -1300, -1300, 700, 400, -300, 700, -300, -400, 600, -300]

describe('the server clock', () => {
  it('believes the first answer', () => {
    expect(new ServerClock().hear(-980)).toBe(-980)
  })

  it('settles near the truth and never skips', () => {
    const clock = new ServerClock()
    let last = clock.hear(ERRORS[0])
    for (let i = 1; i < 100; i++) {
      const next = clock.hear(ERRORS[i % ERRORS.length])
      expect(Math.abs(next - last)).toBeLessThanOrEqual(150)
      if (i > 20) expect(Math.abs(next)).toBeLessThan(700)
      last = next
    }
  })

  it('is not thrown by one answer that is far off', () => {
    const clock = new ServerClock()
    for (let i = 0; i < 9; i++) clock.hear(0)
    expect(clock.hear(-11_000)).toBe(0)
    expect(clock.hear(0)).toBe(0)
  })

  it('jumps once the computer’s own clock was set', () => {
    const clock = new ServerClock()
    for (let i = 0; i < 9; i++) clock.hear(0)
    const after = Array.from({ length: 6 }, () => clock.hear(3_600_000))
    expect(after[0]).toBe(0)
    expect(after.at(-1)).toBe(3_600_000)
  })
})
