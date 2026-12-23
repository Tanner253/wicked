import { NO_STORE, answer, bodyOf } from '@/live/listings-http'
import { callerOf } from '@/live/listings-server'

/**
 * Lists a coin, or changes the settings of one whose rounds haven't started:
 * { mint, settings, team, signedAt, signer, signature }. The signature is a
 * free message (listing-message.ts) by the wallet that controls the coin's
 * creator fees. No key is ever asked for, and none is ever answered.
 */

export const maxDuration = 30

export async function POST(req: Request) {
  return answer(async listings => Response.json(await listings.create(await bodyOf(req), callerOf(req, listings.config.base.cronSecret ?? '')), { headers: NO_STORE }))
}
