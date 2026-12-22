import { bondingCurvePda } from '@pump-fun/pump-sdk'
import { Connection, Keypair, PublicKey } from '@solana/web3.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { parseSettings, rulesFor } from '@/engine/listing'
import { failedRule, fingerprint, receiptMemo, recheck, type Receipt } from '@/engine/receipt'
import type { Held } from './audit'
import { backfill } from './backfill'
import { RawRpc, SolanaChain } from './chain'
import { lastEndedRound, firstRoundStart, roundEnd } from './clock'
import { settleDue, type Chain, type SettleConfig } from './settle'
import type { LiveStore } from './store'
import { testStores } from './testing'

/**
 * A dress rehearsal on a real coin, read-only. Skipped unless REHEARSE_MINT
 * names one. It imports the coin's whole history from mainnet, works out a
 * practice round on it, compares the ledger with every holder's real balance,
 * and simulates the claim, the payout and the buyback as if the coin's own
 * creator were the payout wallet. Nothing is sent, and nothing could be: the
 * creator's signature is made with a made-up key.
 */

const MINT = process.env.REHEARSE_MINT?.trim()
// Two public nodes by default: one is quick with transactions, the other answers questions about wallets.
const RPC = process.env.SOLANA_RPC_URL?.trim() || 'https://api.mainnet-beta.solana.com'
const IMPORT_RPC = process.env.SOLANA_RPC_URL?.trim() || 'https://solana-rpc.publicnode.com'
// The reward settings the live site would use.
const LISTING = parseSettings(JSON.parse(process.env.TOPBLAST_LISTING?.trim() || '{}'))
// REHEARSE_MIN_LOSS lowers the smallest loss that counts, and the smallest payout, so a quiet coin has somebody in line too.
const RULES = { ...rulesFor(LISTING.settings), ...(process.env.REHEARSE_MIN_LOSS ? { minLossSol: Number(process.env.REHEARSE_MIN_LOSS) } : {}) }
const CONFIG: SettleConfig = { payoutsEnabled: false, minPayoutSol: process.env.REHEARSE_MIN_LOSS ? 0.0001 : 0.01, platformWallet: null, burnEnabled: true, minBurnSol: 0.01, reserveSol: 0.02 }

/** The public node allows ten questions of one kind every ten seconds. */
const PACE_MS = process.env.SOLANA_RPC_URL ? 0 : 2_000
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

/** A public RPC refuses a read now and then, and the chain client leaves that wallet out. */
async function balance(chain: Pick<Chain, 'tokenBalances'>, wallet: string, atLeast: number): Promise<Held> {
  for (let i = 0; i < 5; i++) {
    const held = (await chain.tokenBalances([wallet], atLeast)).get(wallet)
    if (held) return held
    await new Promise(r => setTimeout(r, 2_000))
  }
  throw new Error(`the RPC did not show what ${wallet} holds`)
}

describe.skipIf(!MINT)(`rehearsal on ${MINT}`, async () => {
  const [stores, now] = [await testStores(), Date.now()]
  // The real database when there is one: its queries are part of what is rehearsed.
  const { open, close, name } = stores.at(-1)!
  let store: LiveStore
  let chain: SolanaChain
  const rpc = new RawRpc(IMPORT_RPC)
  let cutOff = false

  beforeAll(async () => {
    store = await open()
    chain = new SolanaChain({ rpcUrl: RPC, secretKey: JSON.stringify([...Keypair.generate().secretKey]), mint: MINT!, priorityMicroLamports: 200_000, jupiterUrl: 'https://lite-api.jup.ag/swap/v1', jupiterKey: null })
    // Rounds start early enough that one has ended.
    await store.meta(firstRoundStart(now - 4 * RULES.roundMinutes * 60_000, RULES.roundMinutes), RULES.roundMinutes)
    const started = Date.now()
    let fetched = 0
    let events = 0
    for (;;) {
      const r = await backfill(store, rpc, MINT!, { maxFetch: 2_000, maxMs: 200_000, concurrency: 10, prove: true, now: Date.now() })
      fetched += r.fetched
      events += r.events
      if (r.historyDone && r.caughtUp) break
      if ((await store.meta(0)).historyShort) {
        // Live, no round would settle. Here the rest is still worth rehearsing on what there is.
        cutOff = true
        await store.setMeta({ historyDone: true })
        console.log(`${IMPORT_RPC} doesn't keep this coin's first transactions: balances are not compared`)
        break
      }
      if (Date.now() - started > 200_000) throw new Error('the import took too long: pick a smaller coin or a paid RPC')
    }
    console.log(`[${name}] imported ${fetched} transactions, ${events} events in ${((Date.now() - started) / 1000).toFixed(0)}s`)
  }, 240_000)
  afterAll(close)

  it('accounts for every token in circulation, with each holder at its real balance', async ctx => {
    if (cutOff) ctx.skip()
    const holders = (await store.holders()).filter(h => h.balance > 1).sort((a, b) => b.balance - a.balance)
    const curve = bondingCurvePda(new PublicKey(MINT!)).toBase58()
    const supply = Number((await new Connection(RPC, 'confirmed').getTokenSupply(new PublicKey(MINT!))).value.amount) / 1e6
    const onCurve = (await balance(chain, curve, 0)).amount
    const inLedger = holders.reduce((s, h) => s + h.balance, 0)
    const wrong: string[] = []
    const checked = holders.slice(0, 15)
    for (const h of checked) {
      await sleep(PACE_MS)
      const { amount } = await balance(chain, h.wallet, h.slot)
      if (Math.abs(amount - h.balance) > 1e-3) wrong.push(`${h.wallet}: ledger ${h.balance}, chain ${amount}`)
    }
    const share = (n: number) => `${((n / supply) * 100).toFixed(3)}%`
    console.log(`supply: ${share(onCurve)} on the curve, ${share(inLedger)} in ${holders.length} wallets, ${share(supply - onCurve - inLedger)} elsewhere (pools, burns); ${checked.length - wrong.length} of ${checked.length} biggest wallets match the chain`)
    expect(wrong).toEqual([])
    // While the coin is on its curve there is nowhere else for tokens to be. (A Mayhem coin's second billion sits with pump.fun's agent.)
    if (onCurve > 0 && supply <= 1e9) expect(Math.abs(supply - onCurve - inLedger) / supply).toBeLessThan(0.01)
  }, 90_000)

  it('works out a practice round on the real trades, with a receipt that checks out', async () => {
    const meta = await store.meta(0)
    await store.setMeta({ potSol: 1 })
    const due = lastEndedRound(now, meta.start, RULES.roundMinutes)
    // Only the round that just ended is worked out; the others were never run.
    const settle = () => settleDue({ mint: MINT!, store, chain, rpc, rules: RULES, config: CONFIG, now: () => Math.max(now, roundEnd(due, meta.start, RULES.roundMinutes) + 21_000) })
    let report = await settle()
    // Leaders with long lists take more than one go, as they would live.
    for (let i = 0; i < 4 && report.retry; i++) report = await settle()
    const round = (await store.round(due))!
    expect(round.status, JSON.stringify(report)).toBe('paused')
    expect(round.practice).toBeTruthy()
    const text = (await store.receipt(due, round.receipt!))!
    expect(await fingerprint(text)).toBe(round.receipt)
    const receipt = JSON.parse(text) as Receipt
    expect(recheck(receipt).filter(c => !c.ok)).toEqual([])
    const top = round.practice!.winners.map(w => `${w.wallet.slice(0, 4)}… ${w.drawdownPct.toFixed(1)}% ${w.sol.toFixed(4)} SOL`)
    const failed = new Map<string, number>()
    for (const h of receipt.passedOver) {
      const rule = failedRule(receipt, h)?.rule ?? 'none'
      failed.set(rule, (failed.get(rule) ?? 0) + 1)
    }
    const bySig = new Map<string, Set<string>>()
    const everyone = await store.holders()
    for (const e of await store.eventsOf(everyone.map(h => h.wallet))) {
      const at = `${e.wallet} ${e.sig}`
      bySig.set(at, (bySig.get(at) ?? new Set()).add(e.kind))
    }
    const shuffled = new Set([...bySig].filter(([, kinds]) => kinds.has('in') && kinds.has('out')).map(([at]) => at.split(' ')[0]))
    const holding = everyone.filter(h => h.balance > 1)
    console.log(`${holding.length} wallets hold, ${holding.filter(h => shuffled.has(h.wallet)).length} of them moved tokens between accounts of their own`)
    if (failed.size) console.log(`passed over because they failed: ${[...failed].map(([rule, n]) => `${rule} (${n})`).join(', ')}`)
    if (report.notes.length > 1) console.log(report.notes.join('\n'))
    const seen = await store.auditMarks(await Promise.all(round.practice!.winners.map(async w => (await balance(chain, w.wallet, 0)).accounts)).then(a => a.flat()))
    console.log(`token accounts read to the end: ${seen.size} for ${round.practice!.winners.length} winner(s); left out: ${receipt.dropped?.map(d => `${d.wallet.slice(0, 4)}… ${d.why}`).join(', ') || 'nobody'}`)
    console.log(`round ${due}: judged ${receipt.judged}, eligible ${receipt.eligible}, passed over ${receipt.passedOverCount}, receipt ${text.length} bytes, would pay ${top.join(', ') || 'nobody'}`)
  }, 60_000)

  it('builds a claim, a payout and a buyback the chain accepts', async () => {
    const creator = await chain.coinCreator()
    expect(creator).toBeTruthy()
    const address = new PublicKey(creator!)
    // Signs as the creator with a made-up key: good enough to simulate, impossible to send.
    const secretKey = new Uint8Array(64)
    secretKey.set(Keypair.generate().secretKey.subarray(0, 32))
    secretKey.set(address.toBytes(), 32)
    Object.assign(chain, { key: new Keypair({ publicKey: address.toBytes(), secretKey }), payer: creator })

    const [route, sol, fees] = [await chain.feeRoute(), await chain.walletSol(), await chain.pendingFeesSol()]
    console.log(`fee route ${route.kind}${route.kind === 'none' ? ` (${route.reason})` : ''}, wallet ${sol.toFixed(4)} SOL, ${fees.toFixed(4)} SOL of fees waiting`)
    if (route.kind !== 'none' && fees > 0.001 && sol > 0.001) {
      const claim = await chain.buildClaim()
      expect(claim).toBeTruthy()
      const after = await chain.rehearse(claim!)
      expect(after.err).toBeNull()
      console.log(`claim: ${after.units} compute units, brings ${(after.lamports! / 1e9 - sol).toFixed(4)} SOL`)
    }
    if (route.kind !== 'none' && sol > 0.02) {
      const to = Array.from({ length: 6 }, () => ({ to: Keypair.generate().publicKey.toBase58(), lamports: 900_000 }))
      const payout = await chain.rehearse(await chain.buildPayout(to, receiptMemo(999_999, 'f'.repeat(64))))
      console.log(`payout to 6 empty wallets: ${payout.units} compute units`)
      expect(payout.err).toBeNull()
      const { lastPrice } = await store.meta(0)
      const swap = await chain.buildBuyback(10_000_000, (0.01 / lastPrice!) * 0.2)
      await expect(chain.buildBuyback(10_000_000, (0.01 / lastPrice!) * 3)).rejects.toThrow(/buyback refused: it would bring/)
      expect((await chain.rehearse(swap)).err).toBeNull()
      console.log('buyback of 0.01 SOL: accepted by the check and by the chain')
    }
  }, 60_000)
})
