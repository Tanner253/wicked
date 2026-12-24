import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { wickRules } from '@/engine/listing'
import { splitPot } from '@/engine/payout'
import { recheck, type Receipt } from '@/engine/receipt'
import { firstRoundStart } from './clock'
import type { StoredHolder } from './fold'
import { isLocked, PAYOUT_LOCK, sealBooks } from './lock'
import { finishClaim, settleDue } from './settle'
import { roundNow, type Live } from './server'
import { buildSnapshot } from './snapshot'
import type { LiveStore } from './store'
import { FakeChain, FakeRpc, testStores } from './testing'
import { applyVote } from './vote'
import { findProblems } from './health'

/** Payouts paused until a new all-time high: nothing is sent before it, everything else goes on, and after it rounds pay as always. */

const MIN = 60_000
const START = firstRoundStart(1_800_000_000_000, 15)
const END = (n: number) => START + n * 15 * MIN
const PRICE = 0.00001
/** The high to beat. */
const ABOVE = 0.000025
const RULES = { ...wickRules({ winners: 3 }), minPotSol: 0.25 }

const holder = (wallet: string, spent: number): StoredHolder => ({
  wallet, balance: 1_000_000, bought: 1_000_000, spent, firstBuyAt: START - 60 * MIN, sold: false, movedOut: false, gotTransfer: false, lastWinRound: null,
  recent: [{ at: START - 60 * MIN, tokens: 1_000_000, sol: spent, cap: spent / 1_000_000 }], buys: [{ at: START - 60 * MIN, sol: spent }], slot: 1, n: 1,
})

const trade = (id: string, at: number, price: number, sol = 1) => ({ id: `${id}:0`, sig: id, slot: 2, ix: 0, at, wallet: 'X', kind: 'buy' as const, tokens: sol / price, sol, venue: 'amm' as const, pre: null, post: sol / price })

function suite(name: string, open: () => Promise<LiveStore>) {
  async function seeded(pot = 1) {
    const store = await open()
    await store.meta(START, 15)
    await store.setMeta({ potSol: pot, lastPrice: PRICE, historyDone: true })
    await store.noteIngested(START + 24 * 60 * MIN)
    await store.saveHolders([holder('A', 30), holder('B', 20), holder('C', 15)])
    await store.insertEvents([trade('p', START + MIN, PRICE)])
    return store
  }
  const deps = (store: LiveStore, chain: FakeChain, now: number, payoutsOver: number | null = ABOVE) => ({
    mint: 'MINT', store, chain, rpc: new FakeRpc(), rules: RULES, now: () => now,
    config: { payoutsEnabled: true, payoutsOver, minPayoutSol: 0.01, platformWallet: 'PLATFORM', burnEnabled: true, minBurnSol: 0.01, reserveSol: 0.02 },
  })

  describe(`payouts paused until a new high (${name})`, () => {
    it('sends nothing from a full pot with wallets in line, and keeps claiming fees', async () => {
      const store = await seeded()
      const chain = new FakeChain()
      chain.claimable = 0.5
      const report = await settleDue(deps(store, chain, END(1) + 2_000))
      const round = (await store.round(1))!
      expect(round).toMatchObject({ status: 'paused', winners: [], tx: null, locked: { inLine: 3 }, error: null })
      expect(round.practice ?? null).toBeNull()
      expect(report.notes.join(' ')).toContain('paused until a new high, 3 in line')
      expect(chain.built).toHaveLength(0)
      // The fees came in: 85% to the pot, 15% set aside to burn. Nothing else moved.
      expect(await store.meta(START)).toMatchObject({ potSol: expect.closeTo(1.425, 9), burnOwedSol: expect.closeTo(0.075, 9), feesSol: 0.5, paidOutSol: 0, lastSettledRound: 1 })
      expect((await store.holders()).every(h => h.lastWinRound == null && !h.paidSol)).toBe(true)
      // And between rounds.
      chain.claimable = 0.5
      await store.setMeta({ pendingFeesSol: 0.5 })
      await finishClaim(deps(store, chain, END(1) + 5 * MIN))
      expect((await store.meta(START)).feesSol).toBe(1)
    })

    it('leaves a receipt that says so and checks out', async () => {
      const store = await seeded()
      await settleDue(deps(store, new FakeChain(), END(1) + 2_000))
      const receipt = JSON.parse((await store.receipt(1, (await store.round(1))!.receipt!))!) as Receipt
      expect(receipt).toMatchObject({ paused: true, winners: [], pot: 1, split: { payout: 0, carry: 1 } })
      expect(receipt.line.map(h => h.wallet)).toEqual(['A', 'B', 'C'])
      expect(recheck(receipt).filter(c => !c.ok)).toEqual([])
      expect(recheck(receipt).find(c => c.id === 'winners')!.detail).toContain('3 wallets in line, but payouts were paused')
      // Without the word it would be a round that owed three wallets their pay.
      expect(recheck({ ...receipt, paused: undefined }).find(c => c.id === 'winners')!.ok).toBe(false)
    })

    it('still says why when the pot isn’t full or nobody is in line', async () => {
      const store = await seeded(0.1)
      await settleDue(deps(store, new FakeChain(), END(1) + 2_000))
      expect(await store.round(1)).toMatchObject({ status: 'rollover', small: { inLine: 3, min: 0.25 } })
      const up = await seeded()
      await up.saveHolders(['A', 'B', 'C'].map(w => ({ ...holder(w, 5), slot: 9, n: 9 })))
      await settleDue(deps(up, new FakeChain(), END(1) + 2_000))
      expect((await up.round(1))!).toMatchObject({ status: 'rollover' })
    })

    it('pays at the first 0:00 after the high with somebody in line, and stays on after a dip', async () => {
      const store = await seeded()
      const chain = new FakeChain()
      await settleDue(deps(store, chain, END(1) + 2_000))
      // Level with the old high isn't a new one, and a speck of a trade can't make one.
      await store.insertEvents([trade('level', END(1) + MIN, ABOVE), trade('speck', END(1) + 2 * MIN, ABOVE * 50, 0.005)])
      await store.insertEvents([trade('back', END(1) + 3 * MIN, PRICE)])
      await settleDue(deps(store, chain, END(2) + 2_000))
      expect((await store.round(2))!.status).toBe('paused')

      await store.insertEvents([trade('high', END(2) + 2 * MIN, ABOVE * 1.02), trade('dip', END(2) + 4 * MIN, PRICE)])
      const report = await settleDue(deps(store, chain, END(3) + 2_000))
      expect(report.notes.join(' ')).toContain('a new all-time high')
      expect(await store.round(3)).toMatchObject({ status: 'paid', winners: [{ wallet: 'A' }, { wallet: 'B' }, { wallet: 'C' }] })
      expect(chain.built).toHaveLength(1)
      expect((await store.meta(START)).paidOutSol).toBeCloseTo(splitPot(1, 3).winners.reduce((t, w) => t + w, 0), 6)

      // Hours later, with the high long out of sight and a new pot.
      await store.setMeta({ potSol: 1, lastSettledRound: 40 })
      await store.insertEvents([trade('later', END(41) - 10 * MIN, PRICE / 4)])
      await settleDue(deps(store, chain, END(41) + 2_000))
      expect((await store.round(41))!.status).toBe('paid')
    })

    it('doesn’t pay a round that ended before the high', async () => {
      const store = await seeded()
      await store.insertEvents([trade('high', END(1) + 1_000, ABOVE * 2)])
      await settleDue(deps(store, new FakeChain(), END(1) + 2_000))
      expect((await store.round(1))!.status).toBe('paused')
      expect((await store.meta(START)).unlocked).toEqual({ above: ABOVE, at: END(1) + 1_000 })
    })

    it('pays as always where nothing is paused, and a later, higher mark starts over', async () => {
      const store = await seeded()
      await settleDue(deps(store, new FakeChain(), END(1) + 2_000, null))
      expect((await store.round(1))!.status).toBe('paid')
      expect(isLocked(null, {})).toBe(false)
      expect(isLocked(2, { unlocked: { above: 1, at: 0 } })).toBe(true)
    })

    it('keeps older versions of the site from settling, and nothing else changes', async () => {
      const store = await seeded()
      /** What every version before the lock asks before it settles a round. */
      const olderRefuses = async () => (await store.meta(START)).roundMinutes !== 15
      expect(await olderRefuses()).toBe(false)
      expect(await sealBooks(store, null, await store.meta(START), 15)).toBeNull()
      expect(await sealBooks(store, ABOVE, await store.meta(START), 15)).toContain('sealed')
      expect(await olderRefuses()).toBe(true)
      expect(await sealBooks(store, ABOVE, await store.meta(START), 15)).toBeNull()
      expect((await store.meta(START)).roundMinutes).toBe(-15)

      const chain = new FakeChain()
      await settleDue(deps(store, chain, END(1) + 2_000))
      expect((await store.round(1))!.status).toBe('paused')
      const problems = findProblems({ meta: await store.meta(START), rounds: [], rules: RULES, now: END(1), payoutsEnabled: true, chainError: null, listingErrors: [], webhook: true, launcherKnown: true, reserveSol: 0.02, minBurnSol: 0.2 })
      expect(problems.map(p => p.id)).not.toContain('round-length')

      // A vote for another length takes over as always, and the books stay sealed.
      const ballot = { winners: 3, split: 'top', roundMinutes: 30, minPot: 0.25 } as const
      await store.setMeta({ voteNext: { ballot, fromRound: 2, decidedAt: 7 } })
      expect(await sealBooks(store, ABOVE, { voteNext: { ballot, fromRound: 2, decidedAt: 7 } }, 15)).toBeNull()
      await applyVote(store, RULES, END(1) + 3_000)
      expect(await store.meta(START)).toMatchObject({ voteNext: null, roundMinutes: -30 })
      await store.insertEvents([trade('high', END(1) + 2 * MIN, ABOVE * 1.02), trade('dip', END(1) + 4 * MIN, PRICE)])
      await settleDue(deps(store, chain, END(3) + 2_000))
      expect((await store.round(2))!.status).toBe('paid')
    })

    it('tells the pages which price to beat, and tells nobody that a full pot is about to pay', async () => {
      const store = await seeded()
      const now = END(0) + 13 * MIN
      const input = { mint: 'MINT', rules: RULES, now, payoutsOn: true, payoutsOver: ABOVE, exclude: [] }
      expect((await buildSnapshot(store, input)).snapshot).toMatchObject({ payouts: 'paused', until: ABOVE, counts: { qualify: 3 } })
      const live = (payoutsOver: number | null) => ({ store, chain: new FakeChain(), deps: {}, config: { mint: 'MINT', rules: RULES, payoutsEnabled: true, payoutsOver, minPayoutSol: 0.01, minBurnSol: 0.2, platformWallet: null, excludeWallets: [] } }) as unknown as Live
      vi.useFakeTimers({ toFake: ['Date'], now })
      expect((await roundNow(live(null), now)).pot).toMatchObject({ holds: 1, needs: 0.25 })
      expect(await (await roundNow(live(null), now)).line()).toHaveLength(3)
      const held = await roundNow(live(ABOVE), now)
      expect([held.pot, held.idleAt, await held.line()]).toEqual([null, null, []])

      await store.setMeta({ unlocked: { above: ABOVE, at: now } })
      const { snapshot } = await buildSnapshot(store, input)
      expect(snapshot.payouts).toBe('on')
      expect(snapshot).not.toHaveProperty('until')
      // It is news until somebody is paid.
      expect(snapshot.openedAt).toBe(now)
      expect(await roundNow(live(ABOVE), now)).toMatchObject({ openedAt: now, pot: { holds: 1, needs: 0.25 } })
      expect((await roundNow(live(null), now)).openedAt).toBeNull()
      await settleDue(deps(store, new FakeChain(), END(1) + 2_000))
      expect((await store.round(1))!.status).toBe('paid')
      expect((await buildSnapshot(store, { ...input, now: END(1) + 3_000 })).snapshot).not.toHaveProperty('openedAt')
    })
  })
}

afterEach(() => void vi.useRealTimers())

for (const { name, open, close } of await testStores()) {
  suite(name, open)
  afterAll(close)
}

describe('whose payouts are paused', () => {
  afterEach(() => void vi.unstubAllEnvs())
  const read = async (vars: Record<string, string>) => {
    vi.resetModules()
    for (const [k, v] of Object.entries({ NEXT_PUBLIC_TOKEN_MINT: '', NEXT_PUBLIC_PRACTICE_MINT: '', PAYOUTS_ENABLED: 'true', ...vars })) vi.stubEnv(k, v)
    return (await import('./config')).liveConfig()!
  }
  it('only $WICK’s own', async () => {
    expect(await read({ NEXT_PUBLIC_TOKEN_MINT: PAYOUT_LOCK.mint })).toMatchObject({ payoutsEnabled: true, payoutsOver: 4.1079e-7 })
    expect((await read({ NEXT_PUBLIC_TOKEN_MINT: '4BBnPCMP5Jd76sUreNEEQVCRq1VtseX3YVKXfoJTpump' })).payoutsOver).toBeNull()
    expect((await read({ NEXT_PUBLIC_PRACTICE_MINT: PAYOUT_LOCK.mint })).payoutsOver).toBeNull()
  })
})
