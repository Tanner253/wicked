/** What the browser remembers between visits. Private windows may refuse: the game goes on without. */

const KEY = 'wicked-bag-runner'

export interface Saved {
  best: number
  candles: number
  runs: number
  muted: boolean
  /** Only once somebody has put themselves on the leaderboard. */
  name: string
  /** The name that is offered to somebody who hasn't: made up once, or the last one of theirs that will do. */
  draft: string
  player: string
  /** The best run sent so far, and in which week. `ticketed` is the best of those that can win a prize. */
  sent: { week: string; score: number; ticketed?: number } | null
  /** John was put away: he doesn't come to the corner of the page until he is asked back. */
  away: boolean
}
const NEW: Saved = { best: 0, candles: 0, runs: 0, muted: false, name: '', draft: '', player: '', sent: null, away: false }

/** What a browser that keeps nothing was asked to keep. It holds for this visit. */
let held: Partial<Saved> = {}

export function saved(): Saved {
  let kept: Partial<Saved> = {}
  try {
    kept = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>
  } catch {}
  return { ...NEW, ...kept, ...held }
}
export function save(change: Partial<Saved>) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...saved(), ...change }))
    held = {}
  } catch {
    held = { ...held, ...change }
  }
}
