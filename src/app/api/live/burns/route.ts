import { connection } from 'next/server'
import { everyBurn } from '@/live/early-burns'
import { getLive } from '@/live/server'

/** Every buyback that was burned, newest first, with both of its transactions. The live state only carries their total. */

/** Far more than there are. If there ever were more, the oldest would be left out. */
const MOST = 500

export async function GET(req: Request) {
  await connection()
  // Every viewer must share one cached copy: a query string would make its own.
  if (new URL(req.url).search) return Response.json({ error: 'no query parameters' }, { status: 400, headers: { 'Cache-Control': 'public, s-maxage=3600' } })
  try {
    const live = await getLive()
    if (!live) return Response.json({ error: 'live mode is off or has no database' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
    const recorded = await live.store.burns(MOST)
    return Response.json({ burns: everyBurn(live.config.mint, recorded), all: recorded.length < MOST }, { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=30, stale-while-revalidate=300' } })
  } catch {
    return Response.json({ error: 'burns unavailable, retrying' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }
}
