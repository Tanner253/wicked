import { connection } from 'next/server'
import { openBoard } from '@/game/board'
import { winners } from '@/game/winners'
import { boardConfig, sameSecret } from '@/live/config'
import { OFF, noStore, refuse } from '../guard'

/**
 * For the site's owner, with `Authorization: Bearer CRON_SECRET`: the best
 * runs of last week and this one that can win, their addresses, and the runs
 * themselves. One without a good ticket isn't here, wherever it stands on the
 * board. It only lists. Whether anybody wins something is for people to
 * decide, and nothing here can pay them.
 */
export async function GET(req: Request) {
  await connection()
  const secret = boardConfig()?.cronSecret
  if (!secret) return refuse(503, 'CRON_SECRET is not set')
  const given = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  if (!sameSecret(given, secret)) return refuse(401, 'unauthorized')
  try {
    const store = await openBoard()
    if (!store) return refuse(503, OFF)
    return Response.json(await winners(store), { headers: noStore })
  } catch {
    return refuse(503, OFF)
  }
}
