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

/** The line under the total: how far off the next burn is. Null without one to wait for. */
export function nextBurn({ tokens, fuse }: Pick<BurnTally, 'tokens' | 'fuse'>, minSol: number | null): string | null {
  if (!minSol) return null
  if (fuse >= 1) return 'buying it back now'
  return `${tokens > 0 ? 'next' : 'first'} burn: ${(fuse * minSol).toFixed(3)} of ${minSol} SOL`
}
