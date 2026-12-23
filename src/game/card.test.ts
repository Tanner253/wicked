import { describe, expect, it } from 'vitest'
import { cardArt, cardId, readCard, scoreSize } from './card'

const run = { score: 12_340, candles: 214, streak: 9, fuse: [1, 0.8, 0.4, 0] }

describe('the picture of a run', () => {
  it('fits in its own address, and comes back out of it', () => {
    const back = readCard(cardId(run))!
    expect(back).toMatchObject({ score: 12_340, candles: 214, streak: 9 })
    expect(back.fuse).toHaveLength(4)
    back.fuse.forEach((f, i) => expect(f).toBeCloseTo(run.fuse[i], 1))
  })

  it('is refused when the address is anything else', () => {
    for (const id of ['', '1', '1-2-3', '1-2-3-<svg>', '1-2-3-aa/..', '999999999-1-1-aa', '1-2-3-AA']) expect(readCard(id)).toBeNull()
  })

  it('can be drawn for the shortest run and for a very long one', () => {
    for (const fuse of [[1, 0], Array.from({ length: 26 }, (_, i) => 1 - i / 25)]) expect(cardArt({ ...run, fuse })).not.toMatch(/NaN|Infinity|undefined/)
    expect(scoreSize(99_999_999)).toBeLessThan(scoreSize(9))
  })
})
