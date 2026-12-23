import { connection } from 'next/server'
import { answer } from '@/live/listings-http'
import { MOST_PAID, toResult } from '@/live/snapshot'

/** Every round of a listed coin that paid somebody: what /api/live/payouts is for the site's own coin. */

export async function GET(req: Request, { params }: RouteContext<'/api/live/coin/[mint]/payouts'>) {
  await connection()
  const { mint } = await params
  if (new URL(req.url).search) return Response.json({ error: 'no query parameters' }, { status: 400, headers: { 'Cache-Control': 'public, s-maxage=3600' } })
  return answer(async listings => {
    const live = await listings.live(mint)
    if (!live) return Response.json({ error: 'This coin isn’t listed.' }, { status: 404, headers: { 'Cache-Control': 'public, max-age=0, s-maxage=10' } })
    const rounds = (await live.store.paidRounds(MOST_PAID)).map(toResult)
    return Response.json({ rounds, all: rounds.length < MOST_PAID }, { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=600' } })
  })
}
