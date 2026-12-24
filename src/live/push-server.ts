import 'server-only'
import { fetchSolUsd } from '@/lib/sol-price'
import { SITE_URL } from '@/lib/site'
import { liveConfig } from './config'
import { mongoClient } from './mongo'
import { LAUNCHED, LIVE_TOKEN } from './public'
import { MongoPush, sender, tellRound, type About, type PushStore } from './push'
import { roundNow, type Live } from './server'

/** Alerts, with the site's own database and coin (push.ts has the rules). */

export const ABOUT: About = { ticker: LIVE_TOKEN?.ticker ?? '', page: `/t/${LIVE_TOKEN?.slug ?? ''}` }

/** A round's news is worth nothing after it, so a phone that was off until then isn't bothered. */
const TTL_S = 15 * 60

/** Null where nobody can sign up: the demo, a practice run, or a site without a database. */
export async function openPush(): Promise<PushStore | null> {
  const config = LAUNCHED ? liveConfig() : null
  if (!config?.mongoUri) return null
  return new MongoPush((await mongoClient(config.mongoUri)).db(config.mongoDb))
}

export const sendWith = async (store: PushStore) => sender(await store.keys(), SITE_URL, TTL_S)

export async function tellNow(live: Live): Promise<void> {
  const store = await openPush()
  if (store) await tellRound(store, ABOUT, await roundNow(live), { usd: () => fetchSolUsd(), send: await sendWith(store) })
}
