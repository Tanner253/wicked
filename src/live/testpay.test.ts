import { afterAll, describe, expect, it } from 'vitest'
import { wickRules } from '@/engine/listing'
import { splitPot } from '@/engine/payout'
import { firstRoundStart } from './clock'
import type { RoundDoc } from './store'
import { FakeChain, newWallet, testStores } from './testing'
import { runTestPayout, shareOut, TEST_SOL } from './testpay'

const START = firstRoundStart(1_800_000_000_000, wickRules().roundMinutes)
const NOW = START + 16 * 60_000

const round = (n: number, patch: Partial<RoundDoc> = {}): RoundDoc => ({
  round: n, status: 'paid', endsAt: NOW - 60_000, at: NOW - 30_000, lockId: 'l', lockedAt: 0, attempts: 1, potBefore: 0.5, price: 1e-8,
  split: splitPot(0.5, 3), tx: { sig: 'practice-payout-x', raw: '', lastValidBlockHeight: 0, sentAt: 0 }, error: null, receipt: 'a'.repeat(64),
  winners: [0.26, 0.11, 0.065].map((sol, i) => ({ wallet: newWallet(), place: i + 1, sol, tokens: 0, drawdownPct: -20 })),
  ...patch,
})

describe('shareOut', () => {
  it('never adds up to more than the fixed amount, and nobody gets too little to arrive', () => {
    for (const sols of [[1], [0.6, 0.25, 0.15], [5, 0.0001, 0.0001], [0, 0], [0.3, 0.3, 0.3, 0.3, 0.3]]) {
      const out = shareOut(sols.map((sol, i) => ({ wallet: `w${i}`, place: i + 1, sol })))
      expect(out.reduce((s, w) => s + w.lamports, 0)).toBeLessThanOrEqual(TEST_SOL * 1e9)
      expect(Math.min(...out.map(w => w.lamports))).toBeGreaterThan(890_880)
    }
  })
})

const stores = await testStores()
afterAll(() => Promise.all(stores.map(s => s.close())))

describe.each(stores)('the one test payout ($name)', ({ open }) => {
  const setup = async (patch: Partial<RoundDoc> = {}, practiceRun = true) => {
    const store = await open()
    await store.meta(START, 15)
    if (practiceRun) await store.setMeta({ practiceRun: true })
    const doc = round(1, patch)
    await store.insertRound(doc)
    return { store, doc, wallet: new FakeChain() }
  }
  const paid = (w: FakeChain) => w.built.filter(b => w.landed.has(b.sig))

  it('pays the round\'s winners once, and never again', async () => {
    const { store, doc, wallet } = await setup()
    await runTestPayout(store, wallet, START, NOW)
    expect(paid(wallet)).toHaveLength(1)
    const [tx] = wallet.built
    expect(tx.transfers.map(t => t.to)).toEqual(doc.winners.map(w => w.wallet))
    expect(tx.transfers.reduce((s, t) => s + t.lamports, 0)).toBeLessThanOrEqual(10_000_000)
    expect(tx.memo).toContain(doc.receipt)
    expect((await store.meta(START)).testPay).toMatchObject({ round: 1, state: 'paid' })
    // The next rounds pretend again.
    await store.insertRound(round(2))
    for (let i = 0; i < 3; i++) await runTestPayout(store, wallet, START, NOW + i * 60_000)
    expect(wallet.built).toHaveLength(1)
    // Nothing of it reaches the pretend books.
    expect((await store.meta(START)).paidOutSol).toBe(0)
  })

  it('sends once when two servers run at the same moment', async () => {
    const { store, wallet } = await setup()
    await Promise.all([1, 2, 3, 4].map(() => runTestPayout(store, wallet, START, NOW)))
    expect(paid(wallet)).toHaveLength(1)
  })

  it('resends the same transaction while it is unconfirmed', async () => {
    const { store, wallet } = await setup()
    wallet.plan = ['pending', 'pending']
    for (let i = 0; i < 3; i++) await runTestPayout(store, wallet, START, NOW + i * 60_000)
    expect(wallet.built).toHaveLength(1)
    expect(new Set(wallet.sends).size).toBe(1)
    expect((await store.meta(START)).testPay?.state).toBe('paid')
  })

  it('signs a new one only when the old can never land, three times at most', async () => {
    const { store, wallet } = await setup()
    wallet.plan = ['expired', 'failed', 'expired', 'confirmed']
    for (let i = 0; i < 6; i++) await runTestPayout(store, wallet, START, NOW + i * 60_000)
    expect(wallet.built).toHaveLength(3)
    expect(paid(wallet)).toHaveLength(0)
    expect((await store.meta(START)).testPay?.state).toBe('failed')
  })

  it.each([
    ['nobody won', { status: 'rollover' as const, winners: [] }],
    ['the round is old', { at: NOW - 11 * 60_000 }],
    ['the round really paid', { tx: { sig: 'real', raw: '', lastValidBlockHeight: 0, sentAt: 0 } }],
  ])('sends nothing when %s', async (_, patch) => {
    const { store, wallet } = await setup(patch)
    await runTestPayout(store, wallet, START, NOW)
    expect(wallet.built).toHaveLength(0)
    expect((await store.meta(START)).testPay ?? null).toBeNull()
  })

  it('sends nothing outside a practice run, or from a wallet that cannot cover it, or to one that cannot be paid', async () => {
    const real = await setup({}, false)
    await runTestPayout(real.store, real.wallet, START, NOW)
    const poor = await setup()
    poor.wallet.wallet = 0.011
    await runTestPayout(poor.store, poor.wallet, START, NOW)
    const blocked = await setup()
    blocked.wallet.blocked.add(blocked.doc.winners[1].wallet)
    await runTestPayout(blocked.store, blocked.wallet, START, NOW)
    for (const x of [real, poor, blocked]) expect(x.wallet.built).toHaveLength(0)
  })
})
