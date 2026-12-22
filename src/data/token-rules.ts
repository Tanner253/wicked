import 'server-only'
import { DEFAULT_RULES, type Rules } from '@/engine/rules'
import { rulesOf, type DemoToken } from '@/demo/tokens'
import { liveConfig } from '@/live/config'
import { IS_LIVE } from '@/live/public'

/** The rules a listing runs under: TOPBLAST_LISTING for the live token, the demo listing's own settings otherwise. */
export function tokenRules(token: DemoToken): Rules {
  if (IS_LIVE) return liveConfig()?.rules ?? DEFAULT_RULES
  return rulesOf(token)
}
