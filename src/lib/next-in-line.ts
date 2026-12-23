import type { Ranked } from '@/engine/ranking'

/** What a lower price at 0:00 would change by itself. */
const PRICE_ALONE: ReadonlySet<string> = new Set(['inLoss', 'lossSize'])

export interface Next {
  wallet: string
  /** From this price down, SOL per token, it is in line. */
  at: number
  /** How far under the price now that is, in %. 0 once the price is there: the closing average still has to follow. */
  away: number
}

/** The wallets only the price keeps out of line, the one a dip reaches first in front. */
export function nextInLine(ranked: readonly Ranked[], price: number): Next[] {
  if (!(price > 0)) return []
  return ranked
    .filter(r => r.holder.balance > 0 && !r.verdict.eligible && r.verdict.qualifyAt && r.verdict.checks.every(c => c.ok || PRICE_ALONE.has(c.id)))
    .map(r => ({ wallet: r.holder.wallet, at: r.verdict.qualifyAt!, away: Math.max(0, (1 - r.verdict.qualifyAt! / price) * 100) }))
    .sort((a, b) => b.at - a.at)
}
