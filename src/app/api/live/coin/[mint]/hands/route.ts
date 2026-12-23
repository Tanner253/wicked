import { connection } from 'next/server'
import { answer } from '@/live/listings-http'
import { handsBoard } from '@/live/server'

/** Every wallet that never sold a listed coin: what /api/live/hands is for the site's own coin. */

export async function GET(req: Request, { params }: RouteContext<'/api/live/coin/[mint]/hands'>) {
  await connection()
  const { mint } = await params
  if (new URL(req.url).search) return Response.json({ error: 'no query parameters' }, { status: 400, headers: { 'Cache-Control': 'public, s-maxage=3600' } })
  return answer(async listings => {
    const live = await listings.live(mint)
    if (!live) return Response.json({ error: 'This coin isn’t listed.' }, { status: 404, headers: { 'Cache-Control': 'public, max-age=0, s-maxage=10' } })
    return Response.json(await handsBoard(live), { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=30, stale-while-revalidate=120' } })
  })
}
