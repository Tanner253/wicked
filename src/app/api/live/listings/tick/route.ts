import { after } from 'next/server'
import { sameSecret } from '@/live/config'
import { NO_STORE } from '@/live/listings-http'
import { getListings } from '@/live/listings-server'

/**
 * The minute of every listing, called by Vercel's cron like /api/live/tick and
 * with the same secret. A call of its own, so other projects' coins have their
 * own 60 seconds and can't use up those of the site's coin. Safe to call as
 * often as you like. Its answer says what the previous one did.
 */

export const maxDuration = 60

async function handle(req: Request) {
  const listings = await getListings().catch(() => undefined)
  // The demo has no listings, and neither has a site without a database: nothing is wrong.
  if (listings === null) return Response.json({ ok: true, listings: 'none here' })
  if (!listings) return Response.json({ error: 'the database did not answer' }, { status: 503 })
  const { cronSecret } = listings.config.base
  if (!cronSecret) return Response.json({ error: 'CRON_SECRET is not set' }, { status: 503 })
  if (!sameSecret(req.headers.get('authorization')?.replace(/^Bearer\s+/i, ''), cronSecret)) return Response.json({ error: 'unauthorized' }, { status: 401 })
  const last = await listings.lastTick()
  after(() => listings.tick().catch(() => undefined))
  return Response.json({ ok: true, previous: last }, { headers: NO_STORE })
}

export const GET = handle
export const POST = handle
