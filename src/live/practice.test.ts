import { PublicKey } from '@solana/web3.js'
import bs58 from 'bs58'
import { afterAll, describe, expect, it } from 'vitest'
import { wickRules } from '@/engine/listing'
import { splitPot } from '@/engine/payout'
import { PUMP_PROGRAM } from '@/engine/pump/events'
import type { Receipt } from '@/engine/receipt'
import { firstRoundStart, roundEnd } from './clock'
import type { StoredHolder } from './fold'
import { ingest } from './ingest'
import { creatorFeesIn, type RawTransaction } from './parse'
import { claimBooks, creditTrades, neverSent, PracticeChain } from './practice'
import { runBurn, settleDue, type SettleConfig } from './settle'
import { buildSnapshot } from './snapshot'
import type { LiveStore } from './store'
import { curveEvent, FakeChain, FakeRpc, fakeTx, newWallet, testStores } from './testing'

const MIN = 60_000
const RULES = wickRules({ winners: 3 })
const START = firstRoundStart(1_800_000_000_000, RULES.roundMinutes)
const PRICE = 0.00001
const CONFIG: SettleConfig = { payoutsEnabled: true, minPayoutSol: 0.01, platformWallet: null, burnEnabled: true, minBurnSol: 0.05, reserveSol: 0.02, practiceRun: true }

/** A curve buy whose event says what the creator earned, as pump.fun's have since creator fees began. */
function buyWithFee(mint: string, feeLamports: bigint, at: number): RawTransaction {
  const user = newWallet()
  const short = Buffer.from(bs58.decode(curveEvent({ mint, user, isBuy: true, sol: 1_000_000_000n, tokens: 1_000_000_000n, ts: at / 1000 })))
  const full = Buffer.alloc(8 + 8 + 217)
  short.copy(full)
  full.writeBigUInt64LE(feeLamports, 16 + 209)
  const curve = PublicKey.findProgramAddressSync([Buffer.from('bonding-curve'), new PublicKey(mint).toBytes()], new PublicKey(PUMP_PROGRAM))[0].toBase58()
  return fakeTx({ mint, at, curve: [bs58.encode(full)], balances: [{ owner: user, pre: 0n, post: 1_000_000_000n }, { owner: curve, pre: 10n ** 14n, post: 10n ** 14n - 1_000_000_000n }] })
}

const holder = (wallet: string, spent: number): StoredHolder => ({
  wallet, balance: 1_000_000, bought: 1_000_000, spent, firstBuyAt: START - 60 * MIN, sold: false, movedOut: false, gotTransfer: false, lastWinRound: null,
  recent: [{ at: START - 60 * MIN, tokens: 1_000_000, sol: spent, cap: spent / 1_000_000 }], buys: [{ at: START - 60 * MIN, sol: spent }], slot: 1, n: 1,
})

const stores = await testStores()
for (const { name, open, close } of stores) {
  describe(`practice run (${name})`, () => {
    afterAll(close)

    const seeded = async (pot: number) => {
      const store: LiveStore = await open()
      await store.meta(START, RULES.roundMinutes)
      expect(await claimBooks(store, true, RULES, START)).toBeNull()
      await store.setMeta({ potSol: pot, lastPrice: PRICE, historyDone: true })
      await store.noteIngested(START + 24 * 60 * MIN)
      await store.saveHolders([holder('A', 30), holder('B', 20), holder('C', 15)])
      await store.insertEvents([{ id: 'p:0', sig: 'p', slot: 2, ix: 0, at: START + MIN, wallet: 'X', kind: 'buy', tokens: 1000, sol: 1000 * PRICE, venue: 'curve', pre: null, post: 1000 }])
      return store
    }

    it('settles a round and burns through the real steps, and shows no transaction anywhere', async () => {
      const store = await seeded(1)
      const reader = new FakeChain()
      const chain = new PracticeChain(reader)
      const now = roundEnd(1, START, RULES.roundMinutes) + 2_000
      const deps = { mint: 'MINT', store, chain, rpc: new FakeRpc(), rules: RULES, config: CONFIG, now: () => now }
      await settleDue(deps)
      const split = splitPot(1, 3, RULES)
      const round = (await store.round(1))!
      expect(round.status).toBe('paid')
      expect(round.winners.map(w => w.wallet)).toEqual(['A', 'B', 'C'])
      expect((JSON.parse((await store.receipt(1, round.receipt!))!) as Receipt).practice).toBe(true)
      expect(neverSent(round.tx!.sig)).toBe(true)
      // Nothing reached the wallet that reads the chain.
      expect(reader.built).toEqual([])
      expect(reader.sends).toEqual([])

      await runBurn(deps)
      await runBurn(deps)
      const meta = await store.meta(START)
      expect(meta.burnSpentSol).toBeCloseTo(split.burn)
      expect(meta.burnedTokens).toBeGreaterThan((split.burn / PRICE) * 0.9)
      expect(meta.burnedTokens).toBeLessThan(split.burn / PRICE)
      expect(reader.sends).toEqual([])

      const { snapshot: snap } = await buildSnapshot(store, { mint: 'MINT', rules: RULES, now, payoutsOn: true, exclude: [] })
      expect(snap.results[0]).toMatchObject({ round: 1, sig: null })
      expect(JSON.stringify(snap)).not.toContain('practice-')
    })

    it('fills the pot with the creator fees trades really paid, counting each trade once and none from before round 1', async () => {
      const store = await open()
      const mint = newWallet()
      await store.meta(START, RULES.roundMinutes)
      const before = buyWithFee(mint, 7_000_000n, START - MIN)
      const during = buyWithFee(mint, 3_000_000n, START + MIN)
      expect(creatorFeesIn(during, mint)).toBeCloseTo(0.003)
      expect(creatorFeesIn(during, newWallet())).toBe(0)
      for (let i = 0; i < 2; i++) {
        const { changed } = await ingest(store, [before, during], mint, START + 2 * MIN, RULES.roundMinutes)
        await creditTrades(store, changed, mint, RULES, START + 2 * MIN)
      }
      const meta = await store.meta(START)
      expect(meta.feesSol).toBeCloseTo(0.003)
      expect(meta.burnOwedSol).toBeCloseTo(0.003 * 0.15)
      expect(meta.potSol).toBeCloseTo(0.003 * 0.85)
    })

    it('keeps pretend books and real ones apart', async () => {
      const pretend = await seeded(1)
      expect(await claimBooks(pretend, true, RULES, START)).toBeNull()
      expect(await claimBooks(pretend, false, RULES, START)).toMatch(/practice run/)
      const real = await open()
      await real.meta(START, RULES.roundMinutes)
      expect(await claimBooks(real, false, RULES, START)).toBeNull()
      await real.incMeta({ feesSol: 0.4, potSol: 0.34 })
      expect(await claimBooks(real, true, RULES, START)).toMatch(/real payouts/)
      expect((await real.meta(START)).practiceRun).toBeUndefined()
    })
  })
}

it('refuses to send anything it did not make up', async () => {
  const chain = new PracticeChain(new FakeChain())
  await expect(chain.send({ sig: '5xRealSignature', raw: 'AA==', lastValidBlockHeight: 1, sentAt: 0 })).rejects.toThrow(/cannot send/)
})
