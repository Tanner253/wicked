import { LOT_MS } from '@/engine/ledger'
import { twap } from '@/engine/price'
import type { Rules } from '@/engine/rules'
import { firstRoundStart } from './clock'
import { foldWallet, type StoredHolder } from './fold'
import { isProgram, type LedgerEvent } from './parse'
import { tradePoints } from './prices'
import type { LiveStore } from './store'

/**
 * Caps lots whose hold window has closed: engine/ledger.ts matureHolder, done
 * from the stored ledger. Each lot (a wallet's buys in one clock minute, timed
 * at the last of them) gets the time-weighted average of the 15-second bucket
 * prices (prices.ts) over [at, at + minHoldMinutes]. The cap is stored on every
 * buy event in the lot, so any later refold of the wallet comes out the same.
 *
 * Runs before settlement judges and before the snapshot ranks. When nothing is
 * due it costs one indexed query. Database only, never RPC.
 *
 * A cap is computed once, from the trades stored when it runs, so a lot waits
 * until the ledger is known to reach INGEST_MARGIN_MS past its window
 * (meta.ingestedUntil). Until then it counts at the price it paid. That way a
 * webhook outage or a slow poll can't freeze a cap on a spike that had
 * already been dumped.
 */

/** How far past a lot's window the ledger must reach before the lot is capped, and past 0:00 before a round settles. */
export const INGEST_MARGIN_MS = 20_000

/** Most buys capped in one run. */
const BATCH = 500
/** A history import is capped a slice at a time, so the one price query stays small. */
const MAX_SPAN_MS = 6 * 60 * 60_000

/**
 * Caps what is due at `now`, then refolds the wallets it touched, plus any of
 * `known` whose stored lots lag their events (a fold that raced a cap write).
 * Returns the refolded holders that are at least as new as the `known` copy.
 * `ingestedUntil` is meta.ingestedUntil, read from the store when not given.
 */
export async function matureLots(
  store: LiveStore,
  rules: Rules,
  now: number,
  known: readonly StoredHolder[] = [],
  ingestedUntil?: number,
): Promise<StoredHolder[]> {
  return (await matureBatch(store, rules, now, known, ingestedUntil)).holders
}

/**
 * Caps everything that is due, however many runs it takes. For settlement: a
 * lot still uncapped counts at the price it paid, so ranking with some left
 * would let a spike count. Throws rather than leave any.
 */
export async function matureAll(store: LiveStore, rules: Rules, now: number, ingestedUntil: number, maxRuns = 100): Promise<void> {
  for (let i = 0; i < maxRuns; i++) if ((await matureBatch(store, rules, now, [], ingestedUntil)).capped === 0) return
  throw new Error('too many buys are still waiting for their price caps')
}

async function matureBatch(
  store: LiveStore,
  rules: Rules,
  now: number,
  known: readonly StoredHolder[],
  ingestedUntil?: number,
): Promise<{ holders: StoredHolder[]; capped: number }> {
  const hold = rules.minHoldMinutes * 60_000
  const reached = ingestedUntil ?? (await store.meta(firstRoundStart(now, rules.roundMinutes), rules.roundMinutes)).ingestedUntil
  // A lot is due once its window has closed and the ledger reaches past it.
  const until = Math.min(now, (reached ?? 0) - INGEST_MARGIN_MS)
  const due = await store.uncappedBuys(until - hold, BATCH)
  const stale = known.filter(h => h.recent?.some(l => l.cap == null && l.at + hold <= until)).map(h => h.wallet)
  const wallets = [...new Set([...due.map(e => e.wallet), ...stale])]
  if (wallets.length === 0) return { holders: [], capped: 0 }

  const events = await store.eventsOf(wallets)
  const groups = new Map<string, LedgerEvent[]>()
  for (const e of events) {
    if (e.kind !== 'buy') continue
    const key = `${e.wallet}:${Math.floor(e.at / LOT_MS)}`
    const g = groups.get(key)
    if (g) g.push(e)
    else groups.set(key, [e])
  }
  const todo = [...groups.values()]
    .filter(g => g.some(e => e.cap == null))
    .map(g => ({ events: g, at: Math.max(...g.map(e => e.at)) }))
    .filter(lot => lot.at + hold <= until)
    .sort((a, b) => a.at - b.at)

  let capped = 0
  if (todo.length > 0) {
    const first = todo[0].at
    const batch = todo.filter(lot => lot.at - first <= MAX_SPAN_MS)
    const points = await tradePoints(store, first, batch[batch.length - 1].at + hold)
    const caps: { id: string; cap: number }[] = []
    for (const lot of batch) {
      const tokens = lot.events.reduce((s, e) => s + e.tokens, 0)
      const sol = lot.events.reduce((s, e) => s + e.sol, 0)
      // No qualifying trade priced the window: the lot counts at what it paid.
      const cap = twap(points, lot.at, lot.at + hold) ?? (tokens > 0 ? sol / tokens : 0)
      for (const e of lot.events) {
        e.cap = cap
        caps.push({ id: e.id, cap })
      }
    }
    await store.setCaps(caps)
    capped = caps.length
  }

  const byWallet = new Map(known.map(h => [h.wallet, h]))
  // A program account's buys need their caps like any other, but it never becomes a holder (ingest.ts).
  const folded = wallets.filter(w => !isProgram(w)).map(w => {
    const k = byWallet.get(w)
    return foldWallet(w, events, { lastWinRound: k?.lastWinRound ?? null, paidSol: k?.paidSol ?? 0 })
  })
  await store.saveHolders(folded)
  const holders = folded.filter(f => {
    const k = byWallet.get(f.wallet)
    return !k || f.slot > k.slot || (f.slot === k.slot && f.n >= k.n)
  })
  return { holders, capped }
}

/** `holders` with each matured holder swapped in. A wallet not in `holders` stays out until the caller reads it. */
export function withMatured(holders: readonly StoredHolder[], matured: readonly StoredHolder[]): StoredHolder[] {
  if (matured.length === 0) return [...holders]
  const by = new Map(matured.map(h => [h.wallet, h]))
  return holders.map(h => by.get(h.wallet) ?? h)
}
