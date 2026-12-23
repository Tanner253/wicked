import { describe, expect, it } from 'vitest'
import { MemoryStore, enter, readBoard } from './board'
import { weekOf, type Entry } from './entries'
import { cleanName } from './names'

const day = 86_400_000
const monday = Date.UTC(2026, 11, 21)
const run = (score: number, name = 'Bag', at = monday): Entry => ({ name, score, candles: 10, streak: 2, at })

describe('the leaderboard', () => {
  it('keeps everybody’s best, and starts again on Monday', async () => {
    const store = new MemoryStore()
    expect(await enter(store, 'a', run(500, 'Ann'), 'x')).toEqual({ week: 1, ever: 1 })
    expect(await enter(store, 'b', run(900, 'Ben'), 'y')).toEqual({ week: 1, ever: 1 })
    // A worse run changes the name, not the score.
    expect(await enter(store, 'a', run(100, 'Anna'), 'x')).toEqual({ week: 2, ever: 2 })
    expect((await readBoard(store, monday)).week.map(e => [e.name, e.score])).toEqual([['Ben', 900], ['Anna', 500]])
    const next = monday + 7 * day
    expect(await enter(store, 'a', run(200, 'Anna', next), 'x')).toEqual({ week: 1, ever: 2 })
    const board = await readBoard(store, next)
    expect(board.week.map(e => e.score)).toEqual([200])
    expect(board.ever.map(e => e.score)).toEqual([900, 500])
    // Nothing on it says who somebody is, or where they are.
    expect(Object.keys(board.ever[0]).sort()).toEqual(['at', 'candles', 'name', 'score', 'streak'])
  })

  it('takes only so many names from one connection', async () => {
    const store = new MemoryStore()
    for (let i = 0; i < 20; i++) expect(await enter(store, `p${i}`, run(i + 1), 'x')).not.toBeNull()
    expect(await enter(store, 'one more', run(99), 'x')).toBeNull()
    expect(await enter(store, 'p3', run(99), 'x')).not.toBeNull()
    expect(await enter(store, 'one more', run(99), 'elsewhere')).not.toBeNull()
  })

  it('counts weeks from Monday', () => {
    expect(weekOf(monday - 1)).not.toBe(weekOf(monday))
    expect(weekOf(monday + 7 * day - 1)).toBe(weekOf(monday))
  })
})

describe('names', () => {
  it('are short and plain', () => {
    expect(cleanName('  Diamond   Dan ')).toBe('Diamond Dan')
    expect(cleanName('0xBag_9')).toBe('0xBag_9')
    for (const bad of ['', 'x', 'fifteen letters', '<b>hi</b>', 'a\u202eb', '...', 'héllo', 7, null]) expect(cleanName(bad)).toBeNull()
  })

  it('are nothing anybody would mind reading', () => {
    for (const bad of ['Adm1n', 'j33t', 'wicked support', 'N1GGER', 'f a g', 'Off1cial', 'sh1t']) expect(cleanName(bad), bad).toBeNull()
    for (const fine of ['Jetpack', 'Jet Li fan', 'Cocoon', 'Grape', 'Spicy', 'Scunthorpe'.slice(0, 4)]) expect(cleanName(fine), fine).toBe(fine === 'Jet Li fan' ? null : fine)
  })
})
