import { PublicKey } from '@solana/web3.js'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { splitPot } from '@/engine/payout'
import { fingerprint, receiptMemo, recheck, type Receipt } from '@/engine/receipt'
import { wickRules } from '@/engine/listing'
import { DEFAULT_RULES } from '@/engine/rules'
import { Rng } from '@/demo/rng'
import { firstRoundStart } from './clock'
import { foldWallet, type StoredHolder } from './fold'
import type { LedgerEvent } from './parse'
import { finishClaim, runBurn, settleDue, type Chain, type SettleConfig, type TxState } from './settle'
import type { LiveStore, PendingTx, RoundDoc } from './store'
import { FakeChain, FakeRpc, testStores } from './testing'

const MIN = 60_000
const START = firstRoundStart(1_800_000_000_000, 15)
const END = (n: number) => START + n * 15 * MIN
const AFTER_ROUND = (n: number) => END(n) + 2_000
const PRICE = 0.00001
/** The ledger is known to reach well past every round here, unless a test says otherwise. */
const INGESTED = START + 24 * 60 * MIN

const CONFIG: SettleConfig = { payoutsEnabled: true, minPayoutSol: 0.01, platformWallet: 'PLATFORM', burnEnabled: true, minBurnSol: 0.01, reserveSol: 0.02 }

function holder(wallet: string, spent: number, extra: Partial<StoredHolder> = {}): StoredHolder {
  return {
    wallet,
    balance: 1_000_000,
    bought: 1_000_000,
    spent,
    firstBuyAt: START - 60 * MIN,
    sold: false,
    movedOut: false,
    gotTransfer: false,
    lastWinRound: null,
    recent: [{ at: START - 60 * MIN, tokens: 1_000_000, sol: spent, cap: spent / 1_000_000 }],
    buys: [{ at: START - 60 * MIN, sol: spent }],
    slot: 1,
    n: 1,
    ...extra,
  }
}

const blank = (round: number): RoundDoc => ({
  round, status: 'settling', endsAt: START + round * 15 * MIN, at: 0, lockId: '', lockedAt: AFTER_ROUND(round), attempts: 1, potBefore: 0, price: 0, split: splitPot(0, 0), winners: [], tx: null, error: null,
})

const THREE = wickRules({ winners: 3 })
const ANY_POT = { ...THREE, minPotSol: 0 }
const deps = (store: LiveStore, chain: Chain | null, now: number, config: Partial<SettleConfig> = {}, rules = THREE) => ({
  mint: 'MINT',
  store,
  chain,
  rpc: new FakeRpc(),
  rules,
  config: { ...CONFIG, ...config },
  now: () => now,
})

function suite(name: string, open: () => Promise<LiveStore>) {
async function seeded(pot = 1, holders = [holder('A', 30), holder('B', 20), holder('C', 15), holder('D', 2)], ingested = INGESTED) {
  const store = await open()
  await store.meta(START)
  await store.setMeta({ potSol: pot, lastPrice: PRICE, historyDone: true })
  await store.noteIngested(ingested)
  await store.saveHolders(holders)
  await store.insertEvents([
    { id: 'p:0', sig: 'p', slot: 2, ix: 0, at: START + MIN, wallet: 'X', kind: 'buy', tokens: 1000, sol: 1000 * PRICE, venue: 'curve', pre: null, post: 1000 },
  ])
  return store
}

describe(`settleDue (${name})`, () => {
  it('pays the three deepest bags in one transaction and debits the pot once', async () => {
    const store = await seeded()
    const chain = new FakeChain()
    await settleDue(deps(store, chain, AFTER_ROUND(1)))

    const split = splitPot(1, 3)
    const round = (await store.round(1))!
    expect(round.status).toBe('paid')
    expect(round.winners.map(w => w.wallet)).toEqual(['A', 'B', 'C'])
    expect(chain.built).toHaveLength(1)
    expect(chain.built[0].transfers).toEqual([
      { to: 'A', lamports: Math.floor(split.winners[0] * 1e9) },
      { to: 'B', lamports: Math.floor(split.winners[1] * 1e9) },
      { to: 'C', lamports: Math.floor(split.winners[2] * 1e9) },
      { to: 'PLATFORM', lamports: Math.floor(split.platform * 1e9) },
    ])
    const meta = await store.meta(START)
    expect(meta.potSol).toBeCloseTo(split.carry)
    // The burn share is never sent anywhere: it is set aside in the payout wallet.
    expect(meta.burnOwedSol).toBeCloseTo(split.burn)
    expect(meta.paidOutSol).toBeCloseTo(split.winners.reduce((s, x) => s + x, 0))
    expect(meta.lastSettledRound).toBe(1)
    expect((await store.holders()).find(h => h.wallet === 'A')?.lastWinRound).toBe(1)

    await settleDue(deps(store, chain, AFTER_ROUND(1) + 30_000))
    expect(chain.built).toHaveLength(1)
    expect((await store.meta(START)).potSol).toBeCloseTo(split.carry)
  })

  it("never pays the coin's creator, even when it is the deepest bag", async () => {
    const store = await seeded()
    const chain = new FakeChain()
    chain.creator = 'A'
    await settleDue(deps(store, chain, AFTER_ROUND(1)))
    const round = (await store.round(1))!
    expect(round.winners.map(w => w.wallet)).not.toContain('A')
    expect(chain.built[0].transfers.map(t => t.to)).not.toContain('A')
  })

  it('finishes a payout left in flight by resending the same transaction, never a second one', async () => {
    const store = await seeded()
    const chain = new FakeChain()
    chain.plan = ['pending']
    await settleDue(deps(store, chain, AFTER_ROUND(1)))
    expect((await store.round(1))!.status).toBe('sending')
    expect((await store.meta(START)).potSol).toBe(1)

    await settleDue(deps(store, chain, AFTER_ROUND(1) + 5_000))
    expect(chain.built).toHaveLength(1)
    expect(chain.sends).toEqual(['pay-1', 'pay-1'])
    expect((await store.round(1))!.status).toBe('paid')
    expect((await store.meta(START)).potSol).toBeCloseTo(splitPot(1, 3).carry)
  })

  it('rebuilds a payout that expired without landing, and pays once', async () => {
    const store = await seeded()
    const chain = new FakeChain()
    chain.plan = ['expired']
    await settleDue(deps(store, chain, AFTER_ROUND(1)))
    expect((await store.round(1))!.status).toBe('settling')
    await settleDue(deps(store, chain, AFTER_ROUND(1) + 3_000))
    expect(chain.built.map(b => b.sig)).toEqual(['pay-1', 'pay-2'])
    expect([...chain.landed]).toEqual(['pay-2'])
    expect((await store.round(1))!.status).toBe('paid')
  })

  it('rebuilds a payout the chain refused a few times, then gives up with the pot untouched', async () => {
    const store = await seeded()
    const chain = new FakeChain()
    chain.plan = ['failed', 'failed', 'failed', 'failed', 'failed', 'failed', 'failed', 'failed']
    let calls = 0
    while ((await settleDue(deps(store, chain, AFTER_ROUND(1) + calls * 2_000))).retry) calls++
    expect(calls).toBeGreaterThan(1)
    expect((await store.round(1))!).toMatchObject({ status: 'failed', error: 'The payout was refused by the chain. The pot carries over.' })
    expect((await store.meta(START)).potSol).toBe(1)
    expect(chain.landed.size).toBe(0)
  })

  it('skips a leader whose tokens left without a recorded sale, and pays the next in line', async () => {
    const store = await seeded()
    await store.insertEvents([{ id: 'a:0', sig: 'a', slot: 1, ix: 0, at: START - 60 * MIN, wallet: 'A', kind: 'buy', tokens: 1_000_000, sol: 30, venue: 'curve', pre: 0, post: 1_000_000 }])
    const chain = new FakeChain()
    chain.balances.set('A', 10)
    await settleDue(deps(store, chain, AFTER_ROUND(1)))
    expect((await store.round(1))!.winners.map(w => w.wallet)).toEqual(['B', 'C'])
    const a = (await store.holders()).find(h => h.wallet === 'A')
    expect(a).toMatchObject({ movedOut: true, balance: 10 })
  })

  it('never pays the payout or platform wallet', async () => {
    const store = await seeded(1, [holder('PAYER', 90), holder('PLATFORM', 80), holder('B', 20)])
    const chain = new FakeChain()
    await settleDue(deps(store, chain, AFTER_ROUND(1)))
    expect((await store.round(1))!.winners.map(w => w.wallet)).toEqual(['B'])
  })

  it('never pays a wallet named in TOPBLAST_EXCLUDE', async () => {
    const store = await seeded()
    await settleDue(deps(store, new FakeChain(), AFTER_ROUND(1), { excludeWallets: ['A'] }))
    const paid = (await store.round(1))!.winners.map(w => w.wallet)
    expect(paid).not.toContain('A')
    expect(paid[0]).toBe('B')
  })

  it('never pays the wallet that launched the coin, and pays nobody while a fee split hides who that is', async () => {
    const split = PublicKey.findProgramAddressSync([Buffer.from('a split')], PublicKey.default)[0].toBase58()
    const store = await seeded()
    const chain = Object.assign(new FakeChain(), { coinCreator: async () => split })
    const held = await settleDue(deps(store, chain, AFTER_ROUND(1)))
    expect(held.notes.join(' ')).toMatch(/TOPBLAST_EXCLUDE/)
    expect(chain.built).toHaveLength(0)

    await store.setMeta({ launchers: ['A'] })
    await settleDue(deps(store, chain, AFTER_ROUND(1)))
    const paid = (await store.round(1))!.winners.map(w => w.wallet)
    expect(paid[0]).toBe('B')
    expect(paid).not.toContain('A')
  })

  it('stops settling when the round length changes after rounds started', async () => {
    const store = await open()
    await store.meta(START, 15)
    await store.setMeta({ potSol: 1, lastPrice: PRICE, historyDone: true })
    await store.noteIngested(INGESTED)
    await store.saveHolders([holder('A', 30), holder('B', 20), holder('C', 15)])
    const chain = new FakeChain()
    const report = await settleDue({ ...deps(store, chain, AFTER_ROUND(24)), rules: { ...DEFAULT_RULES, roundMinutes: 30 } })
    expect(report.notes.join(' ')).toMatch(/rounds started at 15 minutes/)
    expect(chain.built).toHaveLength(0)
    expect(await store.round(1)).toBeNull()
    expect((await store.meta(START)).potSol).toBe(1)

    // The same store under its original length settles as usual.
    await settleDue(deps(store, chain, AFTER_ROUND(1)))
    expect((await store.round(1))!.status).toBe('paid')
  })

  it('carries the pot over when payouts are off, when nobody qualifies, and for rounds nobody ran', async () => {
    const off = await seeded()
    await settleDue(deps(off, new FakeChain(), AFTER_ROUND(1), { payoutsEnabled: false }))
    expect((await off.round(1))!.status).toBe('paused')
    expect((await off.meta(START)).potSol).toBe(1)

    const nobody = await seeded(1, [holder('D', 2)])
    await settleDue(deps(nobody, new FakeChain(), AFTER_ROUND(1)))
    expect((await nobody.round(1))!.status).toBe('rollover')

    const late = await seeded()
    const chain = new FakeChain()
    await settleDue(deps(late, chain, AFTER_ROUND(3)))
    expect([(await late.round(1))!.status, (await late.round(2))!.status, (await late.round(3))!.status]).toEqual(['missed', 'missed', 'paid'])
    expect(chain.built).toHaveLength(1)
  })

  it('prices the round from trades of at least 0.01 SOL, so a dust trade at 0:00 cannot move it', async () => {
    const store = await seeded()
    // One second before 0:00, a 0.001 SOL buy at 100x the price would put every bag in profit.
    await store.insertEvents([
      { id: 'dust:0', sig: 'dust', slot: 3, ix: 0, at: START + 15 * MIN - 1_000, wallet: 'Y', kind: 'buy', tokens: 1, sol: 0.001, venue: 'curve', pre: null, post: 1 },
    ])
    await settleDue(deps(store, new FakeChain(), AFTER_ROUND(1)))
    const round = (await store.round(1))!
    expect(round.price).toBeCloseTo(PRICE, 12)
    expect(round.winners.map(w => w.wallet)).toEqual(['A', 'B', 'C'])
  })

  it('falls back to the last trade of any size when every trade is dust', async () => {
    const store = await open()
    await store.meta(START)
    await store.setMeta({ potSol: 1, lastPrice: 1, historyDone: true })
    await store.noteIngested(INGESTED)
    await store.saveHolders([holder('A', 30)])
    await store.insertEvents([{ id: 'd:0', sig: 'd', slot: 2, ix: 0, at: START + MIN, wallet: 'Y', kind: 'buy', tokens: 100, sol: 0.001, venue: 'curve', pre: null, post: 100 }])
    await settleDue(deps(store, new FakeChain(), AFTER_ROUND(1)))
    expect((await store.round(1))!.price).toBeCloseTo(0.00001, 12)
  })

  it('closes the round at the average of its last 5 minutes: a final-second dump barely moves it, a sustained one does', async () => {
    const endsAt = START + 15 * MIN
    const dump = (at: number) => ({ id: `dump${at}:0`, sig: `dump${at}`, slot: 3, ix: 0, at, wallet: 'W', kind: 'sell' as const, tokens: 1_000_000, sol: 2.5, venue: 'curve' as const, pre: null, post: 0 })

    const late = await seeded()
    await late.insertEvents([dump(endsAt - 1_000)])
    await settleDue(deps(late, new FakeChain(), AFTER_ROUND(1)))
    expect((await late.round(1))!.price).toBeCloseTo((PRICE * 299 + 0.0000025) / 300, 12)

    const sustained = await seeded()
    await sustained.insertEvents([dump(endsAt - 5 * MIN)])
    await settleDue(deps(sustained, new FakeChain(), AFTER_ROUND(1)))
    expect((await sustained.round(1))!.price).toBeCloseTo(0.0000025, 12)
  })

  it('pays no winner more than its counted loss, keeps the rest in the pot, and scales the burn and platform shares', async () => {
    // A bought at 1.03x the price: 0.3 SOL down, while first place in a 5 SOL pot is worth 2.614.
    const store = await seeded(5, [holder('A', 10.3)])
    const chain = new FakeChain()
    chain.wallet = 10
    await settleDue(deps(store, chain, AFTER_ROUND(1)))
    const round = (await store.round(1))!
    expect(round.winners[0].sol).toBeCloseTo(0.3, 9)
    expect(chain.built[0].transfers).toEqual([
      { to: 'A', lamports: Math.floor(round.winners[0].sol * 1e9) },
      { to: 'PLATFORM', lamports: Math.floor(((round.winners[0].sol * 4) / 88) * 1e9) },
    ])
    const meta = await store.meta(START)
    expect(meta.potSol).toBeCloseTo(5 - 0.3 / 0.88, 9)
    expect(meta.burnOwedSol).toBeCloseTo((0.3 * 8) / 88, 9)
  })

  it('caps lots from the stored trades before ranking, so a spike its own bundle dumped cannot take first place', async () => {
    const ev = (id: string, at: number, wallet: string, kind: 'buy' | 'sell', tokens: number, sol: number): LedgerEvent => ({
      id: `${id}:0`, sig: id, slot: at / 1_000, ix: 0, at, wallet, kind, tokens, sol, venue: 'curve', pre: null, post: null,
    })
    const events = [
      // H bought at 3e-5, and the price held there for its whole hold window.
      ev('h', START - 60 * MIN, 'H', 'buy', 1_000_000, 30),
      ev('z', START - 40 * MIN, 'Z', 'buy', 10_000, 0.1),
      // Ten minutes before the round ends, W's bundle spikes the price to 9e-5, S buys the spike, and W dumps 20 seconds later.
      ev('w1', START - 10 * MIN, 'W', 'buy', 1_000_000, 50),
      ev('s', START - 10 * MIN + 5_000, 'S', 'buy', 1_000_000, 90),
      ev('w2', START - 10 * MIN + 20_000, 'W', 'sell', 1_000_000, 10),
    ]
    const store = await seeded(1, [])
    await store.insertEvents(events)
    await store.saveHolders(['H', 'Z', 'W', 'S'].map(w => foldWallet(w, events)))
    const chain = new FakeChain()
    chain.slot = START
    await settleDue(deps(store, chain, AFTER_ROUND(1)))

    const round = (await store.round(1))!
    expect(round.winners[0].wallet).toBe('H')
    const s = round.winners.find(w => w.wallet === 'S')
    // Paid 9e-5, counted at about 1.2e-5: a shallow drawdown, not -89%.
    expect(s?.drawdownPct ?? 0).toBeGreaterThan(-20)
    const lot = (await store.holders()).find(h => h.wallet === 'S')!.recent![0]
    // The bundle's buy and S's share a 15-second bucket, priced at 140 SOL for 2M tokens, until the dump.
    expect(lot.cap).toBeCloseTo((15 * PRICE * 7 + 885 * PRICE) / 900, 12)
  })

  it('waits for the ledger to reach 20 s past 0:00 before it settles', async () => {
    const endsAt = START + 15 * MIN
    const store = await seeded(1, undefined, endsAt + 5_000)
    const chain = new FakeChain()
    const first = await settleDue(deps(store, chain, endsAt + 10_000))
    expect(first).toMatchObject({ waiting: true, notes: ['round 1: waiting for trades up to 0:00 to be stored'] })
    expect(await store.round(1)).toBeNull()
    expect(chain.built).toHaveLength(0)
    // A poll that caught up, or a webhook delivery, moves it on.
    await store.noteIngested(endsAt + 20_000)
    await settleDue(deps(store, chain, endsAt + 30_000))
    expect((await store.round(1))!.status).toBe('paid')
  })

  it('pays a wallet only what it is still down, over its life', async () => {
    // A is down 0.3 SOL on its counted buys and was paid 0.2 SOL before: 0.1 SOL is left to pay.
    const store = await seeded(5, [holder('A', 10.3)])
    await store.recordWins([{ wallet: 'A', sol: 0.2 }], -9)
    const chain = new FakeChain()
    chain.wallet = 10
    await settleDue(deps(store, chain, AFTER_ROUND(1)))
    expect((await store.round(1))!.winners.map(w => [w.wallet, Number(w.sol.toFixed(9))])).toEqual([['A', 0.1]])
    const a = (await store.holders()).find(h => h.wallet === 'A')!
    expect(a.lastWinRound).toBe(1)
    expect(a.paidSol).toBeCloseTo(0.3, 9)
    // Round 2 it sits out; by round 3 it has been paid all it is down.
    await settleDue(deps(store, chain, AFTER_ROUND(3)))
    expect((await store.round(3))!.status).toBe('rollover')
    // A later fold (say a new event for A) keeps what A was paid.
    await store.insertEvents([{ id: 'a2:0', sig: 'a2', slot: 9, ix: 0, at: START + 50 * MIN, wallet: 'A', kind: 'in', tokens: 1, sol: 0, venue: null, pre: null, post: null }])
    await store.saveHolders([foldWallet('A', await store.eventsOf(['A']))])
    expect((await store.holders()).find(h => h.wallet === 'A')!.paidSol).toBeCloseTo(0.3, 9)
  })

  it('does not let a big buy right before or after 0:00 deepen a wallet into first place', async () => {
    // E held 1,000 tokens bought below the price (in profit), then bought 10M at 10x the price around 0:00.
    // Its whole-bag average would make it the deepest bag. Only the matured 1,000 tokens count.
    const endsAt = START + 15 * MIN
    const lots = [
      { at: START - 60 * MIN, tokens: 1_000, sol: 1_000 * PRICE * 0.5, cap: PRICE * 0.5 },
      { at: endsAt - 30_000, tokens: 5_000_000, sol: 5_000_000 * PRICE * 10 },
      { at: endsAt + 1_000, tokens: 5_000_000, sol: 5_000_000 * PRICE * 10 },
    ]
    const sniper = holder('E', 0, {
      balance: 10_001_000,
      bought: lots.reduce((s, l) => s + l.tokens, 0),
      spent: lots.reduce((s, l) => s + l.sol, 0),
      recent: lots,
    })
    const store = await seeded(1, [holder('A', 30), holder('B', 20), holder('C', 15), sniper])
    await settleDue(deps(store, new FakeChain(), AFTER_ROUND(1)))
    expect((await store.round(1))!.winners.map(w => w.wallet)).toEqual(['A', 'B', 'C'])
  })

  it('caps the pot at what the wallet holds for it', async () => {
    const store = await seeded(10)
    const chain = new FakeChain()
    chain.wallet = 2
    await settleDue(deps(store, chain, AFTER_ROUND(1)))
    const round = (await store.round(1))!
    expect(round.potBefore).toBeCloseTo(2 - CONFIG.reserveSol)
    // The balance may have come from a node that hadn't seen the latest claim: only what was paid leaves the pot.
    const paid = round.split.winners.reduce((s, x) => s + x, 0) + round.split.burn + round.split.platform
    expect((await store.meta(START)).potSol).toBeCloseTo(10 - paid)
  })

  it('never passes over an older round whose payout was signed a moment ago', async () => {
    const store = await seeded()
    const chain = new FakeChain()
    // This instance reads round 1 while it is still being worked out, late enough that round 2 has ended.
    await store.insertRound({ ...blank(1), status: 'settling', lockId: 'other' })
    const reading = store.round.bind(store)
    let first = true
    store.round = async n => {
      const doc = await reading(n)
      if (n === 1 && first) {
        first = false
        // Between that read and what follows, the other instance signs and stores the payout.
        await store.updateRound(1, { status: 'sending', tx: { sig: 'pay-0', raw: 'raw', lastValidBlockHeight: 1, sentAt: 1 }, winners: [{ wallet: 'A', place: 1, sol: 0.4, tokens: 0, drawdownPct: -10 }], split: { ...splitPot(1, 1), winners: [0.4], platform: 0, burn: 0, payout: 0.4, carry: 0.6 } })
      }
      return doc
    }
    await settleDue(deps(store, chain, AFTER_ROUND(2)))
    expect((await reading(1))!.status).toBe('sending')
    expect((await store.meta(START)).lastSettledRound).toBe(0)
    // The next look finishes it, and its payout is counted.
    await settleDue(deps(store, chain, AFTER_ROUND(2) + 2_000))
    expect((await reading(1))!.status).toBe('paid')
    expect((await store.meta(START)).paidOutSol).toBeGreaterThanOrEqual(0.4)
    expect((await store.holders()).find(h => h.wallet === 'A')!.paidSol).toBeGreaterThanOrEqual(0.4)
  })

  it('still pays when the fee claim errors', async () => {
    const store = await seeded()
    const chain = new FakeChain()
    chain.buildClaim = async () => {
      throw new Error('rpc timeout')
    }
    await settleDue(deps(store, chain, AFTER_ROUND(1)))
    expect((await store.round(1))!.status).toBe('paid')
  })

  it('adds the SOL a fee claim actually moved, once', async () => {
    const store = await seeded()
    const chain = new FakeChain()
    chain.claimable = 0.7
    chain.plan = ['confirmed']
    await settleDue(deps(store, chain, AFTER_ROUND(1)))
    // solReceived reports 0.5: the measured amount wins over the estimate. 85% of it is the pot's.
    expect((await store.round(1))!.potBefore).toBeCloseTo(1.425, 9)
    expect((await store.meta(START)).feesSol).toBeCloseTo(0.5, 9)
  })

  it('never counts one claim twice when a node standing still has the same one built again', async () => {
    const store = await seeded()
    const chain = new FakeChain()
    chain.claimable = 0.7
    const same = await chain.buildClaim()
    chain.buildClaim = async () => same
    // The first try stops after the claim, so the round claims again; then the next rounds do.
    chain.cannotReceive = async () => {
      throw new Error('503')
    }
    for (let i = 0; i < 3; i++) await settleDue(deps(store, chain, AFTER_ROUND(1) + i * 1_000))
    expect(await store.meta(START)).toMatchObject({ potSol: expect.closeTo(1.425, 9), burnOwedSol: expect.closeTo(0.075, 9), feesSol: 0.5 })
    // Two servers at once are no way around it.
    await Promise.all([1, 2, 3].map(i => settleDue(deps(store, chain, AFTER_ROUND(1) + 10_000 + i))))
    expect(await store.meta(START)).toMatchObject({ claim: null, claimedSigs: [same!.sig], potSol: expect.closeTo(1.425, 9), burnOwedSol: expect.closeTo(0.075, 9), feesSol: 0.5 })
  })

  it('reports fees that can’t be claimed even when stray SOL could be', async () => {
    const store = await seeded()
    const chain = new FakeChain()
    chain.buildClaim = async () => ({ sig: 'claim-stray', raw: 'raw', lastValidBlockHeight: 100, fault: '1.0000 SOL of fees could not be claimed: refused' })
    await settleDue(deps(store, chain, AFTER_ROUND(1)))
    const m = await store.meta(START)
    expect(m).toMatchObject({ claim: null, claimError: '1.0000 SOL of fees could not be claimed: refused' })
    expect((await store.round(1))!).toMatchObject({ status: 'paid', potBefore: expect.closeTo(1.425, 9) })
  })

  it('waits for the coin’s older trades to be imported, even when the newest are in', async () => {
    const store = await seeded()
    await store.setMeta({ historyDone: false })
    const chain = new FakeChain()
    expect(await settleDue(deps(store, chain, AFTER_ROUND(1)))).toMatchObject({ waiting: true, notes: ['round 1: waiting for older trades to be imported'] })
    expect(chain.built).toHaveLength(0)
    await store.setMeta({ historyDone: true })
    await settleDue(deps(store, chain, AFTER_ROUND(1) + 5_000))
    expect((await store.round(1))!.status).toBe('paid')
  })

  it('keeps a claim whose SOL cannot be read yet, and counts it once when it can', async () => {
    const store = await seeded()
    const chain = new FakeChain()
    chain.claimable = 0.7
    chain.unreadable.add('claim-1')
    await settleDue(deps(store, chain, AFTER_ROUND(1)))
    expect((await store.round(1))!).toMatchObject({ status: 'paid', potBefore: 1 })
    const { potSol: pot, burnOwedSol: owed } = await store.meta(START)
    expect((await store.meta(START)).claim?.sig).toBe('claim-1')
    chain.unreadable.clear()
    await finishClaim(deps(store, chain, AFTER_ROUND(1) + 30_000))
    await finishClaim(deps(store, chain, AFTER_ROUND(1) + 60_000))
    const m = await store.meta(START)
    expect(m.claim).toBeNull()
    expect(m.potSol).toBeCloseTo(pot + 0.425, 9)
    expect(m.burnOwedSol).toBeCloseTo(owed + 0.075, 9)
  })

  it('claims between rounds once enough is waiting, and the round then pays from the full pot', async () => {
    const store = await seeded()
    const chain = new FakeChain()
    await settleDue(deps(store, chain, AFTER_ROUND(1)))
    const { potSol: pot, burnOwedSol: owed } = await store.meta(START)
    chain.claimable = 0.5
    const between = (ms: number, over = {}) => finishClaim({ ...deps(store, chain, AFTER_ROUND(1) + ms), ...over })
    // Too little to be worth a transaction.
    await store.setMeta({ pendingFeesSol: 0.049 })
    expect(await between(3 * MIN)).toEqual([])
    await store.setMeta({ pendingFeesSol: 0.5 })
    // Not with payouts off, not just before a round ends, and not while an ended round still has to be paid.
    expect(await between(3 * MIN, { config: { ...CONFIG, payoutsEnabled: false } })).toEqual([])
    expect(await finishClaim(deps(store, chain, END(2) - 80_000))).toEqual([])
    expect(await finishClaim(deps(store, chain, END(2) + 1_000))).toEqual([])
    expect((await store.meta(START)).potSol).toBe(pot)
    // Two servers at once claim once.
    await Promise.all([between(4 * MIN), between(4 * MIN)])
    const m = await store.meta(START)
    expect(m).toMatchObject({ claim: null, pendingFeesSol: 0, potSol: expect.closeTo(pot + 0.425, 9), burnOwedSol: expect.closeTo(owed + 0.075, 9) })
    chain.claimable = 0
    await settleDue(deps(store, chain, AFTER_ROUND(2)))
    expect((await store.round(2))!.potBefore).toBeCloseTo(pot + 0.425, 9)
  })

  it('records why fees cannot be claimed, still pays, and clears it once they can', async () => {
    const store = await seeded()
    const chain = new FakeChain()
    const build = chain.buildClaim.bind(chain)
    chain.buildClaim = async () => {
      throw new Error('failed: https://user:pw@rpc.example.com/v2/SECRETKEY?api-key=SECRET')
    }
    await settleDue(deps(store, chain, AFTER_ROUND(1)))
    expect((await store.round(1))!.status).toBe('paid')
    expect((await store.meta(START)).claimError).toBe('failed: https://rpc.example.com')
    chain.buildClaim = build
    await settleDue(deps(store, chain, AFTER_ROUND(2)))
    expect((await store.meta(START)).claimError).toBeNull()
  })

  it('never lets a slow instance undo the payout that replaced the one it was watching', async () => {
    const store = await seeded()
    const chain = new FakeChain()
    chain.plan = ['pending']
    await settleDue(deps(store, chain, AFTER_ROUND(1)))
    const newer = { sig: 'pay-newer', raw: 'raw', lastValidBlockHeight: 200, sentAt: 1 }
    const slow = chain.send.bind(chain)
    // While this instance waits on pay-1, another one proves it expired and sends a new payout.
    chain.send = async tx => {
      await store.updateRound(1, { tx: newer }, { status: ['sending'] })
      await slow(tx)
      return 'expired'
    }
    await settleDue(deps(store, chain, AFTER_ROUND(1) + 5_000))
    expect((await store.round(1))!).toMatchObject({ status: 'sending', tx: newer })
    expect(chain.built).toHaveLength(1)
  })

  it('does not rule a holder out on a balance from a node behind its last trade', async () => {
    const store = await seeded(1, [holder('A', 30, { slot: 80 }), holder('B', 20)])
    const chain = new FakeChain()
    chain.slot = 50
    chain.balances.set('A', 0)
    expect(await settleDue(deps(store, chain, AFTER_ROUND(1)))).toMatchObject({ retry: true })
    expect((await store.holders()).find(h => h.wallet === 'A')!.movedOut).toBe(false)
    expect(chain.built).toHaveLength(0)
    chain.balances.clear()
    chain.slot = 90
    await settleDue(deps(store, chain, AFTER_ROUND(1) + 2_000))
    expect((await store.round(1))!.winners.map(w => w.wallet)).toEqual(['A', 'B'])
  })

  it('skips an address that cannot be sent SOL, instead of failing everyone’s payout', async () => {
    const store = await seeded()
    const chain = new FakeChain()
    chain.blocked.add('B')
    await settleDue(deps(store, chain, AFTER_ROUND(1)))
    const round = (await store.round(1))!
    expect(round.winners.map(w => w.wallet)).toEqual(['A', 'C'])
    const receipt = JSON.parse((await store.receipt(1, round.receipt!))!) as Receipt
    expect(receipt.dropped).toEqual([{ wallet: 'B', why: 'blocked' }])
    expect(recheck(receipt).filter(c => !c.ok)).toEqual([])
  })

  it('tries again when the coin’s creator cannot be read, rather than risk paying them', async () => {
    const store = await seeded()
    const chain = new FakeChain()
    chain.coinCreator = async () => {
      throw new Error('rpc down')
    }
    expect(await settleDue(deps(store, chain, AFTER_ROUND(1)))).toMatchObject({ retry: true })
    expect(chain.built).toHaveLength(0)
    expect((await store.meta(START)).potSol).toBe(1)
  })

  it('rolls a pot over until it holds what the rules ask, then pays all of it at once', async () => {
    // Four in line for three places: the round and its receipt both have to say four.
    const store = await seeded(0.2499, [holder('A', 30), holder('B', 20), holder('C', 15), holder('D', 12)])
    const chain = new FakeChain()
    await settleDue(deps(store, chain, AFTER_ROUND(1)))
    const first = (await store.round(1))!
    expect(first).toMatchObject({ status: 'rollover', winners: [], small: { inLine: 4, min: 0.25 } })
    expect(first.potBefore).toBe(0.2499)
    expect(chain.built).toHaveLength(0)
    expect((await store.meta(START)).potSol).toBe(0.2499)
    const receipt = JSON.parse((await store.receipt(1, first.receipt!))!) as Receipt
    expect(receipt.minPot).toBe(0.25)
    expect(recheck(receipt).filter(c => !c.ok)).toEqual([])
    // Somebody who was in line can see it wasn't paid because of the pot; and a pot that was full can't be passed off as short.
    expect(recheck(receipt).find(c => c.id === 'winners')!.detail).toMatch(/^4 wallets in line, .*0\.25 SOL/)
    expect(recheck({ ...receipt, pot: 0.3 }).find(c => c.id === 'winners')!.ok).toBe(false)

    await store.setMeta({ potSol: 0.25 })
    await settleDue(deps(store, chain, AFTER_ROUND(2)))
    const second = (await store.round(2))!
    expect(second.status).toBe('paid')
    expect(second.small).toBeUndefined()
    expect(second.potBefore).toBe(0.25)
    expect(second.winners.map(w => w.wallet)).toEqual(['A', 'B', 'C'])
  })

  it('has ten places on $WICK, and leaves the empty ones in the pot', async () => {
    const line = (n: number) => Array.from({ length: n }, (_, i) => holder(`W${String(i).padStart(2, '0')}`, 30 - i))
    const [few, many] = [await seeded(0.25, line(4)), await seeded(0.25, line(12))]
    const chain = new FakeChain()
    await settleDue(deps(few, chain, AFTER_ROUND(1), {}, wickRules()))
    const four = (await few.round(1))!
    expect(four.winners.map(w => [w.place, w.wallet])).toEqual([[1, 'W00'], [2, 'W01'], [3, 'W02'], [4, 'W03']])
    // 28 + 18 + 13 + 10 of 100: the other 31% rolls into the next round.
    expect((await few.meta(START)).potSol).toBeCloseTo(0.25 - 0.25 * 0.99 * 0.69, 9)

    await settleDue(deps(many, chain, AFTER_ROUND(1), {}, wickRules()))
    const ten = (await many.round(1))!
    expect(ten.winners.map(w => w.sol)).toEqual(splitPot(0.25, 10, wickRules()).winners.map(w => expect.closeTo(w, 8)))
    expect(chain.built[1].transfers).toHaveLength(11)
    expect(ten.winners[9].sol).toBeGreaterThan(0.006)
    for (const [store, round] of [[few, four], [many, ten]] as const) {
      expect(recheck(JSON.parse((await store.receipt(1, round.receipt!))!) as Receipt).filter(c => !c.ok)).toEqual([])
    }
  })

  it('says nobody qualified, not that the pot was short, when nobody was in line', async () => {
    const store = await seeded(0.1, [])
    await settleDue(deps(store, new FakeChain(), AFTER_ROUND(1)))
    const round = (await store.round(1))!
    expect(round.status).toBe('rollover')
    expect(round.small).toBeUndefined()
  })

  it('carries the pot over when someone’s share is too small to send', async () => {
    // Third place gets 0.0009 or less of a 0.011 SOL pot: an empty wallet can't be left with that.
    const store = await seeded(0.011, [holder('A', 30), holder('B', 20), holder('C', 15)])
    const chain = new FakeChain()
    const smallest = splitPot(0.011, 3).winners[2]
    await settleDue(deps(store, chain, AFTER_ROUND(1), {}, ANY_POT))
    const round = (await store.round(1))!
    if (smallest < 0.00089088) {
      expect(round.status).toBe('rollover')
      expect((await store.meta(START)).potSol).toBe(0.011)
    } else expect(round.status).toBe('paid')

    const tiny = await seeded(0.005, [holder('A', 30), holder('B', 20), holder('C', 15)])
    await settleDue(deps(tiny, chain, AFTER_ROUND(1), { minPayoutSol: 0 }, ANY_POT))
    const doc = (await tiny.round(1))!
    expect(splitPot(0.005, 3).winners[2]).toBeLessThan(0.00089088)
    expect(doc).toMatchObject({ status: 'rollover', winners: [] })
    expect((await tiny.meta(START)).potSol).toBe(0.005)
    expect(recheck(JSON.parse((await tiny.receipt(1, doc.receipt!))!) as Receipt).filter(c => !c.ok)).toEqual([])
  })

  it('sets 15% of claimed fees aside to burn before the round is paid, whoever wins', async () => {
    const store = await seeded()
    const chain = new FakeChain()
    chain.claimable = 0.5
    await settleDue(deps(store, chain, AFTER_ROUND(1)))
    const round = (await store.round(1))!
    expect(round.potBefore).toBeCloseTo(1 + 0.5 * 0.85, 9)
    const m = await store.meta(START)
    expect(m).toMatchObject({ feesSol: 0.5, burnSpentSol: 0 })
    expect(m.burnOwedSol).toBeCloseTo(0.075 + round.split.burn, 9)
    expect(m.potSol).toBeCloseTo(round.split.carry, 9)

    // Nobody qualifies: the pot carries over whole, and the fees' burn share is set aside all the same.
    const quiet = await seeded(1, [])
    const other = new FakeChain()
    other.claimable = 0.5
    await settleDue(deps(quiet, other, AFTER_ROUND(1)))
    expect((await quiet.round(1))!.status).toBe('rollover')
    const q = await quiet.meta(START)
    expect(q.burnOwedSol).toBeCloseTo(0.075, 9)
    expect(q.potSol).toBeCloseTo(1.425, 9)
  })

  it('keeps the platform share out of the pot, sent or not, unless it is too small to send', async () => {
    // Nowhere to send it: it stays in the payout wallet, but it is no longer the pot's.
    const kept = await seeded()
    const chain = new FakeChain()
    await settleDue(deps(kept, chain, AFTER_ROUND(1), { platformWallet: null }))
    const split = splitPot(1, 3)
    expect(chain.built[0].transfers.map(t => t.to)).toEqual(['A', 'B', 'C'])
    expect(split.platform).toBeCloseTo(0.99 * 0.04, 9)
    expect((await kept.meta(START)).potSol).toBeCloseTo(split.carry, 9)

    // 4% of a 0.02 SOL pot is less than an empty wallet can be sent: it stays in the pot, and the winners are still paid.
    const small = await seeded(0.02)
    const other = new FakeChain()
    await settleDue(deps(small, other, AFTER_ROUND(1), {}, ANY_POT))
    expect(other.built[0].transfers.map(t => t.to)).toEqual(['A', 'B', 'C'])
    const s = splitPot(0.02, 3)
    expect((await small.meta(START)).potSol).toBeCloseTo(s.carry + s.platform, 12)
    expect((await small.meta(START)).burnOwedSol).toBeCloseTo(s.burn, 12)
  })

  it('waits for a buyback to be counted rather than cut the round short, but not for long', async () => {
    const store = await seeded(1)
    const buy = { sig: 'buy-x', raw: 'raw', lastValidBlockHeight: 100, sentAt: 0, stage: 'buy' as const, sol: 0.5, tokens: 0 }
    await store.setMeta({ burnOwedSol: 0.5, burn: buy })
    const chain = new FakeChain()
    // The buyback landed, so its 0.5 SOL has left the wallet, but it is still owed on the books.
    chain.wallet = 1.02
    expect(await settleDue(deps(store, chain, AFTER_ROUND(1)))).toMatchObject({ retry: true })
    expect(chain.built).toHaveLength(0)
    await settleDue(deps(store, chain, AFTER_ROUND(1) + 4 * MIN))
    expect((await store.round(1))!.potBefore).toBeCloseTo(1.02 - CONFIG.reserveSol - 0.5)
  })

  it('still pays the winners when the platform wallet is an address that can’t be sent SOL', async () => {
    const store = await seeded()
    const chain = new FakeChain()
    chain.blocked.add('PLATFORM')
    const { notes } = await settleDue(deps(store, chain, AFTER_ROUND(1)))
    expect(chain.built[0].transfers.map(t => t.to)).toEqual(['A', 'B', 'C'])
    expect(notes.join()).toContain('PLATFORM_WALLET')
    expect((await store.meta(START)).potSol).toBeCloseTo(splitPot(1, 3).carry, 9)
  })

  it('never pays holders from what is set aside to burn', async () => {
    const store = await seeded(10)
    await store.setMeta({ burnOwedSol: 0.4 })
    const chain = new FakeChain()
    chain.wallet = 2
    await settleDue(deps(store, chain, AFTER_ROUND(1), { burnEnabled: false }))
    expect((await store.round(1))!.potBefore).toBeCloseTo(2 - CONFIG.reserveSol - 0.4)
    expect((await store.meta(START)).burnOwedSol).toBeCloseTo(0.4 + (await store.round(1))!.split.burn, 9)
  })

  it('publishes a receipt before paying, and puts its fingerprint in the payout', async () => {
    const store = await seeded()
    const chain = new FakeChain()
    const build = chain.buildPayout.bind(chain)
    let published: string | null = null
    chain.buildPayout = async (transfers, memo) => {
      published = await store.receipt(1, memo.split(' ').at(-1)!)
      return build(transfers, memo)
    }
    await settleDue(deps(store, chain, AFTER_ROUND(1)))
    const round = (await store.round(1))!
    expect(published).not.toBeNull()
    expect(await fingerprint(published!)).toBe(round.receipt)
    expect(chain.built[0].memo).toBe(receiptMemo(1, round.receipt!))
    const receipt = JSON.parse(published!) as Receipt
    expect(receipt).toMatchObject({ token: 'MINT', round: 1, pot: 1, eligible: 3, judged: 4 })
    expect(receipt.winners).toEqual(round.winners.map(w => ({ wallet: w.wallet, sol: w.sol })))
    expect(recheck(receipt).filter(c => !c.ok)).toEqual([])
  })

  it('practises with payouts off: picks the same winners, sends and debits nothing', async () => {
    const real = await seeded()
    await settleDue(deps(real, new FakeChain(), AFTER_ROUND(1)))
    const paid = (await real.round(1))!

    const store = await seeded(0.75)
    await store.setMeta({ pendingFeesSol: 0.25 })
    const chain = new FakeChain()
    chain.claimable = 0.25
    await settleDue(deps(store, chain, AFTER_ROUND(1), { payoutsEnabled: false }))
    const round = (await store.round(1))!
    // The fees still waiting count as they will once claimed: 15% of them is for the burn.
    expect(round).toMatchObject({ status: 'paused', winners: [], tx: null })
    expect(round.potBefore).toBeCloseTo(0.75 + 0.25 * 0.85, 9)
    expect(round.practice!.winners.map(w => w.wallet)).toEqual(paid.winners.map(w => w.wallet))
    expect(chain.sends).toEqual([])
    expect(await store.meta(START)).toMatchObject({ potSol: 0.75, burnOwedSol: 0, paidOutSol: 0, lastSettledRound: 1 })
    expect((await store.holders()).every(h => h.lastWinRound == null && !h.paidSol)).toBe(true)
    const receipt = JSON.parse((await store.receipt(1, round.receipt!))!) as Receipt
    expect(receipt.practice).toBe(true)
    expect(recheck(receipt).filter(c => !c.ok)).toEqual([])
  })

  it('practises without a payout wallet, and gives up on a ledger that never completes', async () => {
    const store = await seeded()
    await settleDue(deps(store, null, AFTER_ROUND(1), { payoutsEnabled: false }))
    expect((await store.round(1))!.practice!.winners.map(w => w.wallet)).toEqual(['A', 'B', 'C'])

    const behind = await seeded(1, undefined, 0)
    const at = (ms: number) => settleDue(deps(behind, null, START + 15 * MIN + ms, { payoutsEnabled: false }))
    expect(await at(60_000)).toMatchObject({ waiting: true })
    await at(6 * MIN)
    const round = (await behind.round(1))!
    expect(round.status).toBe('paused')
    expect(round.practice ?? null).toBeNull()
    expect((await behind.meta(START)).potSol).toBe(1)
  })

  it('pays once when several instances settle the same round at the same moment', async () => {
    const store = await seeded()
    const chain = new FakeChain()
    chain.claimable = 0.5
    await Promise.all(Array.from({ length: 6 }, () => settleDue(deps(store, chain, AFTER_ROUND(1)))))
    await settleDue(deps(store, chain, AFTER_ROUND(1) + 2_000))
    expect(chain.built).toHaveLength(1)
    const round = (await store.round(1))!
    expect(round.status).toBe('paid')
    const m = await store.meta(START)
    expect(m.potSol + m.burnOwedSol + m.paidOutSol + round.split.platform).toBeCloseTo(1.5, 9)
  })
})

describe(`runBurn (${name})`, () => {
  it('judges a buyback by the averaged price, not by a speck traded last', async () => {
    const store = await seeded()
    const chain = new FakeChain()
    chain.claimable = 1
    await settleDue(deps(store, chain, AFTER_ROUND(1)))
    const { burnOwedSol } = await store.meta(START)
    const at = AFTER_ROUND(1)
    const buy = (id: string, when: number, tokens: number, sol: number): LedgerEvent => ({ id: `${id}:0`, sig: id, slot: when / 1_000, ix: 0, at: when, wallet: 'Z', kind: 'buy', tokens, sol, venue: 'curve', pre: null, post: null })
    await store.insertEvents([buy('real', at - 60_000, 1_000_000, 2), buy('speck', at + 5_000, 0.001, 0.001)])
    await store.setMeta({ lastPrice: 1 })
    const asked = vi.spyOn(chain, 'buildBuyback')
    await runBurn(deps(store, chain, at + 10_000))
    expect(asked).toHaveBeenCalledTimes(1)
    const [, minTokens] = asked.mock.calls[0] as unknown as [number, number]
    // At the speck's price it would be next to nothing.
    expect(minTokens).toBeGreaterThan(burnOwedSol * 10_000)
  })

  it('waits until enough is set aside, and spends nothing while buybacks are paused', async () => {
    const store = await seeded()
    const chain = new FakeChain()
    const asked = vi.spyOn(chain, 'buildBuyback')
    await store.setMeta({ burnOwedSol: 0.19 })
    await runBurn(deps(store, chain, AFTER_ROUND(1), { minBurnSol: 0.2 }))
    expect(asked).not.toHaveBeenCalled()
    expect((await store.meta(START)).burnOwedSol).toBe(0.19)
    await store.setMeta({ burnOwedSol: 0.21 })
    await runBurn(deps(store, chain, AFTER_ROUND(1), { minBurnSol: 0.2, burnEnabled: false }))
    expect(asked).not.toHaveBeenCalled()
    await runBurn(deps(store, chain, AFTER_ROUND(1), { minBurnSol: 0.2 }))
    expect(asked).toHaveBeenCalledTimes(1)
    const m = await store.meta(START)
    expect(m.burnOwedSol).toBeCloseTo(0, 12)
    expect(m.burnSpentSol).toBeCloseTo(0.21, 12)
  })

  it('spends the burn share once, even when a slower run built its own buyback from the same balance', async () => {
    const store = await seeded()
    await store.setMeta({ burnOwedSol: 0.25 })
    const chain = new FakeChain()
    const at = AFTER_ROUND(1)
    const build = chain.buildBuyback.bind(chain)
    let first = true
    // While the first run waits for its quote, a second one starts, buys and is counted.
    chain.buildBuyback = async () => {
      if (first) {
        first = false
        await runBurn(deps(store, chain, at, { minBurnSol: 0.2 }))
      }
      return build()
    }
    await runBurn(deps(store, chain, at, { minBurnSol: 0.2 }))
    expect(await store.meta(START)).toMatchObject({ burnOwedSol: 0, burnSpentSol: 0.25, unburnedTokens: 12_345, burn: null })
    expect(chain.sends).toHaveLength(1)
  })

  it('burns what was bought once, however many runs overlap', async () => {
    const store = await seeded()
    await store.setMeta({ unburnedTokens: 12_345 })
    const chain = new FakeChain()
    const at = AFTER_ROUND(1)
    const build = chain.buildBurn.bind(chain)
    let first = true
    chain.buildBurn = async () => {
      if (first) {
        first = false
        await runBurn(deps(store, chain, at))
      }
      return build()
    }
    await runBurn(deps(store, chain, at))
    expect(await store.meta(START)).toMatchObject({ unburnedTokens: 0, burnedTokens: 12_345, burn: null })
  })

  it('buys back with the burn share, then burns exactly what it bought', async () => {
    const store = await seeded()
    const chain = new FakeChain()
    chain.claimable = 1
    await settleDue(deps(store, chain, AFTER_ROUND(1)))
    const owed = (await store.meta(START)).burnOwedSol
    // The fake chain's claims always bring 0.5 SOL.
    expect(owed).toBeCloseTo(0.075 + (await store.round(1))!.split.burn, 9)

    await runBurn(deps(store, chain, AFTER_ROUND(1) + 10_000))
    expect(await store.meta(START)).toMatchObject({ burnOwedSol: 0, unburnedTokens: 12_345, burn: null })
    expect(await store.burns(9)).toEqual([])
    await runBurn(deps(store, chain, AFTER_ROUND(1) + 20_000))
    expect(await store.meta(START)).toMatchObject({ unburnedTokens: 0, burnedTokens: 12_345, burn: null, bought: null })
    const [buy, burn] = chain.sends.slice(-2)
    expect(await store.burns(9)).toEqual([{ sig: burn, buy: { sig: buy, sol: owed }, tokens: 12_345, at: AFTER_ROUND(1) + 20_000 }])
  })

  it('has one record for every burn it counted, wherever a run dies', async () => {
    for (const dies of ['saveBurn', 'applyMeta'] as const) {
      const store = await seeded()
      const chain = new FakeChain()
      const at = AFTER_ROUND(1)
      await store.setMeta({ burnOwedSol: 0.25 })
      await runBurn(deps(store, chain, at, { minBurnSol: 0.2 }))
      // The burn itself goes out, and the run dies right after writing this.
      let left = dies === 'applyMeta' ? 2 : 1
      const dying = new Proxy(store, {
        get(target, prop) {
          const value = Reflect.get(target, prop) as unknown
          if (typeof value !== 'function') return value
          return async (...args: unknown[]) => {
            const result: unknown = await (value as (...a: unknown[]) => unknown).apply(target, args)
            if (prop === dies && --left === 0) throw new Error('died')
            return result
          }
        },
      })
      await expect(runBurn(deps(dying, chain, at + 60_000))).rejects.toThrow('died')
      expect((await store.meta(START)).burnedTokens).toBe(dies === 'applyMeta' ? 12_345 : 0)
      await runBurn(deps(store, chain, at + 120_000))
      await runBurn(deps(store, chain, at + 180_000))
      expect(await store.meta(START)).toMatchObject({ unburnedTokens: 0, burnedTokens: 12_345, burnSpentSol: 0.25, burn: null })
      const burns = await store.burns(9)
      expect(burns, dies).toHaveLength(1)
      expect(burns[0]).toMatchObject({ tokens: 12_345, buy: { sol: 0.25 } })
      expect(new Set(chain.sends).size).toBe(2)
    }
  })
})

describe(`crashes and bad answers (${name})`, () => {
  /**
   * Many rounds settled by two instances at once, in which every call to the
   * chain can fail, hang or lie about being finished, and the process can die
   * right after any write. Whatever happens, no round is paid twice, and every
   * lamport is accounted for.
   */
  const WRITES = new Set(['applyMeta', 'setMeta', 'insertRound', 'updateRound', 'recordWins', 'saveReceipt'])
  function dyingStore(store: LiveStore, chain: { calm: boolean }, rng: Rng): LiveStore {
    return new Proxy(store, {
      get(target, prop) {
        const value = Reflect.get(target, prop) as unknown
        if (typeof value !== 'function') return value
        return async (...args: unknown[]) => {
          const result: unknown = await (value as (...a: unknown[]) => unknown).apply(target, args)
          if (WRITES.has(String(prop)) && !chain.calm && rng.next() < 0.04) throw new Error(`died after ${String(prop)}`)
          return result
        }
      },
    })
  }

  class HostileChain extends FakeChain {
    calm = false
    private readonly dead = new Set<string>()
    private readonly amounts = new Map<string, number>()
    private readonly tried = new Set<string>()
    private total = 0
    constructor(private readonly rng: Rng) {
      super()
    }
    private roll(p: number) {
      return !this.calm && this.rng.next() < p
    }
    private crash(p = 0.08) {
      if (this.roll(p)) throw new Error('crashed')
    }
    override async coinCreator() {
      this.crash()
      return null
    }
    override async walletSol() {
      this.crash()
      return this.wallet
    }
    override async buildClaim() {
      this.crash()
      const amount = 0.2 + this.rng.next()
      const tx = await this.buildClaimAnyway()
      this.amounts.set(tx.sig, amount)
      return tx
    }
    override async buildPayout(transfers: readonly { to: string; lamports: number }[], memo: string) {
      this.crash()
      const tx = await super.buildPayout(transfers, memo)
      this.crash()
      return tx
    }
    private land(sig: string) {
      if (this.landed.has(sig) || this.dead.has(sig)) return
      this.landed.add(sig)
      const claim = this.amounts.get(sig)
      if (claim) {
        this.wallet += claim
        this.total += claim
      }
      const payout = this.built.find(b => b.sig === sig)
      if (payout) this.wallet -= payout.transfers.reduce((s, t) => s + t.lamports, 0) / 1e9
    }
    get claimed() {
      return this.total
    }
    override async send(tx: PendingTx): Promise<TxState> {
      // It may have landed since it was last tried, without anyone being told.
      if (this.tried.has(tx.sig) && this.roll(0.3)) this.land(tx.sig)
      this.tried.add(tx.sig)
      if (!this.landed.has(tx.sig) && !this.dead.has(tx.sig)) {
        if (this.roll(0.15)) this.dead.add(tx.sig)
        else if (!this.roll(0.25)) this.land(tx.sig)
      }
      this.crash(0.15)
      if (this.dead.has(tx.sig)) return this.rng.next() < 0.5 ? 'failed' : 'expired'
      return this.landed.has(tx.sig) && !this.roll(0.2) ? 'confirmed' : 'pending'
    }
    override async solReceived(sig: string) {
      this.crash()
      return this.roll(0.2) ? null : (this.amounts.get(sig) ?? 0)
    }
    override async tokenBalances(wallets: readonly string[]) {
      this.crash()
      return super.tokenBalances(wallets)
    }
  }

  const seeds = name === 'memory' ? 150 : 12
  it(`never pays a round twice or loses track of the pot, over ${seeds} runs`, async () => {
    const outcomes = { paid: 0, failed: 0, rebuilt: 0 }
    const run = async (seed: number) => {
      const chain = new HostileChain(new Rng(seed))
      const store = await seeded(1, ['A', 'B', 'C', 'D', 'E', 'F'].map((w, i) => holder(w, 60 - i * 6)))
      chain.wallet = 1 + CONFIG.reserveSol
      const dying = dyingStore(store, chain, new Rng(seed + 10_000))
      let platform = 0
      let fromPayouts = 0
      for (let r = 1; r <= 6; r++) {
        for (let t = 0; t < 10; t++) {
          const at = AFTER_ROUND(r) + 20_000 + t * 40_000
          // Fees keep coming in, so claims between rounds go out too.
          await store.setMeta({ pendingFeesSol: 0.3 })
          await Promise.all([settleDue(deps(dying, chain, at)), settleDue(deps(dying, chain, at)), finishClaim(deps(dying, chain, at))].map(p => p.catch(() => undefined)))
        }
      }
      chain.calm = true
      for (let t = 0; t < 6; t++) {
        await settleDue(deps(store, chain, AFTER_ROUND(6) + 500_000 + t * 40_000))
        await finishClaim(deps(store, chain, AFTER_ROUND(6) + 500_000 + t * 40_000))
      }
      for (const doc of await store.rounds(20)) {
        const landed = chain.built.filter(b => b.memo.startsWith(`Wicked round ${doc.round} `) && chain.landed.has(b.sig))
        expect(landed.length, `seed ${seed} round ${doc.round}`).toBe(doc.status === 'paid' ? 1 : 0)
        if (doc.status === 'paid') {
          expect(landed[0].sig).toBe(doc.tx!.sig)
          platform += doc.split.platform
          fromPayouts += doc.split.burn
          outcomes.paid++
          if (chain.built.filter(b => b.memo.startsWith(`Wicked round ${doc.round} `)).length > 1) outcomes.rebuilt++
        } else if (doc.status === 'failed') outcomes.failed++
      }
      // Each wallet's lifetime total is exactly what it was sent, however often a round was confirmed.
      for (const h of await store.holders()) {
        const sent = (await store.rounds(20)).filter(d => d.status === 'paid').flatMap(d => d.winners).filter(w => w.wallet === h.wallet)
        expect(h.paidSol ?? 0, `seed ${seed} ${h.wallet}`).toBeCloseTo(sent.reduce((x, w) => x + w.sol, 0), 9)
      }
      const m = await store.meta(START)
      expect(m.claim).toBeNull()
      // Every fee claimed was counted once. 15% of it is set aside to burn, and so is each paid round's share, once.
      expect(m.feesSol, `seed ${seed}`).toBeCloseTo(chain.claimed, 6)
      expect(m.burnOwedSol, `seed ${seed}`).toBeCloseTo(chain.claimed * 0.15 + fromPayouts, 6)
      expect(m.potSol + m.burnOwedSol + m.paidOutSol + platform, `seed ${seed}`).toBeCloseTo(1 + chain.claimed, 6)
      // What the wallet holds is the pot, the burn share and the reserve, less fractions of a lamport.
      expect(chain.wallet, `seed ${seed}`).toBeCloseTo(m.potSol + m.burnOwedSol + CONFIG.reserveSol, 6)
    }
    for (let i = 0; i < seeds; i += 6) await Promise.all(Array.from({ length: Math.min(6, seeds - i) }, (_, j) => run(i + j + 1)))
    // The runs did hit the hard cases.
    expect(outcomes.paid).toBeGreaterThan(seeds)
    expect(outcomes.rebuilt).toBeGreaterThan(0)
  }, 90_000)
})
}

for (const { name, open, close } of await testStores()) {
  suite(name, open)
  afterAll(close)
}
