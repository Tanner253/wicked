import { connection } from 'next/server'
import { getLive, handsBoard } from '@/live/server'

/** Every wallet that never sold, for the diamond hands board. The live state only carries how many there are. */

export async function GET(req: Request) {
  await connection()
  // Every viewer must share one cached copy: a query string would make its own.
  if (new URL(req.url).search) return Response.json({ error: 'no query parameters' }, { status: 400, headers: { 'Cache-Control': 'public, s-maxage=3600' } })
  try {
    const live = await getLive()
    if (!live) return Response.json({ error: 'live mode is off or has no database' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
    return Response.json(await handsBoard(live), { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=30, stale-while-revalidate=120' } })
  } catch {
    return Response.json({ error: 'board unavailable, retrying' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }
}
