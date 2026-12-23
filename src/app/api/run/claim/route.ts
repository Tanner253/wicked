import { claim, openBoard } from '@/game/board'
import { PLACES, canBePaid } from '@/game/prizes'
import { isWallet } from '@/live/parse'
import { OFF, connectionOf, isPlayer, limiter, noStore, readBody, refuse } from '../guard'

/**
 * For whoever is among this week's first three. Told only a player id, it says
 * where that player stands. With a public address too, it keeps the address
 * for that run. It never says which address there is, to anybody.
 */

const tooOften = limiter()

export async function POST(req: Request) {
  const sent = await readBody(req, 500, 'That is too long to be an address.')
  if ('no' in sent) return sent.no
  const { player, address } = sent.body
  if (tooOften(connectionOf(req), Date.now())) return refuse(429, 'That is a lot of tries. Wait a minute.')
  if (!isPlayer(player)) return refuse(400, 'That isn’t a player.')
  // An address has no check digit. That no wallet could have it is the one sign of a typo there is, and true of half of them.
  if (address !== undefined && (typeof address !== 'string' || !canBePaid(address) || !isWallet(address))) return refuse(400, 'That isn’t a wallet’s public address. Copy it from your wallet app and paste it whole.')
  try {
    const store = await openBoard()
    if (!store) return refuse(503, OFF)
    const prize = await claim(store, player, address ?? null)
    if (address !== undefined && !prize) return refuse(409, `Only the first ${PLACES} of this week can leave an address, and you aren’t among them right now.`)
    if (address !== undefined && !prize?.can) return refuse(409, 'That run can’t win a prize, so no address is kept for it.')
    return Response.json({ prize }, { headers: noStore })
  } catch {
    return refuse(503, OFF)
  }
}
