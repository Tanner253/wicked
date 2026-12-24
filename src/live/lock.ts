import { PRICE_BUCKET_MS, PRICE_MIN_SOL } from './prices'
import type { LiveMeta, LiveStore } from './store'

/**
 * $WICK's payouts are paused until it sets a new all-time high: its price has
 * to go above `above` (SOL per token), the highest it was before December 24.
 * Everything else carries on: fees are claimed, gifts join the pot, buybacks
 * burn, and every round is worked out and leaves a receipt. Once the price has
 * been above it, payouts are on for good, dips included.
 *
 * It names the coin, so no other coin's payouts can ever be paused by it.
 */
export const PAYOUT_LOCK = { mint: '7n6ZLMw5reZoFkhsjxVd5pjEw3d23EYpsZ7DTxCApump', above: 4.1079e-7 }

/** Trades looked back over. Every minute looks, so this only matters after an outage. */
const LOOK_BACK_MS = 60 * 60_000

type Books = Pick<LiveMeta, 'unlocked'>

/** Whether payouts are still paused for a round that ended at `at`, or now. */
export const isLocked = (above: number | null | undefined, meta: Books, at = Infinity): boolean =>
  above != null && !(meta.unlocked?.above === above && meta.unlocked.at <= at)

/**
 * Keeps versions of the site from before the lock away from the pot. The host
 * goes on answering with the last version for hours when somebody asks for it,
 * and one that never heard of the lock would pay a full pot. Every version so
 * far refuses to settle when the round length in the books isn't its own, so
 * the length is written below zero, which only versions from this one on read
 * as the same length. Not while a vote is about to change it.
 */
export async function sealBooks(store: LiveStore, above: number | null | undefined, meta: Pick<LiveMeta, 'roundMinutes' | 'voteNext'>, roundMinutes: number): Promise<string | null> {
  if (above == null || meta.voteNext || (meta.roundMinutes ?? 0) < 0) return null
  await store.setMeta({ roundMinutes: -roundMinutes })
  return 'books sealed: older versions of the site can no longer pay'
}

/**
 * Looks for the trade that sets the new high, and writes down when it was. The
 * prices are the ones the chart draws: only trades in the coin's own pool count,
 * summed over 15 seconds, so a speck of a trade can't make a high.
 */
export async function openLock(store: LiveStore, above: number | null | undefined, meta: Books, now: number): Promise<{ meta: Books; note: string | null }> {
  if (above == null || !isLocked(above, meta)) return { meta, note: null }
  const high = (await store.tradeBuckets(now - LOOK_BACK_MS, now, PRICE_BUCKET_MS, PRICE_MIN_SOL)).find(p => p.price > above)
  if (!high) return { meta, note: null }
  const unlocked = { above, at: high.at }
  await store.setMeta({ unlocked })
  return { meta: { unlocked }, note: `a new all-time high (${high.price} SOL): payouts are on again` }
}
