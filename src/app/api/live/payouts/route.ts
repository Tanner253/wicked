import { connection } from 'next/server'
import { getLive } from '@/live/server'
import { toResult } from '@/live/snapshot'

/**
 * Every round that paid somebody, newest first. The live state holds only the
 * latest rounds, and when those all roll over the payouts would drop out of
 * sight. A round that was paid never changes, so the CDN may keep this a while.
 */

/** Far more than there are. If there ever were more, the oldest would be left out. */
const MOST = 300

export async function GET(req: Request) {
  await connection()
  // Every viewer must share one cached copy: a query string would make its own.
  if (new URL(req.url).search) return Response.json({ error: 'no query parameters' }, { status: 400, headers: { 'Cache-Control': 'public, s-maxage=3600' } })
  try {
    const live = await getLive()
    if (!live) return Response.json({ error: 'live mode is off or has no database' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
    const rounds = (await live.store.paidRounds(MOST)).map(toResult)
    return Response.json({ rounds, all: rounds.length < MOST }, { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=600' } })
  } catch {
    return Response.json({ error: 'payouts unavailable, retrying' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }
}
