import { openBoard } from '@/game/board'
import { giveTicket, ticketSecret } from '@/game/tickets'
import { OFF, connectionOf, limiter, noStore, refuse } from '../guard'

/** Hands out a course for one run that can win a prize (game/tickets.ts). The page asks ahead of time, and plays without one when there is none. */

const tooOften = limiter()

export async function POST(req: Request) {
  const now = Date.now()
  if (tooOften(connectionOf(req), now)) return refuse(429, 'That is a lot of runs. Try again in a minute.')
  try {
    const store = await openBoard()
    if (!store) return refuse(503, OFF)
    return Response.json(giveTicket(await ticketSecret(store), now), { headers: noStore })
  } catch {
    return refuse(503, OFF)
  }
}
