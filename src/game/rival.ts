/** A run as the last part of an address, and back again. By itself, so the start screen can read one without the game. */

export interface Shared {
  score: number
  candles: number
  streak: number
  /** The fuse at the end of each stretch, 0 to 1. The first one is the start. */
  fuse: number[]
}

const MOST = 26
const LETTERS = '0123456789abcdefghijklmnopqrstuvwxyz'

/** The run as the last part of an address: score, candles, streak, and a letter for each stretch. */
export const cardId = (s: Shared): string => `${s.score}-${s.candles}-${s.streak}-${s.fuse.slice(-MOST).map(f => LETTERS[Math.round(Math.min(1, Math.max(0, f)) * 35)]).join('')}`

/** Null for anything that isn't one. */
export function readCard(id: string): Shared | null {
  const m = /^(\d{1,8})-(\d{1,6})-(\d{1,2})-([0-9a-z]{2,26})$/.exec(id)
  if (!m) return null
  return { score: Number(m[1]), candles: Number(m[2]), streak: Number(m[3]), fuse: [...m[4]].map(c => LETTERS.indexOf(c) / 35) }
}

/** The run a link was made for, if this page was opened from one. */
export const rivalIn = (path: string): Shared | null => readCard(/^\/run\/([^/]+)/.exec(path)?.[1] ?? '')
