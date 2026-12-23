import { connection } from 'next/server'
import { getListings } from '@/live/listings-server'
import { getLive, problems } from '@/live/server'

/**
 * For an uptime monitor: 200 while payouts can run, 503 with the reasons when
 * something urgent is wrong. Point one at it, because the minute tick sends the
 * alerts and can't report its own silence. Reads the database only, and shows
 * nothing secret.
 */

export async function GET(req: Request) {
  await connection()
  // Every viewer must share one cached copy: a query string would make its own, and each one costs database reads.
  if (new URL(req.url).search) return Response.json({ error: 'no query parameters' }, { status: 400, headers: { 'Cache-Control': 'public, s-maxage=3600' } })
  const headers = { 'Cache-Control': 'public, max-age=0, s-maxage=15' }
  const live = await getLive().catch(() => null)
  if (!live) return Response.json({ ok: false, problems: [{ id: 'database', urgent: true, text: 'Live mode is off, or its database is unreachable.' }] }, { status: 503, headers })
  const found = await problems(live).catch(() => [{ id: 'database', urgent: true, text: 'The database did not answer.' }])
  const listings = await getListings().then(l => l?.problems() ?? []).catch(() => [{ id: 'listings:down', urgent: true, text: 'Listings can’t be read.' }])
  // What stops every listing counts here. One listing's own trouble is shown, and alerted on, but is not an outage.
  const ok = ![...found, ...listings.filter(p => p.id.startsWith('listings:'))].some(p => p.urgent)
  return Response.json({ ok, problems: [...found, ...listings] }, { status: ok ? 200 : 503, headers })
}
