import { describe, expect, it } from 'vitest'
import { tabTitle } from './tab-title'

describe('a hidden tab’s title', () => {
  it('says how long the round still runs, in minutes, and then that it is over', () => {
    expect([14 * 60_000 + 59_000, 61_000, 60_000, 1, 0].map(ms => tabTitle(ms, 9, 'WICK'))).toEqual([
      '15 min left · round 9 · $WICK',
      '2 min left · round 9 · $WICK',
      'Under a minute · round 9 · $WICK',
      'Under a minute · round 9 · $WICK',
      'Round 9 is over · $WICK',
    ])
  })
})
