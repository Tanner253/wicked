import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import bs58 from 'bs58'
import { rulesFor } from '@/engine/listing'
import { burnTally } from '@/lib/burn'
import { bookName } from './listings-server'
import { END, MIN, START, configWith, holder, listingsWorld, newCreator, newSecret, ready, timed, type Books } from './listings-testing'
import type { RawTransaction } from './parse'
import { newSig, newWallet, testStores } from './testing'

/** A plain transfer of SOL to a wallet, minutes ago. */
const sent = (to: string, lamports: number): RawTransaction => {
  const data = new Uint8Array(12)
  const view = new DataView(data.buffer)
  view.setUint32(0, 2, true)
  view.setBigUint64(4, BigInt(lamports), true)
  return {
    slot: 5, blockTime: Math.floor((END - 5 * MIN) / 1000),
    meta: { err: null, fee: 5_000, preBalances: [9e9, 0, 1], postBalances: [9e9 - lamports, lamports, 1], innerInstructions: [] },
    transaction: { signatures: [newSig()], message: { header: { numRequiredSignatures: 1 }, accountKeys: [newWallet(), to, '11111111111111111111111111111111'], instructions: [{ programIdIndex: 2, accounts: [0, 1], data: bs58.encode(data) }] } },
  }
}

/** Many coins in one minute tick: each gets its turn, and none can take another's. */

// With a database the faked clock is slowed down to its pace (listings-testing.ts), so two minutes here take twenty real seconds.
vi.setConfig({ testTimeout: 60_000 })

const stores = await testStores()
afterAll(async () => {
  for (const s of stores) await s.close()
})
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  vi.setSystemTime(START + MIN)
})
afterEach(() => void vi.useRealTimers())

describe.each(stores)('a minute with many coins, on $name', ({ openListings }) => {
  const many = async (n: number, prepare: (mint: string, b: Books, nth: number) => Promise<void> = async () => undefined, over = {}) => {
    let nth = 0
    const w = listingsWorld({
      ...(await openListings()),
      ...over,
      prepare: async (mint, b) => {
        await ready(b, [holder(newWallet(), 9)])
        await prepare(mint, b, nth++)
      },
    })
    const mints: string[] = []
    for (let i = 0; i < n; i++) mints.push((await w.start({}, { ticker: `C${i}` })).mint)
    vi.advanceTimersByTime(9_000)
    for (const m of mints) await w.listings.status(m)
    vi.setSystemTime(END + 300)
    return { ...w, mints, paid: () => mints.filter(m => w.books.get(m)?.chain.sends.some(s => s.startsWith('pay'))) }
  }

  it('pays every coin from its own books, once, soon after 0:00', async () => {
    const w = await many(9)
    const { ms } = await timed(Promise.all([w.listings.tick(), w.listings.tick()]))
    expect(w.paid()).toEqual(w.mints)
    for (const m of w.mints) expect(w.books.get(m)!.chain.sends.filter(s => s.startsWith('pay'))).toHaveLength(1)
    expect(ms).toBeLessThan(30_000)
  })

  it('leaves its mark before there is anything to do, so the status page can tell that it runs', async () => {
    const w = await many(0)
    expect(await w.book.lastTick()).toBeNull()
    await timed(w.listings.tick())
    expect(await w.book.lastTick()).toMatchObject({ at: expect.any(Number), notes: [] })
  })

  it('goes on when one coin’s RPC, books or payout fail', async () => {
    const w = await many(6, async (_m, b, i) => {
      if (i === 0) b.rpc.failing = Number.POSITIVE_INFINITY
      if (i === 1) vi.spyOn(b.store, 'meta').mockRejectedValue(new Error('no database'))
      if (i === 2) vi.spyOn(b.chain, 'buildPayout').mockRejectedValue(new Error('no blockhash'))
    })
    await timed(w.listings.tick())
    expect(w.paid()).toEqual(w.mints.slice(3))
    expect((await w.book.lastTick())!.notes.join()).toMatch(/C1: no database/)
  })

  it('never lets coins that hang hold up the others, or the end of the minute', async () => {
    const hang = () => new Promise<never>(() => undefined)
    // Eight that never answer, more than there are lanes, and first in the queue.
    const w = await many(14, async (_m, b, i) => {
      if (i < 8) vi.spyOn(b.rpc, 'tip').mockImplementation(hang)
    })
    const first = await timed(w.listings.tick())
    expect(first.ms).toBeLessThan(56_000)
    // From the next minute on they share two lanes, and everybody else is served.
    vi.setSystemTime(END + MIN + 300)
    const second = await timed(w.listings.tick())
    expect(second.ms).toBeLessThan(56_000)
    expect(w.paid()).toEqual(w.mints.slice(8))
  })

  it('tries again in the very next minute what went wrong right after 0:00', async () => {
    const w = await many(2, async (_m, b, i) => void (i === 0 && vi.spyOn(b.chain, 'buildPayout').mockRejectedValue(new Error('no blockhash'))))
    await timed(w.listings.tick())
    expect(w.paid()).toEqual([w.mints[1]])
    vi.spyOn(w.books.get(w.mints[0])!.chain, 'buildPayout').mockRestore()
    vi.setSystemTime(END + MIN + 300)
    await timed(w.listings.tick())
    expect(w.paid()).toEqual(w.mints)
  })

  it('stays up for a coin that needs longer than its turn, as long as the minute lasts', async () => {
    const w = await many(1, async (_m, b) => {
      const build = b.chain.buildPayout.bind(b.chain)
      vi.spyOn(b.chain, 'buildPayout').mockImplementation(async (...args) => {
        await new Promise(r => setTimeout(r, 24_000))
        return build(...args)
      })
    })
    const { ms } = await timed(w.listings.tick())
    expect([ms > 40_000, ms < 56_000]).toEqual([true, true])
    // Paid by the time the tick is over: after that the server may stand still.
    expect(w.paid()).toEqual(w.mints)
  })

  it('stops following a coin that somebody floods, and says so on its page', async () => {
    const config = configWith(newSecret(), { maxEvents: 2 })
    const w = await many(2, async (_m, b, i) => {
      const event = (n: number) => ({ id: `f:${n}`, sig: `f${n}`, slot: 1, ix: n, at: START, wallet: 'X', kind: 'in' as const, tokens: 1, sol: 0, venue: null, pre: null, post: null })
      if (i === 0) await b.store.insertEvents([1, 2, 3].map(event) as never)
    }, { config })
    await timed(w.listings.tick())
    expect(w.paid()).toEqual([w.mints[1]])
    expect((await w.listings.status(w.mints[0]))!.progress!.problems.join()).toMatch(/more trades and transfers than we can follow/)
    expect((await w.books.get(w.mints[0])!.store.meta(START)).potSol).toBe(1)
  })

  it('tells the operator once about a coin that has stopped, not again every round', async () => {
    const config = configWith(newSecret(), { maxEvents: 2 })
    const w = await many(1, async (_m, b) => {
      await b.store.insertEvents([1, 2, 3].map(n => ({ id: `f:${n}`, sig: `f${n}`, slot: 1, ix: n, at: START, wallet: 'X', kind: 'in' as const, tokens: 1, sol: 0, venue: null, pre: null, post: null })) as never)
    }, { config })
    const ids = new Set<string>()
    for (let round = 0; round < 4; round++) {
      vi.setSystemTime(END + round * 15 * MIN + 5 * MIN)
      await timed(w.listings.tick())
      for (const p of await w.listings.problems()) if (/late|stopped|ledger/.test(p.id)) ids.add(p.id)
    }
    expect([...ids]).toEqual([`${w.mints[0]}:stopped`])
  })

  it('stops before listings can fill the database $WICK’s rounds need, says so, and lets nobody else burn for a place', async () => {
    const config = configWith(newSecret(), { maxBytes: 400e6 })
    const w = await many(2, undefined, { config })
    const bytes = vi.spyOn(w.book, 'bytes').mockResolvedValue(401e6)
    vi.setSystemTime(END + 5 * MIN)
    await timed(w.listings.tick())
    expect(w.paid()).toEqual([])
    expect((await w.listings.status(w.mints[0]))!.progress!.problems.join()).toMatch(/paused while we make room/)
    expect((await w.listings.problems()).find(p => p.id === 'listings:room')).toMatchObject({ urgent: true })
    const creator = newCreator()
    await expect(w.listings.create(w.request(w.coins.add(creator.address), creator), 'late')).rejects.toThrow(/Every place is taken/)
    // With room again, the pots pay.
    bytes.mockResolvedValue(100e6)
    vi.setSystemTime(END + 20 * MIN)
    await timed(w.listings.tick())
    expect(w.paid()).toEqual(w.mints)
  })

  it('gives every coin its short turn in the minute before 0:00 too, instead of waiting there for the round to end', async () => {
    const w = await many(12)
    for (const second of [30, 41]) {
      vi.setSystemTime(END + 15 * MIN - (60 - second) * 1000)
      const { ms } = await timed(w.listings.tick())
      // About 5 s with a real database, whose answers cost pretend time. Waiting for 0:00 would make it 50.
      expect(ms).toBeLessThan(15_000)
    }
    for (const m of w.mints) expect((await w.book.get(m))!.slowAt).toBe(0)
  })

  it('learns within the hour who controls a running coin’s fees by now, with nobody on its page', async () => {
    const w = await many(1)
    const heir = newWallet()
    w.coins.coins.get(w.mints[0])!.owner = heir
    vi.setSystemTime(END + 61 * MIN)
    await timed(w.listings.tick())
    expect((await w.book.get(w.mints[0]))!.ownerNow).toBe(heir)
    expect(await w.books.get(w.mints[0])!.live.deps.neverPaid!()).toContain(heir)
  })

  it('leaves a blocked coin alone', async () => {
    const config = configWith(newSecret())
    const w = await many(2, undefined, { config })
    ;(config.blocked as Set<string>).add(w.mints[0])
    await timed(w.listings.tick())
    expect(w.paid()).toEqual([w.mints[1]])
    expect(await w.listings.status(w.mints[0])).toBeNull()
    expect((await w.listings.active()).map(l => l.mint)).not.toContain(w.mints[0])
  })

  it('tells the operator once for all coins', async () => {
    const alert = vi.fn(async () => [])
    const w = await many(3, async (_m, b, i) => void (i === 0 && (await b.store.setMeta({ claimError: 'x', historyDone: true }))), { alert })
    await timed(w.listings.tick())
    expect(alert).toHaveBeenCalledTimes(1)
  })

  it('keeps a place for as long as fees come in, and gives a coin without one fewer turns, which still settle every round', async () => {
    const w = await many(2, async (_m, b, i) => void (i === 0 && (await b.store.setMeta({ feesSol: 1 }))))
    const [busy, dead] = w.mints
    await timed(w.listings.tick())
    for (let day = 1; day <= 8; day++) {
      vi.setSystemTime(END + day * 24 * 60 * MIN + 20 * 1000)
      await w.books.get(busy)!.store.setMeta({ feesSol: 1 + day * 0.02 })
      await w.books.get(dead)!.store.setMeta({ feesSol: 1e-4 })
      await timed(w.listings.tick())
    }
    const now = Date.now()
    expect((await w.book.get(busy))!.heldUntil).toBeGreaterThan(now + 6 * 24 * 60 * MIN)
    expect((await w.book.get(dead))!.heldUntil).toBeLessThan(now)
    expect((await w.listings.status(dead))!.progress!.problems.join()).toMatch(/gave up its place/)
    expect((await w.listings.status(busy))!.progress!.problems.join()).not.toMatch(/gave up its place/)

    const turns = vi.spyOn(w.book, 'takeTurn')
    const of = (mint: string) => turns.mock.calls.filter(([m]) => m === mint).length
    // Two rounds end in these minutes, and the RPC is down for the first turn after the first one.
    let before = 0
    for (let m = 1; m <= 37; m++) {
      vi.setSystemTime(now + m * MIN)
      if (m === 15) before = of(dead)
      w.books.get(dead)!.rpc.failing = m >= 15 && of(dead) === before ? Number.POSITIVE_INFINITY : 0
      await timed(w.listings.tick())
    }
    const since = (await w.books.get(dead)!.store.rounds(10)).filter(r => r.endsAt > now).map(r => r.status)
    expect(since).toHaveLength(2)
    expect(since).not.toContain('missed')
    expect(of(busy)).toBeGreaterThanOrEqual(36)
    expect(of(dead)).toBeGreaterThanOrEqual(6)
    expect(of(dead)).toBeLessThanOrEqual(7)
    expect((await w.listings.problems()).filter(p => p.id.startsWith(dead)).map(p => p.id.split(':')[1])).not.toContain('tick')
  })

  it('claims a coin’s fees between rounds into its own pot, all of them: only $WICK’s fees have a part burned first', async () => {
    const w = await many(2)
    await timed(w.listings.tick())
    const [mine, other] = w.mints.map(m => w.books.get(m)!)
    const [before, untouched] = await Promise.all([mine, other].map(b => b.store.meta(END, 15)))
    await mine.store.setMeta({ pendingFeesSol: 0.5 })
    mine.chain.claimable = 0.5
    // A busy database can use up the coin's turn before its claim. The minute after makes it then.
    for (let m = 5; m < 9 && (await mine.store.meta(END, 15)).feesSol === before.feesSol; m++) {
      vi.setSystemTime(END + m * MIN)
      await timed(w.listings.tick())
    }
    const after = await mine.store.meta(END, 15)
    expect(after.potSol - before.potSol).toBeCloseTo(0.5, 9)
    expect(after.feesSol - before.feesSol).toBeCloseTo(0.5, 9)
    expect(after.burnOwedSol).toBeCloseTo(before.burnOwedSol, 9)
    expect(await other.store.meta(END, 15)).toMatchObject({ potSol: untouched.potSol, feesSol: untouched.feesSol })
    // What was claimed counts for its place too.
    expect((await w.book.get(w.mints[0]))!.feesSeen).toBeCloseTo(after.feesSol, 6)
  })

  it('keeps SOL sent for network fees out of the pot, and rolls a pot over that is smaller than its creator asked for', async () => {
    const w = await many(2)
    const [top, small] = w.mints
    const { payer } = w.books.get(top)!.live.wallet!
    w.books.get(top)!.rpc.add(sent(payer, 5e7), payer)
    // The other one's creator signed for a pot of 1 SOL, and it holds less.
    const books = w.books.get(small)!
    books.live.config.rules = books.live.deps.rules = rulesFor({ minPot: 1 })
    await books.store.setMeta({ potSol: 0.9 })
    vi.setSystemTime(END + 6 * MIN)
    await timed(w.listings.tick())
    expect(w.paid()).toEqual([top])
    expect((await w.books.get(top)!.store.meta(START)).giftsSol ?? 0).toBe(0)
    expect((await books.store.meta(START)).potSol).toBeCloseTo(0.9, 9)
    expect((await books.store.round(1))!.status).toBe('rollover')
  })

  it('has no vote: a coin keeps the settings its creator signed', async () => {
    const asked: ReturnType<typeof vi.spyOn>[] = []
    const w = await many(1, async (_m, b) => {
      asked.push(vi.spyOn(b.store, 'crowdVotes'), vi.spyOn(b.store, 'holderVotes'))
      await b.store.castVote({ kind: 'crowd', key: 'somebody', from: 'somewhere', ballot: { winners: 1, split: 'even', roundMinutes: 60, minPot: 0 }, at: START })
    })
    for (let i = 0; i < 3; i++) {
      await timed(w.listings.tick())
      vi.advanceTimersByTime(60 * MIN)
    }
    expect(w.paid()).toEqual(w.mints)
    for (const spy of asked) expect(spy).not.toHaveBeenCalled()
    const meta = await w.books.get(w.mints[0])!.store.meta(START)
    expect([meta.voted, meta.voteNext, meta.voteCountedAt].filter(Boolean)).toEqual([])
    expect(meta.roundMinutes).toBe(15)
  })

  it('shows what each coin set aside and burned, for the counter in the header', async () => {
    const w = await many(2, async (_m, b, i) => void (i === 0 && (await b.store.setMeta({ burnedTokens: 1_234, burnSpentSol: 0.3 }))))
    await timed(w.listings.tick())
    const shown = (await w.listings.catalog()).map(x => x.snapshot)
    const own = await Promise.all(w.mints.map(m => w.books.get(m)!.store.meta(START)))
    expect(own[1].burnOwedSol).toBeGreaterThan(0)
    const t = burnTally(shown.map(s => ({ ...s, burning: s.burning ?? false })), false)
    expect(t).toMatchObject({ tokens: 1_234, burnedSol: 0.3 })
    expect(t.sol).toBeCloseTo(0.3 + own[0].burnOwedSol + own[1].burnOwedSol)
    expect(t.fuse).toBeGreaterThan(0)
  })

  it('keeps each coin’s books apart, and apart from the site’s own', async () => {
    const w = await many(2)
    const [a, b] = w.mints.map(m => w.books.get(m)!)
    await a.store.setMeta({ potSol: 7 })
    expect((await b.store.meta(START)).potSol).toBe(1)
    expect((await b.store.holders()).map(h => h.wallet)).not.toEqual((await a.store.holders()).map(h => h.wallet))
    expect(bookName('MINT')).not.toBe('MINT')
  })
})
