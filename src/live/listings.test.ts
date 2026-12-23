import { afterAll, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@/engine/listing'
import type { NewListing } from './listings'
import { burnOf, configWith, listingsWorld } from './listings-testing'
import { newSig, newWallet, testStores } from './testing'

const stores = await testStores()
afterAll(async () => {
  for (const s of stores) await s.close()
})

const terms = (over: Partial<NewListing> = {}): NewListing => ({
  mint: newWallet(), wallet: newWallet(), seedId: 'seed', name: 'Sunk Cost', ticker: 'SUNK', settings: DEFAULT_SETTINGS, team: [], owner: newWallet(), signedAt: 1_000, signature: 'sig', ...over,
})

describe.each(stores)('the listings, in $name', ({ openListings }) => {
  it('takes newer terms while a listing waits, never an older signature, and never another wallet', async () => {
    const { book } = await openListings()
    const first = terms()
    expect(await book.save(first, 5)).toBe('created')
    expect(await book.save({ ...first, signature: 'again' }, 6)).toBe('stale')
    expect(await book.save({ ...first, signedAt: 900 }, 6)).toBe('stale')
    expect(await book.save({ ...first, signedAt: 2_000, settings: { ...DEFAULT_SETTINGS, winners: 5 }, wallet: 'ANOTHER', seedId: 'other' }, 7)).toBe('changed')
    expect(await book.get(first.mint)).toMatchObject({ settings: { winners: 5 }, wallet: first.wallet, seedId: 'seed', createdAt: 5, status: 'waiting' })
    expect(await book.get(newWallet())).toBeNull()
  })

  it('fixes the terms for good the moment it starts, and starts once', async () => {
    const { book } = await openListings()
    const first = terms()
    await book.save(first, 5)
    expect(await Promise.all(Array.from({ length: 5 }, () => book.activate(first.mint, 9)))).toEqual(expect.arrayContaining([true, false]))
    expect(await book.activate(first.mint, 10)).toBe(false)
    expect(await book.save({ ...first, signedAt: 9_999, settings: { ...DEFAULT_SETTINGS, winners: 1 } }, 11)).toBe('locked')
    expect(await book.get(first.mint)).toMatchObject({ status: 'active', activatedAt: 9, settings: DEFAULT_SETTINGS })
  })

  it('creates one listing when two people send the same coin at once', async () => {
    const { book } = await openListings()
    const first = terms()
    const saved = await Promise.all([book.save(first, 5), book.save({ ...first, wallet: 'ANOTHER' }, 5), book.save(first, 5)])
    expect(saved.filter(s => s === 'created')).toHaveLength(1)
    expect(await book.all()).toHaveLength(1)
  })

  it('gives each turn and each look at the chain to one caller', async () => {
    const { book } = await openListings()
    const { mint, ...rest } = terms()
    await book.save({ mint, ...rest }, 5)
    const turns = await Promise.all(Array.from({ length: 6 }, () => book.takeTurn(mint, 100, 100)))
    expect(turns.filter(Boolean)).toHaveLength(1)
    const checks = await Promise.all(Array.from({ length: 6 }, () => book.takeCheck(mint, 100, 100)))
    expect(checks.filter(Boolean)).toHaveLength(1)
    expect(await book.takeTurn(mint, 101, 160)).toBe(true)
    await book.noteSeen(mint, { shareBps: 5_000, walletSol: 0.05 })
    await book.noteSlow(mint, 170)
    expect(await book.get(mint)).toMatchObject({ checkedAt: 100, turnAt: 160, slowAt: 170, shareBps: 5_000, walletSol: 0.05, locked: false })
  })

  it('counts each burn once, for one coin, however many requests bring it at the same time', async () => {
    const { book } = await openListings()
    const [mine, other] = [terms(), terms()]
    const burn = burnOf(mine.mint, 50)
    const theirs = { ...burn, mint: other.mint }
    const answers = await Promise.all([book.addBurn(burn), book.addBurn(theirs), book.addBurn(burn), book.addBurn(theirs)])
    // Whoever is first has it. The other coin gets nothing, now or later.
    expect(answers.filter(a => a === 'counted')).toHaveLength(2)
    const winner = answers[0] === 'counted' ? mine.mint : other.mint
    const loser = winner === mine.mint ? other.mint : mine.mint
    expect([(await book.burnFor(winner))?.signature, await book.burnFor(loser)]).toEqual([burn.signature, null])
  })

  it('keeps a burn for a coin that isn’t listed yet, and puts the first one on its listing', async () => {
    const { book } = await openListings()
    const first = terms()
    const [early, late] = [burnOf(first.mint, 50), burnOf(first.mint, 60)]
    await book.addBurn(late)
    await book.addBurn(early)
    await book.noteBurn(first.mint, early, 99)
    expect(await book.get(first.mint)).toBeNull()
    await book.save(first, 5)
    expect(await book.get(first.mint)).toMatchObject({ burn: null, heldUntil: 0, ownerNow: first.owner })
    expect(await book.burnFor(first.mint)).toEqual(early)
    await book.noteBurn(first.mint, early, 99)
    await book.noteBurn(first.mint, late, 200)
    expect(await book.get(first.mint)).toMatchObject({ burn: early, heldUntil: 99 })
    // New terms never cost the project its burn.
    await book.save({ ...first, signedAt: 2_000 }, 7)
    expect((await book.get(first.mint))!.burn).toEqual(early)
  })

  it('counts within a window, and starts over in the next', async () => {
    const { book } = await openListings()
    const now = 1_800_000_000_000
    const counts = await Promise.all(Array.from({ length: 8 }, () => book.hit('look:me', 60_000, now)))
    expect([...counts].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect([await book.hit('look:you', 60_000, now), await book.hit('look:me', 60_000, now + 60_000)]).toEqual([1, 1])
  })

  it('lists the oldest first, and only the active ones when asked', async () => {
    const { book } = await openListings()
    const [a, b, c] = [terms(), terms(), terms()]
    for (const [i, t] of [b, c, a].entries()) await book.save(t, i + 1)
    await book.activate(c.mint, 10)
    expect((await book.all()).map(l => l.mint)).toEqual([b.mint, c.mint, a.mint])
    expect((await book.all('active')).map(l => l.mint)).toEqual([c.mint])
  })

  it('remembers what the last tick did', async () => {
    const { book } = await openListings()
    expect(await book.lastTick()).toBeNull()
    await book.noteTick(5, ['a'])
    await book.noteTick(6, ['b', 'c'])
    expect(await book.lastTick()).toEqual({ at: 6, notes: ['b', 'c'] })
  })
})

const uri = process.env.TEST_MONGODB_URI
describe.skipIf(!uri)('coins sharing one database', () => {
  it('gets nothing new in it from being asked about listings: the site’s own rounds do that while there are none', async () => {
    const { MongoListings } = await import('./listings-mongo')
    const { MongoClient } = await import('mongodb')
    const name = `wicked_test_${Date.now()}_none`
    const c = await new MongoClient(uri!).connect()
    const there = async () => (await c.db(name).listCollections().toArray()).map(x => x.name)
    const book = await MongoListings.open(uri!, name)
    const { listings } = listingsWorld({ book, config: configWith(null, { open: 'closed' }) })
    expect([await book.all('active'), await listings.tick(), await listings.catalog(), await listings.problems(), await listings.status(newWallet())]).toEqual([[], [], [], [], null])
    await listings.overview()
    for (const ask of [listings.look(newWallet(), 'x'), listings.burnTx(newWallet(), newWallet(), 'x'), listings.credit(newWallet(), newSig(), 'x')]) await expect(ask).rejects.toThrow(/aren’t open/)
    expect(await there()).toEqual([])
    // The first thing written brings the indexes with it.
    await book.hit('look:me', 60_000, Date.now())
    expect(await there()).toContain('v2_listing_hits')
    expect((await c.db(name).collection('v2_listing_hits').indexes()).map(i => i.expireAfterSeconds)).toContain(0)
    await c.db(name).dropDatabase()
    await c.close()
  })

  it('never mark each other’s transactions as seen, even with addresses that start alike', async () => {
    const { MongoStore } = await import('./mongo')
    const { MongoClient } = await import('mongodb')
    const name = `wicked_test_${Date.now()}_marks`
    const [own, twin, other] = ['SameStart1111', 'SameStart2222', 'Different3333']
    const site = await MongoStore.open(uri!, name, own)
    const listed = await Promise.all([twin, other].map(m => MongoStore.open(uri!, name, `listing:${m}`, { listing: true })))
    await listed[0].markSeen(['a-signature'])
    expect([...(await listed[0].knownSignatures(['a-signature']))]).toEqual(['a-signature'])
    for (const s of [site, listed[1]]) expect((await s.knownSignatures(['a-signature'])).size).toBe(0)
    // A listing's trades never use up another coin's limit.
    const trade = (id: string) => ({ id, sig: id, slot: 1, ix: 0, at: 1, wallet: 'W', kind: 'buy' as const, tokens: 1, sol: 1, venue: 'curve' as const, pre: null, post: null })
    await listed[0].insertEvents(['1', '2', '3', '4'].map(trade))
    await site.insertEvents([trade('5')])
    expect([await site.eventCount(), await site.eventCount(3), await listed[0].eventCount(3), await listed[0].eventCount(2)]).toEqual([5, 1, 4, 3])
    const c = await new MongoClient(uri!).connect()
    await c.db(name).dropDatabase()
    await c.close()
  })
})
