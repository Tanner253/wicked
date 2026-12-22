import { judge, DEFAULT_RULES, type Rules, type Verdict } from './rules'
import type { Holder, RoundContext } from './types'

export interface Ranked {
  holder: Holder
  verdict: Verdict
  /** 1-based place among eligible wallets, or null if not eligible. */
  place: number | null
}

/**
 * Eligible wallets first, deepest drawdown first; ties go to the bigger loss.
 * Everyone else follows in the same order so the board still reads top-down.
 *
 * Every holder shares one price, so "deepest drawdown" is the same as
 * "highest average buy". The order only changes when someone trades.
 */
export function rank(holders: Iterable<Holder>, ctx: RoundContext, rules: Rules = DEFAULT_RULES): Ranked[] {
  const rows = [...holders]
    .filter(h => h.balance > 0 || h.bought > 0)
    .map(holder => ({ holder, verdict: judge(holder, ctx, rules), place: null as number | null }))

  rows.sort((a, b) => {
    if (a.verdict.eligible !== b.verdict.eligible) return a.verdict.eligible ? -1 : 1
    const da = a.verdict.drawdownPct ?? Number.POSITIVE_INFINITY
    const db = b.verdict.drawdownPct ?? Number.POSITIVE_INFINITY
    if (da !== db) return da - db
    return b.verdict.lossSol - a.verdict.lossSol
  })

  let place = 0
  for (const row of rows) if (row.verdict.eligible) row.place = ++place
  return rows
}

export function winners(ranked: Ranked[], rules: Rules = DEFAULT_RULES): Ranked[] {
  return ranked.filter(r => r.verdict.eligible).slice(0, rules.shares.length)
}
