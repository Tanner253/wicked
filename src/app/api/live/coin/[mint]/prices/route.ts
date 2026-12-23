import { connection } from 'next/server'
import { answer } from '@/live/listings-http'
import { priceLife } from '@/live/price-life'

/** Every price a listed coin ever had: what /api/live/prices is for the site's own coin. */

export async function GET(req: Request, { params }: RouteContext<'/api/live/coin/[mint]/prices'>) {
  await connection()
  const { mint } = await params
  if (new URL(req.url).search) return Response.json({ error: 'no query parameters' }, { status: 400, headers: { 'Cache-Control': 'public, s-maxage=3600' } })
  return answer(async listings => {
    const live = await listings.live(mint)
    if (!live) return Response.json({ error: 'This coin isn’t listed.' }, { status: 404, headers: { 'Cache-Control': 'public, max-age=0, s-maxage=10' } })
    const [life, meta] = await Promise.all([priceLife(live.store), live.store.peekMeta()])
    if (!life) return Response.json({ error: 'no trades yet' }, { status: 404, headers: { 'Cache-Control': 'public, max-age=0, s-maxage=10' } })
    // While its history is still coming in, what is missing shows up within the minute.
    return Response.json(life, { headers: { 'Cache-Control': meta?.historyDone ? 'public, max-age=60, s-maxage=600, stale-while-revalidate=3600' : 'public, max-age=0, s-maxage=30' } })
  })
}
