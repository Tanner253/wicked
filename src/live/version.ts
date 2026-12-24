import type { LiveMeta } from './store'

/**
 * Which version of the site may settle a round. After a deploy the host goes on
 * answering with the versions before it, for hours, when somebody asks for one,
 * and those still follow the rules and locks of their day. The scheduler only
 * ever calls the newest, so every call from it writes down which version that
 * was, and page views on any other leave the rounds alone.
 */

/** Without a call for this long the scheduler is down, and then any version may settle rather than nobody. */
const MISSED_MS = 10 * 60_000

/** This version, as the host names it. Null where there is only one, like on a developer's machine. */
export const thisVersion = (): string | null => process.env.VERCEL_DEPLOYMENT_ID?.trim() || null

export const maySettle = (meta: Pick<LiveMeta, 'version' | 'lastTickAt'>, now: number, me = thisVersion()): boolean =>
  me == null || meta.version == null || meta.version === me || now - meta.lastTickAt > MISSED_MS
