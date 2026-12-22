import { DEFAULT_RULES } from '@/engine/rules'
import { firstRoundStart } from './clock'
import { ingest } from './ingest'
import { beganIn, type RawTransaction } from './parse'
import type { LiveStore } from './store'

/**
 * Catches the ledger up with the chain. The webhook delivers trades as they
 * happen; this is the safety net for anything it missed (an outage, a missed
 * delivery, the token's history from before live mode was switched on).
 *
 * Two walkers, both over the mint's signature list:
 * - forward: everything newer than `backfillCursor`, every call;
 * - history: back from where live mode started to the token's first
 *   transaction, a page at a time, until `historyDone`.
 *
 * Signatures already processed are skipped without fetching, so a quiet
 * minute costs one getSignaturesForAddress call.
 *
 * A forward walk that processes everything up to the newest signature proves
 * the ledger is complete to the moment it listed, so it raises
 * meta.ingestedUntil to then, even on a coin nobody traded. Nothing else does.
 * It counts only with `prove`: Solana's own clock is read first and the list
 * must come from a node that has reached that slot, because a node running
 * behind would list no new trades and look complete. It doesn't count while the
 * history walker still has a gap to fill.
 *
 * A transaction the RPC listed but can't show yet stops the cursor in front of
 * it, so it is fetched again next time instead of being lost. The cursor also
 * stays a minute behind the newest one: a node can index a transaction after
 * one that is newer, and a cursor already past it would never see it. The history
 * walker stores each page newest first, so any buy it has stored has every
 * later trade stored too, and a cap computed mid-import sees its whole window.
 *
 * Many RPCs only keep the last few days, and simply list nothing older. An
 * import that stops there would miss early sales and pay wallets that made
 * them, so the history counts as done only once the coin's very first
 * transaction has been seen.
 */

export interface SignatureInfo {
  signature: string
  err: unknown
  slot?: number
  /** Unix seconds. */
  blockTime?: number | null
}

export interface SignatureSource {
  signatures(address: string, opts: { before?: string; until?: string; limit: number; minContextSlot?: number }): Promise<SignatureInfo[]>
  /** The node's slot and that slot's time, unix ms. */
  tip(): Promise<{ slot: number; at: number }>
  transaction(signature: string): Promise<RawTransaction | null>
}

export interface BackfillReport {
  listed: number
  fetched: number
  events: number
  /** The forward walker reached its cursor and processed everything after it. */
  caughtUp: boolean
  historyDone: boolean
}

const PAGE = 1000
/** How far back the forward walker lists before handing the rest to the history walker. */
const FORWARD_PAGES = 20
/** A listed transaction still missing after this long was dropped by the chain, not delayed by the RPC. */
const MISSING_AFTER_MS = 10 * 60_000
/** How far Solana's clock normally trails ours. Any more, and the ledger is only complete to that clock. */
const CLOCK_SLACK_MS = 5_000

/** How many rows each history page repeats, so the coin's first few are always listed together at the end. */
const OVERLAP = 25

/** A listed row this old has everything before it listed as well. */
const SETTLED_ROW_MS = 60_000

/** When a row's transaction ran, unix ms. A row without a time is old. */
export const rowTime = (s: SignatureInfo) => (s.blockTime ? s.blockTime * 1000 : 0)

/** The newest row old enough that nothing before it can still turn up. Rows are newest first. */
export function settledRow(rows: readonly SignatureInfo[], now: number): SignatureInfo | undefined {
  return rows.find(s => rowTime(s) <= now - SETTLED_ROW_MS)
}

interface Options {
  /** Most transactions fetched in one call. */
  maxFetch?: number
  /** Stop fetching after this many ms, so a big import can't use up the function's time. */
  maxMs?: number
  concurrency?: number
  forwardPages?: number
  now?: number
  /** Prove how far the ledger reaches (one more RPC call). Rounds only settle on a ledger proven past 0:00. */
  prove?: boolean
  /** The listing's round length, for where round 1 starts if no round has yet. */
  roundMinutes?: number
}

export async function backfill(store: LiveStore, rpc: SignatureSource, mint: string, opts: Options = {}): Promise<BackfillReport> {
  const now = opts.now ?? Date.now()
  let budget = opts.maxFetch ?? 60
  const stopAt = Date.now() + (opts.maxMs ?? 25_000)
  const concurrency = opts.concurrency ?? 12
  const minutes = opts.roundMinutes ?? DEFAULT_RULES.roundMinutes
  const meta = await store.meta(firstRoundStart(now, minutes), minutes)
  const report: BackfillReport = { listed: 0, fetched: 0, events: 0, caughtUp: false, historyDone: meta.historyDone }

  /** The transaction the coin began in was among those just fetched. */
  let sawStart = false

  /** Fetches and ingests the unseen signatures within the budget, oldest first unless `order` says otherwise. True if all of them were done. */
  const process = async (newestFirst: SignatureInfo[], order: 'oldest' | 'newest' = 'oldest'): Promise<boolean> => {
    const ok = newestFirst.filter(s => s.err == null)
    const known = await store.knownSignatures(ok.map(s => s.signature))
    const unseen = ok.filter(s => !known.has(s.signature))
    const todo = order === 'oldest' ? unseen.reverse() : unseen
    const take = todo.slice(0, Math.max(0, budget))
    budget -= take.length
    let missing = 0
    for (let i = 0; i < take.length; i += concurrency) {
      if (Date.now() > stopAt) {
        budget = 0
        return false
      }
      const batch = take.slice(i, i + concurrency)
      const got = await Promise.all(batch.map(s => rpc.transaction(s.signature)))
      missing += batch.filter((s, j) => got[j] == null && !(s.blockTime && now - s.blockTime * 1000 > MISSING_AFTER_MS)).length
      const txs = got.filter((t): t is RawTransaction => t != null)
      report.fetched += txs.length
      sawStart ||= txs.some(t => beganIn(t, mint))
      report.events += (await ingest(store, txs, mint, now, minutes)).events
    }
    return take.length === todo.length && missing === 0
  }

  /**
   * Whether the oldest transactions listed include the one the coin began in;
   * null while one of them can't be read. A few rather than one: some only name
   * the coin's address before it exists, and a bundled launch puts its buys in
   * the same slot, where the order of the list says little.
   */
  const reachesStart = async (newestFirst: SignatureInfo[], last: string | null): Promise<boolean | null> => {
    if (sawStart) return true
    const oldest = newestFirst.filter(s => s.err == null).map(s => s.signature).reverse()
    if (last) oldest.push(last)
    let unread = false
    for (const s of oldest.slice(0, OVERLAP)) {
      const tx = await rpc.transaction(s)
      if (tx && beganIn(tx, mint)) return true
      unread ||= !tx
    }
    return unread ? null : false
  }

  // First run: the newest signature now divides the walkers' work.
  if (meta.backfillCursor == null) {
    const newest = await rpc.signatures(mint, { limit: 1 })
    report.listed += newest.length
    if (newest.length === 0) return report
    await store.setMeta({ backfillCursor: newest[0].signature })
    meta.backfillCursor = newest[0].signature
  }

  // Forward.
  const tip = opts.prove ? await rpc.tip() : null
  const fresh: SignatureInfo[] = []
  let reached = false
  let before: string | undefined
  for (let page = 0; page < (opts.forwardPages ?? FORWARD_PAGES); page++) {
    const batch = await rpc.signatures(mint, { before, until: meta.backfillCursor, limit: PAGE, ...(tip ? { minContextSlot: tip.slot } : {}) })
    report.listed += batch.length
    fresh.push(...batch)
    if (batch.length < PAGE) {
      reached = true
      break
    }
    before = batch[batch.length - 1].signature
  }
  if (reached) {
    const all = await process(fresh)
    const settled = all ? settledRow(fresh, now) : undefined
    if (settled) await store.setMeta({ backfillCursor: settled.signature })
    report.caughtUp = all
  } else if (meta.historyDone) {
    // More than FORWARD_PAGES pages behind: move the cursor to the newest, and
    // let the history walker cover everything from there down to the old cursor.
    await process(fresh)
    await store.setMeta({ backfillCursor: fresh[0].signature, historyBefore: null, historyUntil: meta.backfillCursor, historyDone: false })
    return report
  } else {
    // Still importing history: keep the cursor, so nothing is skipped.
    await process(fresh)
  }

  // History, as many pages as the budget allows.
  let from = meta.historyBefore
  while (!report.historyDone && budget > 0 && Date.now() < stopAt) {
    const page = await rpc.signatures(mint, { before: from ?? undefined, until: meta.historyUntil ?? undefined, limit: PAGE })
    report.listed += page.length
    if (!(await process(page, 'newest'))) break
    if (page.length === PAGE) {
      from = page[PAGE - 1 - OVERLAP].signature
      await store.setMeta({ historyBefore: from })
      continue
    }
    const whole = meta.historyUntil != null || (await reachesStart(page, from))
    if (whole) {
      await store.setMeta({ historyDone: true, historyShort: false, historyBefore: null, historyUntil: null })
      report.historyDone = true
    } else if (whole === false) {
      // Go on from here if a better RPC takes over.
      await store.setMeta({ historyShort: true, historyBefore: page.at(-1)?.signature ?? from })
    }
    break
  }

  // Everything the chain had when it was listed is stored. While a gap is being filled, trades are missing
  // from its middle; during the first import only the oldest are, and no price window reaches back to those.
  const gap = !report.historyDone && meta.historyUntil != null
  if (report.caughtUp && tip && !gap) await store.noteIngested(Math.min(now, tip.at + CLOCK_SLACK_MS), tip.slot)
  return report
}
