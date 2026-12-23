import { describe, expect, it } from 'vitest'
import { ago } from './format'

const MIN = 60_000
const H = 60 * MIN

describe('how long ago', () => {
  it('goes from minutes to hours to days', () => {
    expect([20_000, MIN, 59 * MIN, H, 25 * H + 5 * MIN, 48 * H, 74 * H + 5 * MIN].map(ago)).toEqual(['just now', '1 min ago', '59 min ago', '1 h 0 min ago', '25 h 5 min ago', '2 d 0 h ago', '3 d 2 h ago'])
  })

  it('stays right where a page cuts the minutes off', () => {
    const short = (ms: number) => ago(ms).replace(/ h .*min/, ' h')
    expect([5 * MIN, 5 * H + 9 * MIN, 74 * H].map(short)).toEqual(['5 min ago', '5 h ago', '3 d 2 h ago'])
  })
})
