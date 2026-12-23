import { connection } from 'next/server'
import { priceLife } from '@/live/price-life'
import { getLive } from '@/live/server'

/**
 * Every price the coin ever had, for its chart. The live state carries only the
 * last six hours, so this may be an hour old and still leave no gap.
 */

export async function GET(req: Request) {
  await connection()
  // Every viewer must share one cached copy: a query string would make its own.
  if (new URL(req.url).search) return Response.json({ error: 'no query parameters' }, { status: 400, headers: { 'Cache-Control': 'public, s-maxage=3600' } })
  try {
    const live = await getLive()
    if (!live) return Response.json({ error: 'live mode is off or has no database' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
    const life = await priceLife(live.store)
    if (!life) return Response.json({ error: 'no trades yet' }, { status: 404, headers: { 'Cache-Control': 'public, max-age=0, s-maxage=10' } })
    return Response.json(life, { headers: { 'Cache-Control': 'public, max-age=60, s-maxage=600, stale-while-revalidate=3600' } })
  } catch {
    return Response.json({ error: 'prices unavailable, retrying' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }
}
