import { boardConfig } from '@/live/config'
import { scramble } from '@/live/vote'

/** What the leaderboard's routes have in common: how they say no, and who may ask how often. */

export const noStore = { 'Cache-Control': 'no-store' }
export const refuse = (status: number, error: string) => Response.json({ error }, { status, headers: noStore })
export const OFF = 'The leaderboard isn’t available right now.'

export const isPlayer = (id: unknown): id is string => typeof id === 'string' && /^[0-9a-f-]{36}$/.test(id)

/** What was sent, or how to refuse it. */
export async function readBody(req: Request, longest: number, tooLong: string): Promise<{ body: Record<string, unknown> } | { no: Response }> {
  // Another site can't make a visitor's browser send this type without asking first, and it would be told no.
  if (!req.headers.get('content-type')?.startsWith('application/json')) return { no: refuse(415, 'Send JSON.') }
  const text = await req.text()
  if (text.length > longest) return { no: refuse(413, tooLong) }
  try {
    return { body: JSON.parse(text) ?? {} }
  } catch {
    return { no: refuse(400, 'Send JSON.') }
  }
}

/**
 * An internet connection, scrambled so that it can't be read back. Vercel
 * writes this header itself and drops what the visitor put there. On another
 * host the proxy in front has to do the same, or the limits here are for show.
 */
export const connectionOf = (req: Request) => scramble(req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown', `run ${boardConfig()?.cronSecret ?? ''}`)

const A_MINUTE = 15

/** Says when a connection has asked too often: 15 times in a minute. Each server counts for itself. */
export function limiter() {
  const asked = new Map<string, number[]>()
  return (from: string, now: number): boolean => {
    if (asked.size > 5_000) asked.clear()
    const lately = (asked.get(from) ?? []).filter(at => now - at < 60_000)
    // The last few are all it takes to know. Keeping every one would make a flood slower and slower to count.
    asked.set(from, [...lately, now].slice(-A_MINUTE))
    return lately.length >= A_MINUTE
  }
}
