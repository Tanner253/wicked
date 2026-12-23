import { supplyOf, type MarketView } from '@/data/view'
import { TOKEN_SUPPLY } from '@/demo/tokens'

export interface BurnTally {
  /** $WICK burned for good, by anybody. */
  tokens: number
  /** SOL set aside for burning $WICK, spent or not. */
  sol: number
  /** SOL's worth of $WICK burned already. Pretend in a practice run. */
  burnedSol: number
  /** How much of the next buyback is set aside already, 0 to 1, by the listing closest to one. 1 while one is on its way. */
  fuse: number
  /** Goes up with every burn. */
  mark: number
}

type Burning = Pick<MarketView, 'burnedTokens' | 'burnSpentSol' | 'burnOwedSol' | 'minBurnSol' | 'burning'>

/**
 * What every listing has done to $WICK's supply, together. A practice run buys
 * nothing, so there each full buyback's worth of SOL counts as a pretend burn.
 *
 * `wick` is $WICK's own market. Holders and the team burn some too, and all of
 * it is missing from its supply, ours included: whichever shows more is right,
 * as the supply is read a little later than our own burns are booked.
 */
export function burnTally(markets: readonly Burning[], practice: boolean, wick?: Pick<MarketView, 'supply'>): BurnTally {
  let [tokens, sol, burnedSol, fuse, pretend] = [0, 0, 0, 0, 0]
  for (const m of markets) {
    tokens += m.burnedTokens
    sol += m.burnSpentSol + m.burnOwedSol
    burnedSol += m.burnSpentSol
    if (!m.minBurnSol) continue
    // A hair over, so 0.6 SOL is three times 0.2 in floating point too.
    const full = m.burnOwedSol / m.minBurnSol + 1e-9
    if (practice) {
      pretend += Math.floor(full)
      burnedSol += Math.floor(full) * m.minBurnSol
    }
    fuse = Math.max(fuse, m.burning ? 1 : practice ? full % 1 : Math.min(1, full))
  }
  if (wick) tokens = Math.max(tokens, TOKEN_SUPPLY - supplyOf(wick))
  return { tokens, sol, burnedSol, fuse, mark: practice ? pretend : tokens }
}

/** What was seen of every listing's burns, by its page, and of what is gone from $WICK's supply. */
export interface Seen {
  listings: ReadonlyMap<string, { mark: number; sol: number }>
  /** Null until the supply has been read. */
  gone: number | null
}

/**
 * What was burned and set aside since `before`, on the same total as the
 * header's: a burn of ours is booked at once and leaves the supply too, so it
 * must not be news a second time when that is read. A listing that only just
 * turned up brings its past along, and that is no news either: listings arrive
 * a moment after $WICK, and one can be missing from an answer.
 */
export function burnedSince(before: Seen | null, listings: readonly { token: { slug: string }; market: Burning }[], practice: boolean, wick?: Pick<MarketView, 'supply'>): { mark: number; sol: number; seen: Seen } {
  const old = before?.listings ?? new Map<string, { mark: number; sol: number }>()
  const now = new Map(old)
  let sol = 0
  let [marks, marksThen] = [0, 0]
  for (const l of listings) {
    const t = burnTally([l.market], practice)
    const then = old.get(l.token.slug) ?? t
    sol += Math.max(0, t.sol - then.sol)
    // Nothing comes back from being burned: a lower number is an older answer.
    now.set(l.token.slug, { mark: Math.max(t.mark, then.mark), sol: t.sol })
  }
  for (const [slug, t] of now) {
    marks += t.mark
    marksThen += (old.get(slug) ?? t).mark
  }
  const gone = wick?.supply == null ? (before?.gone ?? null) : Math.max(before?.gone ?? 0, TOKEN_SUPPLY - wick.supply)
  const mark = Math.max(marks, gone ?? 0) - Math.max(marksThen, before?.gone ?? gone ?? 0)
  // The supply comes in whole tokens and our own burns don't, so less than one is only rounding.
  return { mark: mark >= 1 ? mark : 0, sol, seen: { listings: now, gone } }
}

/** The line under the total: how far off the next burn is. Null without one to wait for. */
export function nextBurn({ tokens, fuse }: Pick<BurnTally, 'tokens' | 'fuse'>, minSol: number | null): string | null {
  if (!minSol) return null
  if (fuse >= 1) return 'buying it back now'
  return `${tokens > 0 ? 'next' : 'first'} burn: ${(fuse * minSol).toFixed(3)} of ${minSol} SOL`
}
