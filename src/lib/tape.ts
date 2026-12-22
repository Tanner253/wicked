interface Trade {
  sol: number
}

const FULL_SOL = 5

/** A trade's candle on the tape, in px. By square root, so a small one still shows next to a big one. */
export const candleHeight = (sol: number) => Math.round(6 + 50 * Math.sqrt(Math.min(1, Math.max(0, sol) / FULL_SOL)))

/** Which of the trades, newest first, carry their amount: the largest first, `apart` places from the next label. */
export function labelledTrades(trades: readonly Trade[], apart: number, most: number): Set<number> {
  const out: number[] = []
  const bySize = trades.map((_, i) => i).sort((a, b) => trades[b].sol - trades[a].sol)
  // The newest has the man standing on it.
  for (const i of bySize) if (out.length < most && i >= apart && out.every(o => Math.abs(o - i) >= apart)) out.push(i)
  return new Set(out)
}
