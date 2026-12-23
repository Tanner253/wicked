import { connection } from 'next/server'
import { claim, enter, openBoard, readBoard } from '@/game/board'
import { cleanName, whyNot } from '@/game/names'
import { weekOf } from '@/game/entries'
import { pack, replay, unpack } from '@/game/tape'
import { checkTicket, nameOfRun, ticketSecret, waitedFor } from '@/game/tickets'
import { RULES } from '@/game/tune'
import { OFF, connectionOf, isPlayer, limiter, noStore, readBody, refuse } from './guard'

/**
 * John Wicked's leaderboard. GET is the same for everyone and comes from the
 * CDN. POST takes a name and the tape of a run, plays the run again and puts
 * down what it really scored: what the browser says it scored isn't asked.
 */

/** A tape of the longest run there could be is a good deal shorter. */
const LONGEST = 60_000

/** Playing a run again takes real work, so nobody gets to ask for it all day. */
const tooOften = limiter()

export async function GET(req: Request) {
  await connection()
  if (new URL(req.url).search) return Response.json({ error: 'no query parameters' }, { status: 400, headers: { 'Cache-Control': 'public, s-maxage=3600' } })
  try {
    const store = await openBoard()
    if (!store) return refuse(503, OFF)
    return Response.json(await readBoard(store), { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=10, stale-while-revalidate=60' } })
  } catch {
    return refuse(503, OFF)
  }
}

export async function POST(req: Request) {
  const sent = await readBody(req, LONGEST, 'That is too long to be a run.')
  if ('no' in sent) return sent.no
  const { player, seed, lesson, keys, rules, ticket } = sent.body
  const name = cleanName(sent.body.name)
  if (!name) return refuse(400, whyNot(sent.body.name) ?? 'Pick another name.')
  if (!isPlayer(player) || typeof keys !== 'string' || !Number.isInteger(seed) || (seed as number) < 0 || (seed as number) >= 2 ** 31 || typeof lesson !== 'boolean') return refuse(400, 'That isn’t a run.')
  if (rules !== RULES) return refuse(409, 'The game has changed since. Reload the page for the new one.')

  const now = Date.now()
  const from = connectionOf(req)
  if (tooOften(from, now)) return refuse(429, 'That is a lot of runs. Try again in a minute.')
  const pressed = unpack(keys)
  const course = { rules, seed: seed as number, lesson }
  const run = pressed && replay({ ...course, keys: pressed })
  if (!run) return refuse(422, 'That run doesn’t add up, so it isn’t on the board.')
  // Packed again, because the same run can also be written down with a lot of empty digits.
  const tape = pack(pressed)
  try {
    const store = await openBoard()
    if (!store) return refuse(503, OFF)
    const word = ticket == null ? 'none' : await checkTicket(store, await ticketSecret(store), ticket, { seed: course.seed, seconds: run.t, by: nameOfRun(player, lesson, tape) }, now)
    const proof = word === 'held' ? { ...course, keys: tape, waited: waitedFor(ticket as string, run.t, now) } : undefined
    const place = await enter(store, player, { name, score: Math.round(run.score), candles: run.candles, streak: run.best, at: now }, from, proof)
    if (!place) return refuse(429, 'Enough names have come from your internet connection this week.')
    const prize = await claim(store, player, null, now)
    // The page has to know which of its runs can win, and in which week this one was counted: its own clock may be wrong.
    return Response.json({ place, prize, held: word === 'held', of: weekOf(now), board: await readBoard(store, now) }, { headers: noStore })
  } catch {
    return refuse(503, OFF)
  }
}
