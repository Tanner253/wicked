import { connection } from 'next/server'
import { fetchSolUsd } from '@/lib/sol-price'

/**
 * The dollar price of SOL, for the SOL/USD switch. The CDN keeps one answer for
 * a minute and serves the last one while it gets the next, so the feeds see
 * about one request a minute however many people are looking.
 */
export async function GET(req: Request) {
  await connection()
  if (new URL(req.url).search) return Response.json({ error: 'no query parameters' }, { status: 400, headers: { 'Cache-Control': 'public, s-maxage=3600' } })
  const usd = await fetchSolUsd()
  if (usd == null) return Response.json({ error: 'no price right now' }, { status: 503, headers: { 'Cache-Control': 'public, max-age=0, s-maxage=10' } })
  return Response.json({ usd, at: Date.now() }, { headers: { 'Cache-Control': 'public, max-age=60, s-maxage=60, stale-while-revalidate=600' } })
}
