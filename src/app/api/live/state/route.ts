import { after, connection } from 'next/server'
import { afterView, getLive, snapshot } from '@/live/server'

/**
 * The live token's state, polled by every page. The CDN answers repeat
 * requests for two seconds, so the database sees about one read per region
 * every two seconds however many people are watching.
 */

export const maxDuration = 60

export async function GET(req: Request) {
  await connection()
  // Every viewer must share one cached copy: a query string would make its own.
  if (new URL(req.url).search) return Response.json({ error: 'no query parameters' }, { status: 400, headers: { 'Cache-Control': 'public, s-maxage=3600' } })
  const live = await getLive().catch(() => null)
  if (!live) return Response.json({ error: 'live mode is off or has no database' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  try {
    const body = await snapshot(live)
    after(() => afterView(live).catch(() => undefined))
    return Response.json(body, { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=2, stale-while-revalidate=10' } })
  } catch {
    return Response.json({ error: 'state unavailable, retrying' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }
}
