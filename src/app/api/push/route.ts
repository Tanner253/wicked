import { connection } from 'next/server'
import { isAddress } from '@/live/address'
import { greet, helloMessage } from '@/live/push'
import { ABOUT, openPush, sendWith } from '@/live/push-server'
import { readSubscription } from '@/live/web-push'
import { connectionOf, limiter, noStore, readBody, refuse } from '../run/guard'

/**
 * Alerts on and off (live/push.ts). GET gives the key a browser signs up with.
 * POST signs it up, or changes the wallet it follows. DELETE forgets it. The
 * address a browser sends is known to nobody else, so having it is the
 * permission to change or delete what is kept under it.
 */

const LONGEST = 2_000
const OFF = 'Alerts aren’t available right now.'
const tooOften = limiter()

export async function GET(req: Request) {
  await connection()
  if (new URL(req.url).search) return Response.json({ error: 'no query parameters' }, { status: 400, headers: { 'Cache-Control': 'public, s-maxage=3600' } })
  try {
    const store = await openPush()
    if (!store) return refuse(503, OFF)
    return Response.json({ key: (await store.keys()).publicKey }, { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=300, stale-while-revalidate=3600' } })
  } catch {
    return refuse(503, OFF)
  }
}

export async function POST(req: Request) {
  const sent = await readBody(req, LONGEST, 'That is too long.')
  if ('no' in sent) return sent.no
  const { wallet } = sent.body
  const to = readSubscription(sent.body)
  if (!to || !(wallet === null || (typeof wallet === 'string' && isAddress(wallet)))) return refuse(400, 'That isn’t something alerts can be sent to.')
  const now = Date.now()
  const from = connectionOf(req)
  if (tooOften(from, now)) return refuse(429, 'That is a lot of tries. Wait a minute.')
  try {
    const store = await openPush()
    if (!store) return refuse(503, OFF)
    // Only a browser that took a message is kept.
    if (!(await store.has(to.endpoint)) && !(await greet(await sendWith(store), to, helloMessage(ABOUT, wallet)))) return refuse(422, 'Your browser’s message service didn’t take the test message. Try again in a minute.')
    const kept = await store.put({ ...to, wallet }, from, now)
    if (kept === 'many') return refuse(429, 'Alerts are already on in enough browsers on your internet connection.')
    if (kept === 'full') return refuse(503, 'There is no room for more alerts right now.')
    return Response.json({ ok: true }, { headers: noStore })
  } catch {
    return refuse(503, OFF)
  }
}

export async function DELETE(req: Request) {
  const sent = await readBody(req, LONGEST, 'That is too long.')
  if ('no' in sent) return sent.no
  if (typeof sent.body.endpoint !== 'string') return refuse(400, 'Say which.')
  if (tooOften(connectionOf(req), Date.now())) return refuse(429, 'That is a lot of tries. Wait a minute.')
  try {
    await (await openPush())?.drop(sent.body.endpoint)
    return Response.json({ ok: true }, { headers: noStore })
  } catch {
    return refuse(503, OFF)
  }
}
