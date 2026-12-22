import { DEFAULT_RULES } from '@/engine/rules'
import { firstRoundStart } from './clock'
import { foldWallet } from './fold'
import { isWallet, parseTransaction, signatureOf, type LedgerEvent, type RawTransaction } from './parse'
import type { LiveStore } from './store'

export interface IngestResult {
  transactions: number
  /** Events not seen before. */
  events: number
  wallets: number
  /** The transactions those events came from. */
  changed: RawTransaction[]
}

const isTrade = (e: LedgerEvent) => e.kind === 'buy' || e.kind === 'sell'
const priceOf = (e: LedgerEvent) => e.sol / e.tokens

/**
 * Stores what a batch of transactions did to our token and refreshes every
 * wallet it touched. Safe to call twice with the same transactions: events are
 * keyed by signature, and wallets are rebuilt from their whole history. Every
 * wallet in the batch is rebuilt, not only those with new events, so a call
 * cut off between storing events and rebuilding wallets is repaired by the
 * retry.
 *
 * Program accounts never become holders. A program can sign trades for its own
 * account, and what that account sends on isn't recorded, so it could look like
 * it still held what it had passed to someone else. Its trades still count
 * towards the price.
 */
export async function ingest(
  store: LiveStore,
  given: readonly RawTransaction[],
  mint: string,
  now = Date.now(),
  roundMinutes = DEFAULT_RULES.roundMinutes,
): Promise<IngestResult> {
  // One that arrives without its results can't be read. Left out, it is still looked up by the next poll.
  const txs = given.filter(tx => tx.meta)
  const meta = await store.meta(firstRoundStart(now, roundMinutes), roundMinutes)
  const parsed = txs.flatMap(tx => parseTransaction(tx, mint))
  const added = await store.insertEvents(parsed)
  const wallets = [...new Set(parsed.map(e => e.wallet))].filter(isWallet)
  if (wallets.length > 0) {
    const history = await store.eventsOf(wallets)
    await store.saveHolders(wallets.map(w => foldWallet(w, history)))
  }

  const trades = added.filter(e => isTrade(e) && e.tokens > 0)
  if (trades.length > 0) {
    const newest = trades.reduce((a, b) => (b.slot > a.slot || (b.slot === a.slot && b.ix > a.ix) ? b : a))
    const oldest = trades.reduce((a, b) => (b.slot < a.slot || (b.slot === a.slot && b.ix < a.ix) ? b : a))
    const patch: Parameters<LiveStore['setMeta']>[0] = {}
    if (meta.lastTradeAt == null || newest.at >= meta.lastTradeAt) {
      patch.lastPrice = priceOf(newest)
      patch.lastTradeAt = newest.at
    }
    if (meta.firstPriceAt == null || oldest.at < meta.firstPriceAt) {
      patch.firstPrice = priceOf(oldest)
      patch.firstPriceAt = oldest.at
    }
    if (Object.keys(patch).length) await store.setMeta(patch)
    await store.incMeta({ volumeSol: trades.reduce((s, e) => s + e.sol, 0) })
  }
  await store.markSeen(txs.map(signatureOf).filter((s): s is string => !!s))
  const news = new Set(added.map(e => e.sig))
  return { transactions: txs.length, events: added.length, wallets: wallets.length, changed: news.size ? txs.filter(tx => news.has(signatureOf(tx)!)) : [] }
}
