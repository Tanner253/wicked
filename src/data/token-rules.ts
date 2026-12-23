import 'server-only'
import { cacheLife } from 'next/cache'
import { DEFAULT_RULES, type Rules } from '@/engine/rules'
import { rulesOf, type DemoToken } from '@/demo/tokens'
import { liveConfig } from '@/live/config'
import { IS_LIVE, LIVE_TOKEN } from '@/live/public'
import { votedRules } from '@/live/server'

/** The rules a listing runs under: TOPBLAST_LISTING for the live token, the listing's own settings otherwise. */
export function tokenRules(token: DemoToken): Rules {
  if (LIVE_TOKEN && token.slug === LIVE_TOKEN.slug) return liveConfig()?.rules ?? DEFAULT_RULES
  return rulesOf(token)
}

/**
 * The rules the live pot runs under right now, votes included, for the pages
 * that quote them. The listing's own in the demo, before the first round, and
 * whenever the database doesn't answer: a page never waits long for this.
 */
export async function rulesInForce(): Promise<Rules> {
  'use cache'
  cacheLife('minutes')
  const own = LIVE_TOKEN ? tokenRules(LIVE_TOKEN) : DEFAULT_RULES
  if (!IS_LIVE) return own
  const late = new Promise<null>(resolve => setTimeout(resolve, 4_000, null))
  return (await Promise.race([votedRules().catch(() => null), late])) ?? own
}

/** The same for one token's page. Only the site's own coin has a vote: another project's keeps the settings it signed. */
export const rulesToday = async (token: DemoToken): Promise<Rules> => (LIVE_TOKEN && token.slug === LIVE_TOKEN.slug ? rulesInForce() : tokenRules(token))
