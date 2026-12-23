import { createHash, createHmac, randomBytes, randomInt } from 'node:crypto'
import { sameSecret } from '@/live/config'
import type { Store } from './board'

/**
 * Courses from the server, for runs that can win a prize. A browser that picks
 * its own course could look for an easy one all night. So the server hands one
 * out with a ticket, signed so that nobody can write their own, and good for
 * one run, soon. Server only.
 *
 * What it can't stop: practising the course for the few minutes a ticket
 * lasts, and robots. winners.ts shows what people need to judge that.
 */

/** What became of a run's ticket. Only with 'held' can the run win. It goes on the board either way. */
export type TicketWord = 'held' | 'none' | 'forged' | 'used' | 'fast' | 'old'

/** How much longer than the run itself it may take: waiting for the start, pausing, typing a name. */
const SPARE_S = 20 * 60
/** Two servers' clocks are never quite the same. */
const CLOCKS_S = 1
/** Which tickets are used is remembered for longer than any of them could be good. */
const KEPT_MS = 2 * 60 * 60_000

const SHAPE = /^(\d{1,10})\.(\d{13})\.([\w-]{16})\.([\w-]{43})$/

const g = globalThis as unknown as { __runSecret?: Promise<string> }
/**
 * What tickets are signed with: made up once and kept with the board. Not
 * CRON_SECRET, because everybody can get a ticket, and with one in hand they
 * could try out secrets at home until the signature fits.
 */
export const ticketSecret = (store: Pick<Store, 'secret'>): Promise<string> =>
  (g.__runSecret ??= store.secret().catch(err => {
    g.__runSecret = undefined
    throw err
  }))

const sign = (secret: string, text: string) => createHmac('sha256', secret).update(`run ticket:${text}`).digest('base64url')

export function giveTicket(secret: string, now = Date.now()): { seed: number; ticket: string } {
  const seed = randomInt(2 ** 31)
  const text = `${seed}.${now}.${randomBytes(12).toString('base64url')}`
  return { seed, ticket: `${text}.${sign(secret, text)}` }
}

/** The same run sent twice, after a lost connection, is still one run. */
export const nameOfRun = (player: string, lesson: boolean, keys: string): string => `${player}:${createHash('sha256').update(`${lesson} ${keys}`).digest('base64url')}`

/** `seconds` is what the run lasted when the server played it again, `by` is nameOfRun. */
export async function checkTicket(store: Pick<Store, 'use'>, secret: string, ticket: unknown, run: { seed: number; seconds: number; by: string }, now = Date.now()): Promise<TicketWord> {
  if (ticket == null) return 'none'
  const [, seed, at, id, mac] = (typeof ticket === 'string' && SHAPE.exec(ticket)) || []
  if (!mac || !sameSecret(mac, sign(secret, `${seed}.${at}.${id}`)) || Number(seed) !== run.seed) return 'forged'
  const spare = (now - Number(at)) / 1000 - run.seconds
  if (spare < -CLOCKS_S) return 'fast'
  if (spare > SPARE_S) return 'old'
  return (await store.use(id, run.by, new Date(now + KEPT_MS))) ? 'held' : 'used'
}

/** Seconds from handing out a good ticket to getting its run back, less the run itself. Practising the course and playing it in slow motion both take some. */
export const waitedFor = (ticket: string, seconds: number, now: number): number => Math.max(0, Math.round((now - Number(ticket.split('.')[1])) / 1000 - seconds))
