import { NO_STORE, answer, bodyOf } from '@/live/listings-http'
import { callerOf } from '@/live/listings-server'

/**
 * The burn that lists this coin, for a wallet to look at and sign: { from } is
 * that wallet's address. Nothing is sent from here. Everything that could still
 * refuse the listing is asked first, because a burn can't be undone.
 */

export const maxDuration = 30

export async function POST(req: Request, { params }: RouteContext<'/api/listings/[mint]/burn/transaction'>) {
  const { mint } = await params
  return answer(async listings => {
    const { from } = await bodyOf(req)
    return Response.json(await listings.burnTx(mint, from, callerOf(req, listings.config.base.cronSecret ?? '')), { headers: NO_STORE })
  })
}
