import { DEMO_TOKENS, findToken, type DemoToken } from '@/demo/tokens'
import { LIVE_TOKEN } from '@/live/public'

/**
 * The tokens the site lists: the demo catalog, or only the live token once
 * NEXT_PUBLIC_TOKEN_MINT is set. Safe on the server and in the browser.
 */
export const LISTED: readonly DemoToken[] = LIVE_TOKEN ? [LIVE_TOKEN] : DEMO_TOKENS

export function findListed(slug: string): DemoToken | undefined {
  if (LIVE_TOKEN) return slug === LIVE_TOKEN.slug ? LIVE_TOKEN : undefined
  return findToken(slug)
}

/** The token the home page features. */
export const FEATURED_SLUG = LIVE_TOKEN?.slug ?? 'wick'
