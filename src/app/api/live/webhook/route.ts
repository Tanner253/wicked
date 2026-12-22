import { after } from 'next/server'
import { sameSecret } from '@/live/config'
import { ingest } from '@/live/ingest'
import type { RawTransaction } from '@/live/parse'
import { getLive, settleIfDue } from '@/live/server'

/**
 * Helius "raw" webhook for the token's mint. Set its auth header to
 * HELIUS_WEBHOOK_SECRET. Every delivery is stored at most once, so Helius
 * retrying a delivery is harmless.
 */

export const maxDuration = 60

const looksLikeTx = (t: unknown): t is RawTransaction => {
  const tx = t as RawTransaction | null
  return !!tx && !!tx.meta && Array.isArray(tx.transaction?.signatures) && Array.isArray(tx.transaction?.message?.accountKeys) && typeof tx.slot === 'number'
}

export async function POST(req: Request) {
  const live = await getLive().catch(() => null)
  if (!live) return Response.json({ error: 'live mode is off or has no database' }, { status: 503 })
  const given = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  if (!sameSecret(given, live.config.webhookSecret)) return Response.json({ error: 'unauthorized' }, { status: 401 })

  const body: unknown = await req.json().catch(() => null)
  const txs = (Array.isArray(body) ? body : [body]).filter(looksLikeTx)
  const result = await ingest(live.store, txs, live.config.mint, Date.now(), live.config.rules.roundMinutes)
  // A trade right after 0:00 is often the first thing to arrive: pay the round now.
  after(() => settleIfDue(live).catch(() => undefined))
  return Response.json(result)
}
