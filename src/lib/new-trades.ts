interface Trade {
  id: string
  sol: number
}

/** The trades that weren't in the last answer, newest first like the list itself. None on the first look: nothing just happened. */
export function newTrades<T extends Trade>(seen: ReadonlySet<string> | null, trades: readonly T[]): T[] {
  return seen ? trades.filter(t => !seen.has(t.id)) : []
}

const BIG_SOL = 0.2

/** Worth stopping for: not small, and among the largest tenth of the latest trades. */
export function isBig(trade: Trade, trades: readonly Trade[]): boolean {
  return trade.sol >= BIG_SOL && trades.filter(t => t.sol > trade.sol).length < Math.max(1, trades.length / 10)
}
