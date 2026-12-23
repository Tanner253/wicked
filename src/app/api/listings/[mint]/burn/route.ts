import { NO_STORE, answer, bodyOf } from '@/live/listings-http'
import { callerOf } from '@/live/listings-server'

/**
 * Counts a burn of $WICK for this coin: { signature }, the transaction's own or
 * a link that has it. Anybody may send one, because only what the chain says
 * about it matters. 202 while the transaction isn't final.
 */

export const maxDuration = 30

export async function POST(req: Request, { params }: RouteContext<'/api/listings/[mint]/burn'>) {
  const { mint } = await params
  return answer(async listings => {
    const { signature } = await bodyOf(req)
    const counted = await listings.credit(mint, signature, callerOf(req, listings.config.base.cronSecret ?? ''))
    return counted ? Response.json(counted, { headers: NO_STORE }) : Response.json({ pending: true }, { status: 202, headers: NO_STORE })
  })
}
