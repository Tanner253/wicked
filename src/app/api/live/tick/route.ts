import { after } from 'next/server'
import { firstRoundStart } from '@/live/clock'
import { sameSecret } from '@/live/config'
import { MINT_SET } from '@/live/public'
import { tellNow } from '@/live/push-server'
import { getLive, tick } from '@/live/server'

/**
 * Called every minute by Vercel's cron (vercel.json), with `Authorization: Bearer CRON_SECRET`.
 * Catches the ledger up with the chain, pays any round that has ended, runs the
 * buyback and burn, and sends alerts to the operator and to whoever switched
 * them on (push.ts), for the site's own coin. Listings have a
 * call of their own (live/listings/tick), so none of them can hold this one up.
 * Safe to call as often as you like.
 *
 * Answers at once and works afterwards, so a scheduler with a short timeout
 * never records a payout in progress as a failure. The answer says what the
 * previous call did.
 */

/** The last call before 0:00 stays until the round is paid (`stayFor` in live/server.ts). */
export const maxDuration = 120

async function handle(req: Request) {
  // The cron also runs on the demo, where there is nothing to do and nothing is wrong.
  if (!MINT_SET) return Response.json({ ok: true, mode: 'demo' })
  const live = await getLive().catch(() => null)
  if (!live) return Response.json({ error: 'live mode is off or has no database' }, { status: 503 })
  if (!live.config.cronSecret) return Response.json({ error: 'CRON_SECRET is not set' }, { status: 503 })
  const given = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  if (!sameSecret(given, live.config.cronSecret)) return Response.json({ error: 'unauthorized' }, { status: 401 })
  const minutes = live.config.rules.roundMinutes
  const meta = await live.store.meta(firstRoundStart(Date.now(), minutes), minutes)
  after(async () => {
    // Who is about to be paid hears of it next to the work on the round, not after it. Nothing about an alert can hold a payout up.
    await Promise.allSettled([tick(live), tellNow(live)])
    // The last call before 0:00 has paid the round by now.
    await tellNow(live).catch(() => undefined)
  })
  return Response.json(
    { ok: true, previous: meta.lastTickAt ? { at: new Date(meta.lastTickAt).toISOString(), notes: meta.lastTickNotes ?? [] } : null },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

export const GET = handle
export const POST = handle
