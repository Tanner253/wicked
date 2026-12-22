import { neverSent } from './practice'
import type { Chain } from './settle'
import type { LiveStore, PendingTx, RoundDoc } from './store'

/**
 * One real payout in a practice run, to prove the last step on mainnet: a real
 * wallet signs, real holders receive.
 *
 * It only exists while the operator has PRACTICE_TEST_PAYOUT=true set, and it
 * is as small as a payout can be: exactly TEST_SOL in total, whatever the
 * pretend pot holds, split the way the round's pretend payout was. It happens
 * once. The record in meta.testPay is written before anything is sent and never
 * removed, so no restart, second instance or setting left on can send another.
 */

/** SOL one test sends in total. Fixed here on purpose: no setting can raise it. */
export const TEST_SOL = 0.01
const TEST_LAMPORTS = Math.round(TEST_SOL * 1e9)
/** What an empty wallet must receive to exist at all. */
const RENT_EXEMPT_LAMPORTS = 890_880
/** Left in the wallet on top, for the network fee and its own rent. */
const SPARE_SOL = 0.0015
/** Only a round that has just ended: never one from before the test was switched on. */
const FRESH_MS = 10 * 60_000
const MAX_ATTEMPTS = 3
const SEND_WAIT_MS = 25_000

export interface TestPay {
  round: number
  /** Fingerprint of that round's receipt, also in the transaction's memo. */
  receipt: string
  state: 'sending' | 'paid' | 'failed'
  winners: { wallet: string; place: number; lamports: number }[]
  tx: PendingTx
  attempts: number
  at: number
}

export type TestWallet = Pick<Chain, 'payer' | 'walletSol' | 'buildPayout' | 'cannotReceive' | 'send'>

const memo = (round: number, receipt: string) => `Wicked test payout, round ${round}, receipt sha256 ${receipt}`

/** TEST_SOL between the round's winners in the proportions it paid them; evenly if that would leave one with too little to arrive. */
export function shareOut(winners: readonly { wallet: string; place: number; sol: number }[]): TestPay['winners'] {
  const total = winners.reduce((s, w) => s + w.sol, 0)
  const parts = winners.map(w => Math.floor((TEST_LAMPORTS * w.sol) / total))
  const even = !(total > 0) || parts.some(p => p < RENT_EXEMPT_LAMPORTS)
  return winners.map((w, i) => ({ wallet: w.wallet, place: w.place, lamports: even ? Math.floor(TEST_LAMPORTS / winners.length) : parts[i] }))
}

const payable = (doc: RoundDoc | undefined, now: number): doc is RoundDoc & { receipt: string } =>
  doc != null && doc.status === 'paid' && neverSent(doc.tx?.sig) && doc.winners.length > 0 && !!doc.receipt && now - doc.at < FRESH_MS

export async function runTestPayout(store: LiveStore, wallet: TestWallet, start: number, now = Date.now()): Promise<string[]> {
  const { testPay, practiceRun } = await store.meta(start)
  if (testPay) return testPay.state === 'sending' ? follow(store, wallet, testPay, now) : []
  if (!practiceRun) return []

  const [doc] = await store.rounds(1)
  if (!payable(doc, now)) return ['test payout: waiting for a round with somebody to pay']
  if (doc.winners.some(w => w.wallet === wallet.payer)) return [`test payout: skipped round ${doc.round}, the payout wallet itself was in line`]
  const winners = shareOut(doc.winners)
  if ((await wallet.cannotReceive(winners.map(w => w.wallet))).size > 0) return [`test payout: skipped round ${doc.round}, one of its winners can't be sent SOL`]
  const has = await wallet.walletSol()
  if (has < TEST_SOL + SPARE_SOL) return [`test payout: the payout wallet holds ${has} SOL and needs at least ${TEST_SOL + SPARE_SOL}`]

  const testPay1: TestPay = { round: doc.round, receipt: doc.receipt, state: 'sending', winners, tx: await sign(wallet, doc.round, doc.receipt, winners, now), attempts: 1, at: now }
  // Whoever writes the record sends. It is written once, so nobody else ever will.
  if (!(await store.applyMeta({ noTestPay: true }, {}, { testPay: testPay1 }))) return []
  return [`test payout: sending ${TEST_SOL} SOL to round ${doc.round}'s ${winners.length} winner(s)`, ...(await follow(store, wallet, testPay1, now))]
}

async function sign(wallet: TestWallet, round: number, receipt: string, winners: TestPay['winners'], now: number): Promise<PendingTx> {
  const total = winners.reduce((s, w) => s + w.lamports, 0)
  if (total > TEST_LAMPORTS || winners.some(w => !(w.lamports > 0))) throw new Error('the test payout does not add up')
  return { ...(await wallet.buildPayout(winners.map(w => ({ to: w.wallet, lamports: w.lamports })), memo(round, receipt))), sentAt: now }
}

/** Sees the one payout through: resends the same transaction, and signs a new one only when the old can never land. */
async function follow(store: LiveStore, wallet: TestWallet, t: TestPay, now: number): Promise<string[]> {
  const state = await wallet.send(t.tx, SEND_WAIT_MS)
  const guard = { testPaySig: t.tx.sig }
  if (state === 'pending') return ['test payout: still confirming']
  if (state === 'confirmed') {
    await store.applyMeta(guard, {}, { testPay: { ...t, state: 'paid', at: now } })
    return [`test payout: paid, ${t.tx.sig}`]
  }
  if (t.attempts >= MAX_ATTEMPTS) {
    await store.applyMeta(guard, {}, { testPay: { ...t, state: 'failed', at: now } })
    return [`test payout: gave up after ${t.attempts} tries, nothing was sent`]
  }
  const tx = await sign(wallet, t.round, t.receipt, t.winners, now)
  await store.applyMeta(guard, {}, { testPay: { ...t, tx, attempts: t.attempts + 1 } })
  return [`test payout: the last try ${state === 'failed' ? 'was refused' : 'did not land'}, trying again`]
}
