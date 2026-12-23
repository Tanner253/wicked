import { connection } from 'next/server'
import { NO_STORE, answer } from '@/live/listings-http'
import { callerOf } from '@/live/listings-server'

/** What the chain says about a coin somebody wants to list, and whether it can be. */

export const maxDuration = 30

export async function GET(req: Request, { params }: RouteContext<'/api/listings/[mint]/coin'>) {
  await connection()
  const { mint } = await params
  return answer(async listings => Response.json(await listings.look(mint, callerOf(req, listings.config.base.cronSecret ?? '')), { headers: NO_STORE }))
}
