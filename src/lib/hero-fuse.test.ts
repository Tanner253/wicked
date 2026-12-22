import { describe, expect, it } from 'vitest'
import { ropeAt } from './hero-fuse'

describe('the poster’s fuse', () => {
  it('is whole when the round starts and burned down to the stick at 0:00', () => {
    expect(ropeAt(1).tip).toEqual([560, -190])
    expect(ropeAt(0)).toEqual({ path: 'M504 466C504 466 504 466 504 466', tip: [504, 466] })
  })
  it('gets shorter all the way, and never leaves its ends', () => {
    const heights = Array.from({ length: 21 }, (_, i) => ropeAt(1 - i / 20).tip[1])
    expect(heights).toEqual([...heights].sort((a, b) => a - b))
    expect(ropeAt(2)).toEqual(ropeAt(1))
    expect(ropeAt(-1)).toEqual(ropeAt(0))
  })
})
