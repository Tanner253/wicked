import { connection } from 'next/server'
import { isAddress } from '@/live/address'
import { answer } from '@/live/listings-http'
import { lookUp } from '@/live/server'

/** Where one wallet stands in a listed coin's line: what /api/live/wallet is for the site's own coin. */

export async function GET(req: Request, { params }: RouteContext<'/api/live/coin/[mint]/wallet/[address]'>) {
  await connection()
  const { mint, address } = await params
  // Both answers can never change, so the CDN keeps them.
  const forGood = { 'Cache-Control': 'public, s-maxage=86400' }
  if (new URL(req.url).search) return Response.json({ error: 'no query parameters' }, { status: 400, headers: forGood })
  if (!isAddress(address)) return Response.json({ error: 'not a Solana address' }, { status: 400, headers: forGood })
  return answer(async listings => {
    const live = await listings.live(mint)
    if (!live) return Response.json({ error: 'This coin isn’t listed.' }, { status: 404, headers: { 'Cache-Control': 'public, max-age=0, s-maxage=10' } })
    return Response.json(await lookUp(live, address), { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=5' } })
  })
}
