import { prizeBoard, type Kept, type Store } from './board'
import { SHOWN, WEEK_MS, weekOf } from './entries'
import { unpack } from './tape'
import { DT } from './tune'

/**
 * The best runs of last week and this one that can win, with everything known
 * about them, for the people who decide about a prize (api/run/winners). The
 * first three are who it is about, the rest are there to compare them with. It
 * lists, and that is all it does. Server only: addresses and tapes go nowhere else.
 */

/** Simple signs of a robot. People press at all sorts of moments; a program tends to find a rhythm, or is quicker than a finger. */
export interface Signs {
  /** How often a key went down. */
  keys: number
  /** Between one press and the next, in milliseconds. */
  shortestMs: number | null
  commonestMs: number | null
  /** How many of the gaps were exactly that long. */
  commonestTimes: number
}

const PRESS = 0b10101

export function signsOf(keys: string): Signs | null {
  const pairs = unpack(keys)
  if (!pairs) return null
  const times = new Map<number, number>()
  let [presses, since] = [0, 0]
  for (let i = 0; i < pairs.length; i += 2) {
    since += pairs[i]
    if (!(pairs[i + 1] & PRESS)) continue
    if (presses++) times.set(since, (times.get(since) ?? 0) + 1)
    since = 0
  }
  const [gap, n] = [...times].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0] ?? [null, 0]
  const ms = (steps: number | null) => (steps === null ? null : Math.round(steps * DT * 1000))
  return { keys: presses, shortestMs: ms(times.size ? Math.min(...times.keys()) : null), commonestMs: ms(gap), commonestTimes: n }
}

const listed = ({ name, score, candles, streak, at, from, proof, address }: Kept, i: number) => ({
  place: i + 1,
  name,
  score,
  candles,
  streak,
  at: new Date(at).toISOString(),
  address: address ?? null,
  // Two with the same one played over the same internet connection.
  connection: from.slice(0, 8),
  // A lot of minutes here is time to practise the course, or to play it in slow motion.
  waitedSeconds: proof?.waited ?? null,
  run: proof ? { rules: proof.rules, seed: proof.seed, lesson: proof.lesson, keys: proof.keys } : null,
  signs: proof ? signsOf(proof.keys) : null,
})

export async function winners(store: Store, now = Date.now()) {
  const top = async (at: number) => ({ week: weekOf(at), top: (await store.best(prizeBoard(at), SHOWN)).map(listed) })
  const [last, current] = await Promise.all([top(now - WEEK_MS), top(now)])
  return { lastWeek: last, thisWeek: current }
}
