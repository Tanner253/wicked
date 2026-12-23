import { NO_STORE, answer, bodyOf } from '@/live/listings-http'
import { callerOf } from '@/live/listings-server'

/**
 * A holder asks for a pot for this coin: { wallet, signature, at }. The
 * signature is a free message (want-message.ts), and the chain has to show the
 * coin in that wallet. Answers how many have asked by now, never who.
 */

export const maxDuration = 30

export async function POST(req: Request, { params }: RouteContext<'/api/listings/[mint]/want'>) {
  const { mint } = await params
  return answer(async listings => Response.json(await listings.want(mint, await bodyOf(req), callerOf(req, listings.config.base.cronSecret ?? '')), { headers: NO_STORE }))
}
