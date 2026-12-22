import type { SignatureInfo } from './backfill'
import type { RawTransaction } from './parse'

/** What came back for a run of listed rows. */
export interface Fetched {
  /** By signature. One the RPC can't show yet is missing. */
  found: Map<string, RawTransaction>
  /** How many rows from the front were asked for before the time was up. */
  tried: number
}

/**
 * Fetches rows one by one, several at a time. They are started in order and
 * whatever was started is finished, so when time runs out everything up to
 * `tried` has been asked for and nothing after it. A row the RPC refuses ends
 * the run the same way, at that row: what came before it is kept, because a
 * rate limit halfway shouldn't cost the whole lot. If nothing came before it,
 * the refusal is thrown.
 */
export async function fetchEach(rows: readonly SignatureInfo[], get: (signature: string) => Promise<RawTransaction | null>, concurrency: number, stopAt: number): Promise<Fetched> {
  const found = new Map<string, RawTransaction>()
  let next = 0
  let refusedAt = Number.POSITIVE_INFINITY
  let refusal: unknown
  await Promise.all(
    Array.from({ length: Math.min(concurrency, rows.length) }, async () => {
      while (next < Math.min(rows.length, refusedAt) && Date.now() < stopAt) {
        const i = next++
        try {
          const tx = await get(rows[i].signature)
          if (tx) found.set(rows[i].signature, tx)
        } catch (err) {
          if (i < refusedAt) [refusedAt, refusal] = [i, err]
        }
      }
    }),
  )
  if (refusedAt === 0) throw refusal
  return { found, tried: Math.min(next, refusedAt) }
}
