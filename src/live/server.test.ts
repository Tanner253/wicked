import bs58 from 'bs58'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { rulesFor } from '@/engine/listing'
import { PUMP_PROGRAM } from '@/engine/pump/events'
import { firstRoundStart, roundEnd } from './clock'
import type { StoredHolder } from './fold'
import { settleIfDue, stayFor, tick, type Live } from './server'
import { MemoryStore } from './store'
import { maySettle } from './version'
import { accountOf, FakeChain, FakeRpc, fakeTx, newWallet } from './testing'

/**
 * When a round settles: the timing around 0:00, polls that prove the ledger is
 * complete, and retries. What settling does is in settle.test.ts.
 */

const MIN = 60_000
const RULES = rulesFor({ roundMinutes: 15, holdMinutes: 15, minBalance: 1_000 })
const START = firstRoundStart(1_800_000_000_000, 15)
const END = roundEnd(1, START, 15)

const holder = (wallet: string, spent: number): StoredHolder => ({
  wallet, balance: 1_000_000, bought: 1_000_000, spent, firstBuyAt: START - 60 * MIN, sold: false, movedOut: false, gotTransfer: false,
  lastWinRound: null, recent: [], capCutSol: 0, paidSol: 0, buys: [], slot: 1, n: 1,
})

async function open(over: { payouts?: boolean; historyDone?: boolean } = {}) {
  const store = new MemoryStore()
  await store.meta(START, 15)
  await store.setMeta({ potSol: 1, lastPrice: 1e-6, lastTradeAt: START, historyDone: over.historyDone ?? true, backfillCursor: 'tip' })
  await store.insertEvents([{ id: 'p:0', sig: 'p', slot: 1, ix: 0, at: START - 30 * MIN, wallet: 'X', kind: 'buy', tokens: 1_000_000, sol: 1, venue: 'curve', pre: null, post: null }])
  await store.saveHolders([holder('A', 9), holder('B', 5)])
  const [rpc, chain] = [new FakeRpc(), new FakeChain()]
  const config = { mint: 'MINT', rules: RULES, payoutsEnabled: over.payouts ?? true, listingErrors: [], excludeWallets: [], platformWallet: null, reserveSol: 0.02, webhookSecret: 'x', alerts: { webhookUrl: null, telegramToken: null, telegramChat: null } }
  const live = {
    config, store, chain, wallet: chain, chainError: null, rpc,
    deps: { mint: 'MINT', store, chain, rpc, rules: RULES, config: { payoutsEnabled: config.payoutsEnabled, minPayoutSol: 0.01, platformWallet: null, burnEnabled: false, minBurnSol: 0.05, reserveSol: 0.02 } },
  } as unknown as Live
  return { live, store, rpc, chain }
}

/** Runs `work` while the fake clock moves on, and says how long it took. */
async function timed<T>(work: Promise<T>): Promise<{ result: T; ms: number }> {
  const from = Date.now()
  let done = false
  const tracked = work.finally(() => (done = true))
  while (!done) {
    // Work off the event loop (hashing, compressing) gets real time first, or a busy machine reads as a slow payout:
    // with nothing waiting on the clock, the clock stands still.
    await new Promise(resolve => setImmediate(resolve))
    if (!done && vi.getTimerCount() > 0) await vi.advanceTimersByTimeAsync(100)
  }
  return { result: await tracked, ms: Date.now() - from }
}

beforeEach(() => void vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] }))
afterEach(() => void vi.useRealTimers())

describe('settleIfDue', () => {
  it('asks the chain nothing until a round has ended and its margin has passed', async () => {
    const { live, rpc, chain } = await open()
    vi.setSystemTime(END - 1_000)
    expect(await settleIfDue(live)).toBeNull()
    vi.setSystemTime(END + 5_000)
    expect((await settleIfDue(live))?.waiting).toBeTruthy()
    expect([rpc.polls, chain.sends.length]).toEqual([0, 0])
  })

  it('polls for proof and pays in the same call', async () => {
    const { live, store, rpc, chain } = await open()
    vi.setSystemTime(END + 21_000)
    const { ms } = await timed(settleIfDue(live))
    expect((await store.round(1))?.status).toBe('paid')
    expect([rpc.polls, chain.built.length]).toEqual([1, 1])
    expect(ms).toBeLessThan(1_000)
    // Settled: later calls cost nothing.
    expect(await settleIfDue(live)).toBeNull()
    expect(rpc.polls).toBe(1)
  })

  it('pays once, after one poll, when many requests arrive together', async () => {
    const { live, rpc, chain } = await open()
    vi.setSystemTime(END + 21_000)
    await timed(Promise.all(Array.from({ length: 12 }, () => settleIfDue(live))))
    expect([rpc.polls, chain.built.length, chain.sends.length]).toEqual([1, 1, 1])
  })

  it('waits for an RPC that lags or fails, and pays as soon as it catches up', async () => {
    const { live, store, rpc } = await open()
    vi.setSystemTime(END + 21_000)
    rpc.lagMs = 10_000
    const paying = timed(settleIfDue(live))
    await vi.advanceTimersByTimeAsync(4_000)
    expect((await store.round(1))?.status).not.toBe('paid')
    rpc.lagMs = 1_000
    // In the same turn, which lasts 20 seconds.
    expect((await paying).ms).toBeLessThan(20_000)
    expect((await store.round(1))?.status).toBe('paid')
  })

  it('gives up its turn after 20 seconds and leaves the round for the next call', async () => {
    const { live, store, rpc, chain } = await open()
    vi.setSystemTime(END + 21_000)
    rpc.lagMs = 10 * MIN
    const { ms } = await timed(settleIfDue(live))
    expect(ms).toBeLessThan(23_000)
    expect(chain.sends).toEqual([])
    rpc.lagMs = 1_000
    await timed(settleIfDue(live))
    expect((await store.round(1))?.status).toBe('paid')
  })
})

describe('which version of the site settles', () => {
  afterEach(() => void vi.unstubAllEnvs())
  const as = (version: string) => vi.stubEnv('VERCEL_DEPLOYMENT_ID', version)

  it('the one the scheduler calls, and none before it', async () => {
    const { live, store, chain } = await open()
    vi.setSystemTime(END - 5 * MIN)
    as('dpl_old')
    await timed(tick(live))
    as('dpl_new')
    await timed(tick(live))
    expect((await store.meta(START)).version).toBe('dpl_new')

    // Somebody opens the page on the old version right at 0:00.
    vi.setSystemTime(END + 21_000)
    as('dpl_old')
    expect((await timed(settleIfDue(live))).result).toBeNull()
    expect([await store.round(1), chain.sends.length]).toEqual([null, 0])
    as('dpl_new')
    await timed(settleIfDue(live))
    expect((await store.round(1))?.status).toBe('paid')
  })

  it('the version put back, from the first call to it on', async () => {
    const { live, store } = await open()
    vi.setSystemTime(END - 5 * MIN)
    as('dpl_new')
    await timed(tick(live))
    as('dpl_old')
    vi.setSystemTime(END + 300)
    await timed(tick(live))
    expect((await store.round(1))?.status).toBe('paid')
  })

  it('any, when the scheduler has been silent for ten minutes', async () => {
    const at = { version: 'dpl_new', lastTickAt: END }
    expect(maySettle(at, END + 9 * MIN, 'dpl_old')).toBe(false)
    expect(maySettle(at, END + 11 * MIN, 'dpl_old')).toBe(true)
    // Before the first call, and where the host names no versions.
    expect(maySettle({ lastTickAt: END }, END, 'dpl_old')).toBe(true)
    expect(maySettle(at, END, null)).toBe(true)
  })
})

describe('tick', () => {
  it('called at 0:00, waits out the margin and pays the round about 20 seconds later', async () => {
    const { live, store } = await open()
    vi.setSystemTime(END + 300)
    await timed(tick(live))
    const round = (await store.round(1))!
    expect(round.status).toBe('paid')
    expect(round.at - END).toBeLessThan(23_000)
    expect((await store.meta(START)).lastTickNotes?.join(' ')).toMatch(/round 1/)
  })

  it('called shortly before 0:00, stays and pays the round itself when nobody is watching', async () => {
    const { live, store, chain } = await open()
    vi.setSystemTime(END - 19_000)
    const { ms } = await timed(tick(live))
    const round = (await store.round(1))!
    expect(round.status).toBe('paid')
    expect(round.at - END).toBeLessThan(23_000)
    expect(ms).toBeLessThan(45_000)
    expect((await store.meta(START)).lastTickNotes?.join(' ')).toMatch(/round 1/)
    // The next call and a page view find nothing left to do.
    await timed(Promise.all([tick(live), settleIfDue(live)]))
    expect(chain.sends).toHaveLength(1)
  })

  it('pays once when page views, the call that stayed and the next one all arrive together', async () => {
    const { live, store, chain } = await open()
    vi.setSystemTime(END - 19_000)
    const later = (ms: number, run: () => Promise<unknown>) => new Promise(r => setTimeout(r, ms)).then(run)
    await timed(Promise.all([tick(live), later(39_600, () => settleIfDue(live)), later(40_200, () => settleIfDue(live)), later(41_000, () => tick(live))]))
    expect((await store.round(1))?.status).toBe('paid')
    expect(chain.built).toHaveLength(1)
  })

  it('stays only when the next call would come too late', () => {
    const at = (before: number) => stayFor(END - before, START, 15)
    expect(at(19_000)).toBe(END + 20_500)
    expect(at(1)).toBe(END + 20_500)
    // The next one comes in time and waits by itself.
    expect(at(50_000)).toBeNull()
    expect(at(39_000)).toBeNull()
    expect(at(5 * MIN)).toBeNull()
    // Just ended: that is the start of the next round, a long way from its end.
    expect(at(-300)).toBeNull()
  })

  it('keeps going past a failing step, and records why without the RPC address', async () => {
    const { live, store, rpc } = await open()
    vi.setSystemTime(END - 5 * MIN)
    rpc.failing = 1
    const { result } = await timed(tick(live))
    expect(result.find(n => n.startsWith('poll: '))).toMatch(/503/)
    expect((await store.meta(START)).lastTickNotes).toEqual(result)
  })

  it('checks the leaders’ accounts shortly before 0:00, and not at other times', async () => {
    const { live, store, rpc } = await open()
    const [cheat, friend] = [newWallet(), newWallet()]
    const bag = 1_000_000_000_000n
    await store.insertEvents([{ id: 'b:0', sig: 'b', slot: 2, ix: 0, at: START - 60 * MIN, wallet: cheat, kind: 'buy', tokens: 1_000_000, sol: 40, venue: 'curve', pre: 0, post: 1_000_000 }])
    await store.saveHolders([holder(cheat, 40)])
    // Sent away and brought back by transfers the coin's own list doesn't show.
    rpc.add(fakeTx({ mint: 'MINT', at: START, slot: 3, balances: [{ owner: cheat, pre: bag, post: 0n }, { owner: friend, pre: 0n, post: bag }] }), accountOf(cheat))
    rpc.add(fakeTx({ mint: 'MINT', at: START + MIN, slot: 4, balances: [{ owner: cheat, pre: 0n, post: bag }, { owner: friend, pre: bag, post: 0n }] }), accountOf(cheat))
    const out = async () => (await store.holders()).find(h => h.wallet === cheat)!.movedOut
    vi.setSystemTime(END - 5 * MIN)
    await timed(tick(live))
    expect([rpc.fetched.length, await out()]).toEqual([0, false])
    vi.setSystemTime(END - 2 * MIN)
    // Another leader whose balance can't be read doesn't stop it.
    const real = live.chain!.tokenBalances.bind(live.chain)
    const reads = vi.spyOn(live.chain!, 'tokenBalances').mockImplementation(async (wallets, atLeast) => {
      const read = await real(wallets, atLeast)
      expect(read.delete('A')).toBe(true)
      return read
    })
    const { result } = await timed(tick(live))
    reads.mockRestore()
    expect(result).toContainEqual(expect.stringMatching(/token move/))
    expect(result).toContainEqual(expect.stringMatching(/still have transactions to check/))
    expect([rpc.fetched.length, await out()]).toEqual([2, true])
    vi.setSystemTime(END + 300)
    await timed(tick(live))
    expect((await store.round(1))!.winners.map(w => w.wallet)).toEqual(['A', 'B'])
    expect(rpc.fetched).toHaveLength(2)
  })

  it('adds creator fees somebody else released to the pot', async () => {
    const { live, store, rpc, chain } = await open()
    vi.setSystemTime(END - 8 * MIN)
    await timed(tick(live))
    rpc.add({
      slot: 7, blockTime: (END - 7 * MIN) / 1000,
      meta: { err: null, preBalances: [1e9, 5e9, 1], postBalances: [1e9, 5.25e9, 1] },
      transaction: { signatures: ['released'], message: { accountKeys: ['stranger', chain.payer, PUMP_PROGRAM], instructions: [{ programIdIndex: 2, data: bs58.encode(Buffer.from('1416567bc61cdb84', 'hex')) }] } },
    }, chain.payer)
    for (const at of [5, 4]) {
      vi.setSystemTime(END - at * MIN)
      await timed(tick(live))
    }
    expect((await store.meta(START)).potSol).toBeCloseTo(1.25, 9)
  })

  it('with payouts off, records who would have been paid and sends nothing', async () => {
    const { live, store, chain } = await open({ payouts: false })
    vi.setSystemTime(END + 300)
    await timed(tick(live))
    const round = (await store.round(1))!
    expect([round.status, round.practice?.winners.map(w => w.wallet)]).toEqual(['paused', ['A', 'B']])
    expect([chain.sends, chain.built]).toEqual([[], []])
    expect((await store.meta(START)).potSol).toBe(1)
  })
})
