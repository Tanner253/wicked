import { connection } from 'next/server'
import { answer } from '@/live/listings-http'

/** A listing's page asks this every few seconds while it waits. It also looks at the chain, at most every eight seconds per coin. */

export const maxDuration = 30

export async function GET(req: Request, { params }: RouteContext<'/api/listings/[mint]'>) {
  await connection()
  const { mint } = await params
  // Every viewer must share one cached copy: a query string would make its own.
  if (new URL(req.url).search) return Response.json({ error: 'no query parameters' }, { status: 400, headers: { 'Cache-Control': 'public, s-maxage=3600' } })
  return answer(async listings => {
    const listing = await listings.status(mint)
    const headers = { 'Cache-Control': 'public, max-age=0, s-maxage=3' }
    return listing ? Response.json(listing, { headers }) : Response.json({ error: 'This coin isn’t listed.' }, { status: 404, headers })
  })
}
