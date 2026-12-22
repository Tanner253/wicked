import { connection } from 'next/server'
import { findListed } from '@/data/tokens'
import { demoReceipt } from '@/demo/rounds'
import { IS_LIVE } from '@/live/public'
import { liveReceipt } from '@/live/server'

/**
 * A round's receipt, byte for byte as it was fingerprinted: hash this text and
 * compare it with the memo of the round's payout transaction.
 */
export async function GET(_req: Request, { params }: RouteContext<'/t/[slug]/payouts/[round]/receipt'>) {
  await connection()
  const { slug, round } = await params
  const token = findListed(slug)
  const n = Number(round)
  const text = !token ? null : IS_LIVE ? await liveReceipt(n).catch(() => null) : ((await demoReceipt(slug, n))?.text ?? null)
  // A round still being settled has no receipt yet, so a miss is only kept for a moment.
  if (text == null) return Response.json({ error: 'no receipt for this round' }, { status: 404, headers: { 'Cache-Control': 'public, max-age=0, s-maxage=5' } })
  return new Response(text, { headers: { 'content-type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=0, s-maxage=86400' } })
}
