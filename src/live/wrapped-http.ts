import { connection } from 'next/server'
import { isAddress } from './address'
import { LAUNCHED, LIVE_TOKEN } from './public'
import { getLive, wrapped } from './server'

/** Answers for Wicked Wrapped: the coin's year alone, or with one wallet's in it. */
export async function answerWrapped(req: Request, address: string | null): Promise<Response> {
  await connection()
  // Neither can ever change, so the CDN keeps them.
  const forGood = { 'Cache-Control': 'public, s-maxage=86400' }
  if (new URL(req.url).search) return Response.json({ error: 'no query parameters' }, { status: 400, headers: forGood })
  if (address != null && !isAddress(address)) return Response.json({ error: 'not a Solana address' }, { status: 400, headers: forGood })
  const noStore = { 'Cache-Control': 'no-store' }
  try {
    const live = LAUNCHED && LIVE_TOKEN ? await getLive() : null
    if (!live) return Response.json({ error: 'live mode is off or has no database' }, { status: 503, headers: noStore })
    const year = await wrapped(live, LIVE_TOKEN!.ticker, address)
    if (!year) return Response.json({ error: 'no trades yet' }, { status: 404, headers: { 'Cache-Control': 'public, max-age=0, s-maxage=10' } })
    return Response.json(year, { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=300' } })
  } catch {
    return Response.json({ error: 'not worked out, try again' }, { status: 503, headers: noStore })
  }
}
