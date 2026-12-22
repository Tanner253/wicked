import type { Held } from './audit'
import { firstRoundStart } from './clock'
import { creditOf } from './fees'
import { creatorFeesIn, type RawTransaction } from './parse'
import type { Chain, SignedTx, TxState } from './settle'
import type { LiveMeta, LiveStore, PendingTx } from './store'
import type { Rules } from '@/engine/rules'

/**
 * A practice run: the site follows somebody else's coin, on its real trades,
 * as if it were ours. Every round goes through the same settlement as a real
 * one (settle.ts), down to building and booking the payout. Only the wallet is
 * made up: this class stands where the payout wallet would, holds no key, and
 * says "confirmed" to whatever it is asked to send. The real key isn't read in
 * a practice run at all (config.ts), so there is nothing here that could pay.
 *
 * The pot is what the coin's trades would have brought: the creator fee each
 * trade really paid (to its own creator), split the way ours would be.
 */

/** Marks a transaction that was never sent, so no page links to it. */
const NEVER_SENT = 'practice-'
export const neverSent = (sig: string | null | undefined) => sig?.startsWith(NEVER_SENT) ?? false

/** What reads the chain for it: who created the coin, what wallets hold, which can't be paid. */
export type Reader = Pick<Chain, 'coinCreator' | 'tokenBalances' | 'cannotReceive'>

export class PracticeChain implements Chain {
  /** No address: nothing is ever sent from it, and nobody can hold it. */
  readonly payer = 'practice'
  constructor(private readonly reader: Reader) {}

  coinCreator(): Promise<string | null> {
    return this.reader.coinCreator()
  }
  tokenBalances(wallets: readonly string[], atLeast: number): Promise<Map<string, Held>> {
    return this.reader.tokenBalances(wallets, atLeast)
  }
  cannotReceive(wallets: readonly string[]): Promise<Set<string>> {
    return this.reader.cannotReceive(wallets)
  }

  /** Always enough: the pot is worked out from the trades, not held anywhere. */
  async walletSol() {
    return 1e9
  }
  /** Fees go straight into the pot as trades arrive (creditTrades), so none ever wait. */
  async pendingFeesSol() {
    return 0
  }
  async buildClaim() {
    return null
  }
  async solReceived() {
    return 0
  }

  private pretend(what: string): SignedTx {
    return { sig: `${NEVER_SENT}${what}-${Math.random().toString(36).slice(2, 12)}`, raw: '', lastValidBlockHeight: 0 }
  }
  async buildPayout() {
    return this.pretend('payout')
  }
  /** `minTokens` is a fifth of what the price says it should bring (runBurn); a real swap would lose about 1.25% to fees. */
  async buildBuyback(_lamports: number, minTokens: number) {
    return this.pretend(`buy-${Math.floor(minTokens * 5 * 0.9875)}`)
  }
  async buildBurn() {
    return this.pretend('burn')
  }
  async tokensReceived(sig: string) {
    return Number(sig.split('-')[2]) || 0
  }
  async send(tx: PendingTx): Promise<TxState> {
    if (!neverSent(tx.sig)) throw new Error('a practice run cannot send a real transaction')
    return 'confirmed'
  }
}

/** Adds the creator fees these trades paid to the pretend books. Trades from before round 1 don't count: the pot starts empty. */
export async function creditTrades(store: LiveStore, txs: readonly RawTransaction[], mint: string, rules: Rules, now = Date.now()) {
  const { start, began = start } = await store.meta(firstRoundStart(now, rules.roundMinutes), rules.roundMinutes)
  const sol = txs.reduce((sum, tx) => sum + ((tx.blockTime ?? 0) * 1000 >= began ? creatorFeesIn(tx, mint) : 0), 0)
  if (sol > 0) await store.incMeta(creditOf(sol, rules))
}

/**
 * Real books and pretend ones never mix. Returns why this coin's books can't
 * be used the way the site is set up, or null, and marks fresh ones.
 */
export async function claimBooks(store: LiveStore, practice: boolean, rules: Rules, now = Date.now()): Promise<string | null> {
  const meta = await store.meta(firstRoundStart(now, rules.roundMinutes), rules.roundMinutes)
  if (practice && !meta.practiceRun) {
    if (hasRealMoney(meta)) return 'this coin has real payouts on its books, so a practice run can’t use them'
    await store.setMeta({ practiceRun: true })
  }
  if (!practice && meta.practiceRun) return 'this coin’s books come from a practice run: its pot was never real. Clear its v2_ records before going live with it'
  return null
}

const hasRealMoney = (m: LiveMeta) => m.feesSol > 0 || m.potSol > 0 || m.paidOutSol > 0 || m.claim != null || m.burn != null || m.lastAccountedRound > 0
