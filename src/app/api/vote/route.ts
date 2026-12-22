import { randomUUID } from 'node:crypto'
import { cookies } from 'next/headers'
import { connection } from 'next/server'
import { parseBallot } from '@/engine/ballot'
import { isAddress } from '@/live/address'
import { freshVoteView, getLive, voter, voteView } from '@/live/server'
import { ownTokens, scramble, signedBy } from '@/live/vote'
import { LIVE_TOKEN } from '@/live/public'

/**
 * The always-open vote (live/vote.ts). GET is the same for everyone and comes
 * from the CDN. POST casts a vote: a wallet's when it is signed, a visitor's
 * otherwise, and answers with the vote as it then stands.
 */

const COOKIE = 'wicked_voter'
const noStore = { 'Cache-Control': 'no-store' }
const refuse = (status: number, error: string) => Response.json({ error }, { status, headers: noStore })
const OFF = 'The vote isn’t available right now. Try again in a moment.'

export async function GET(req: Request) {
  await connection()
  if (new URL(req.url).search) return Response.json({ error: 'no query parameters' }, { status: 400, headers: { 'Cache-Control': 'public, s-maxage=3600' } })
  const live = await getLive().catch(() => null)
  if (!live) return refuse(503, OFF)
  try {
    return Response.json(await voteView(live), { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=5, stale-while-revalidate=30' } })
  } catch {
    return refuse(503, OFF)
  }
}

export async function POST(req: Request) {
  // Another site can't make a visitor's browser send this type without asking first, and it would be told no.
  if (!req.headers.get('content-type')?.startsWith('application/json')) return refuse(415, 'Send JSON.')
  const text = await req.text()
  if (text.length > 1_000) return refuse(413, 'That is too long to be a vote.')
  let body: Record<string, unknown>
  try {
    body = JSON.parse(text) ?? {}
  } catch {
    return refuse(400, 'Send JSON.')
  }
  const ballot = parseBallot(body.ballot)
  if (!ballot) return refuse(400, 'That isn’t on the ballot. Reload the page and try again.')
  const live = await getLive().catch(() => null)
  if (!live) return refuse(503, OFF)
  const { config, store } = live

  try {
    if (body.wallet !== undefined) {
      if (config.practiceRun) return refuse(400, 'Wallets vote once $WICK is live. Until then anyone can, without one.')
      const { wallet, signature, at } = body
      if (typeof wallet !== 'string' || typeof signature !== 'string' || typeof at !== 'number' || !isAddress(wallet)) return refuse(400, 'That vote is missing its signature.')
      if (!signedBy({ ballot, wallet, at, signature, mint: config.mint, ticker: LIVE_TOKEN!.ticker })) return refuse(401, 'The signature doesn’t match this vote, or it’s more than five minutes old. Sign again.')
      const holder = await voter(live, wallet)
      if (holder === 'never') return refuse(403, 'Wallets that belong to the team or the platform can’t vote.')
      // What the chain says it holds is checked while the vote stands (checkVoters), not here: asking costs more than voting does.
      const least = config.rules.minBalance
      if (!holder || ownTokens(holder) < least) return refuse(403, `That wallet holds less than ${least.toLocaleString('en-US')} $${LIVE_TOKEN!.ticker} it bought, so its vote wouldn’t weigh anything.`)
      const cast = await store.castVote({ kind: 'holder', key: wallet, ballot, at, signature })
      if (cast !== 'ok') return refuse(409, 'A later vote from this wallet is already counted.')
      return Response.json(await freshVoteView(live), { headers: noStore })
    }

    const secret = config.cronSecret ?? config.mongoUri!
    const from = scramble(req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown', secret)
    const jar = await cookies()
    const known = jar.get(COOKIE)?.value
    const id = known && /^[0-9a-f-]{36}$/.test(known) ? known : randomUUID()
    const cast = await store.castVote({ kind: 'crowd', key: id, ballot, at: Date.now(), from })
    if (cast === 'full') return refuse(429, 'Enough votes have come from your internet connection already.')
    if (cast !== 'ok') return refuse(429, 'You voted a moment ago. Wait a few seconds, then change it.')
    jar.set(COOKIE, id, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 365 * 86_400, path: '/api/vote' })
    return Response.json(await freshVoteView(live), { headers: noStore })
  } catch {
    return refuse(503, OFF)
  }
}
