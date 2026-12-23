import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { MongoClient } from 'mongodb'
import { MemoryStore, MongoStore, claim, enter, prizeBoard, readBoard, type Store } from './board'
import { WEEK_MS, weekOf, type Entry } from './entries'

/**
 * What the leaderboard relies on from a store, checked against the in-memory
 * one always and against MongoDB when TEST_MONGODB_URI is set. The database
 * has a random name, and only that one is dropped afterwards.
 */

const monday = Date.UTC(2026, 11, 21)
const run = (score: number, name = 'Bag', at = monday): Entry => ({ name, score, candles: 10, streak: 2, at })
const proof = { rules: 3, seed: 1, lesson: false, keys: 'abc', waited: 2 }

const uri = process.env.TEST_MONGODB_URI
const client = uri ? new MongoClient(uri) : null
const db = client?.db(`tb_v2_run_test_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`)
let n = 0
const stores: [string, () => Store][] = [['memory', () => new MemoryStore()]]
if (db) stores.push(['mongo', () => new MongoStore(db.collection(`scores${++n}`), db.collection(`tickets${n}`))])

beforeAll(async () => void (await client?.connect()))
afterAll(async () => {
  await db?.dropDatabase()
  await client?.close()
})

describe.each(stores)('the leaderboard in %s', (_, open) => {
  it('keeps the best run, takes the new name, and starts again on Monday', async () => {
    const store = open()
    expect(await enter(store, 'a', run(500, 'Ann'), 'x')).toEqual({ week: 1, ever: 1 })
    expect(await enter(store, 'b', run(900, 'Ben', monday + 1), 'y')).toEqual({ week: 1, ever: 1 })
    expect(await enter(store, 'a', run(100, 'Anna', monday + 2), 'x')).toEqual({ week: 2, ever: 2 })
    expect(await enter(store, 'a', run(950, 'Anna', monday + 3), 'x')).toEqual({ week: 1, ever: 1 })
    expect(await enter(store, 'a', run(200, 'Anna', monday + WEEK_MS), 'x')).toEqual({ week: 1, ever: 1 })
    const board = await readBoard(store, monday + WEEK_MS)
    expect(board.week).toEqual([run(200, 'Anna', monday + WEEK_MS)])
    expect(board.ever).toEqual([run(950, 'Anna', monday + 3), run(900, 'Ben', monday + 1)])
  })

  it('puts whoever was first ahead among equals', async () => {
    const store = open()
    await enter(store, 'a', run(500, 'Ann'), 'x')
    expect(await enter(store, 'b', run(500, 'Ben', monday + 1), 'y')).toEqual({ week: 2, ever: 2 })
    expect((await readBoard(store, monday)).week.map(e => e.name)).toEqual(['Ann', 'Ben'])
  })

  it('takes twenty new names a week from one connection, and never shuts out one it has', async () => {
    const store = open()
    for (let i = 0; i < 20; i++) expect(await enter(store, `p${i}`, run(i + 1), 'x')).not.toBeNull()
    expect(await enter(store, 'more', run(99), 'x')).toBeNull()
    expect(await store.find('ever', 'more')).toBeNull()
    expect(await enter(store, 'p3', run(99), 'x')).toEqual({ week: 1, ever: 1 })
    expect(await enter(store, 'more', run(98), 'y')).not.toBeNull()
    expect(await enter(store, 'again', run(98, 'Bag', monday + WEEK_MS), 'x')).not.toBeNull()
  })

  it('keeps what a prize needs to itself, through a new name and a better run', async () => {
    const store = open()
    await enter(store, 'a', run(500, 'Ann'), 'x', proof)
    expect(await claim(store, 'a', null, monday)).toEqual({ place: 1, can: true, left: false })
    expect(await claim(store, 'a', 'Wallet1', monday)).toEqual({ place: 1, can: true, left: true })
    await enter(store, 'a', run(10, 'Anna', monday + 1), 'x')
    await enter(store, 'a', run(700, 'Anna', monday + 2), 'x', { ...proof, keys: 'def' })
    expect(await store.best(prizeBoard(monday), 3)).toEqual([{ ...run(700, 'Anna', monday + 2), from: 'x', proof: { ...proof, keys: 'def' }, address: 'Wallet1' }])
    expect(Object.keys((await store.top(weekOf(monday)))[0]).sort()).toEqual(['at', 'candles', 'name', 'score', 'streak'])
  })

  it('lets a name be changed only where there is a run', async () => {
    const store = open()
    await store.rename('ever', 'nobody', 'Ghost')
    expect(await store.top('ever')).toEqual([])
  })

  it('takes the same run sent twice at once as one', async () => {
    const store = open()
    const both = await Promise.all([enter(store, 'a', run(500, 'Ann'), 'x', proof), enter(store, 'a', run(500, 'Ann'), 'x', proof)])
    expect(both).toEqual([{ week: 1, ever: 1 }, { week: 1, ever: 1 }])
    expect((await readBoard(store, monday)).week).toHaveLength(1)
  })

  it('takes a ticket once, or again for the same run, and signs with one secret', async () => {
    const store = open()
    const until = new Date(Date.now() + 60_000)
    expect(await store.use('t', 'run1', until)).toBe(true)
    expect(await store.use('t', 'run1', until)).toBe(true)
    expect(await store.use('t', 'run2', until)).toBe(false)
    const secrets = await Promise.all([store.secret(), store.secret(), store.secret()])
    expect(new Set(secrets).size).toBe(1)
    expect(secrets[0]).toMatch(/^[0-9a-f]{64}$/)
  })
})
