import { connection } from 'next/server'
import { answer } from '@/live/listings-http'

/** Every running listing at a glance, for the lists. One shared copy, a few seconds old. */

export const maxDuration = 30

export async function GET(req: Request) {
  await connection()
  if (new URL(req.url).search) return Response.json({ error: 'no query parameters' }, { status: 400, headers: { 'Cache-Control': 'public, s-maxage=3600' } })
  return answer(async listings => Response.json({ listings: await listings.catalog() }, { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=10, stale-while-revalidate=60' } }))
}
