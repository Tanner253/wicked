import { after, connection } from 'next/server'
import { NO_STORE, answer } from '@/live/listings-http'
import { afterView, snapshot } from '@/live/server'

/** A listed coin's state: what /api/live/state is for the site's own coin. */

export const maxDuration = 60

export async function GET(req: Request, { params }: RouteContext<'/api/live/coin/[mint]/state'>) {
  await connection()
  const { mint } = await params
  if (new URL(req.url).search) return Response.json({ error: 'no query parameters' }, { status: 400, headers: { 'Cache-Control': 'public, s-maxage=3600' } })
  return answer(async listings => {
    const live = await listings.live(mint)
    if (!live) return Response.json({ error: 'This coin isn’t listed.' }, { status: 404, headers: { 'Cache-Control': 'public, max-age=0, s-maxage=10' } })
    const [body, token] = await Promise.all([snapshot(live), listings.token(mint)]).catch(() => [null, null])
    if (!body) return Response.json({ error: 'state unavailable, retrying' }, { status: 503, headers: NO_STORE })
    after(() => afterView(live).catch(() => undefined))
    return Response.json({ ...body, token }, { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=2, stale-while-revalidate=10' } })
  })
}
