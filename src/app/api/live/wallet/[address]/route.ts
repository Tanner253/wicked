import { connection } from 'next/server'
import { isAddress } from '@/live/address'
import { getLive, lookUp } from '@/live/server'

/** Where one wallet stands, for the board's search. The board itself only carries the deepest holders. */

export async function GET(req: Request, { params }: RouteContext<'/api/live/wallet/[address]'>) {
  await connection()
  const { address } = await params
  // Both answers can never change, so the CDN keeps them.
  const forGood = { 'Cache-Control': 'public, s-maxage=86400' }
  if (new URL(req.url).search) return Response.json({ error: 'no query parameters' }, { status: 400, headers: forGood })
  if (!isAddress(address)) return Response.json({ error: 'not a Solana address' }, { status: 400, headers: forGood })
  const noStore = { 'Cache-Control': 'no-store' }
  const live = await getLive().catch(() => null)
  if (!live) return Response.json({ error: 'live mode is off or has no database' }, { status: 503, headers: noStore })
  try {
    return Response.json(await lookUp(live, address), { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=5' } })
  } catch {
    return Response.json({ error: 'lookup unavailable, retrying' }, { status: 503, headers: noStore })
  }
}
