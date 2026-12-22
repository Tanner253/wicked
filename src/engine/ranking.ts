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

/** One holder as 0:00 will see it: `ctx` is now, with the price the round closes at if the price stays. */
export function judgeAtZero(h: Holder, ctx: RoundContext, endsAt: number, rules: Rules = DEFAULT_RULES): Verdict {
  const then = judge(h, { ...ctx, now: endsAt }, rules)
  // A hold that won't be over by 0:00 counts down to its own end, not to what is left of it at 0:00.
  return then.checks.some(c => c.id === 'held' && !c.ok) ? judge(h, ctx, rules) : then
}

/**
 * The line as it will be at 0:00 if nobody trades again: every hold run on to
 * then, and the price the round would close at. Ranked at the average of the
 * minutes just gone instead, a fast dip would show nobody in line until the
 * average caught up. For showing only: settlement ranks what really happened.
 */
export function rankAtZero(holders: Iterable<Holder>, ctx: RoundContext, endsAt: number, rules: Rules = DEFAULT_RULES): Ranked[] {
  return rank(holders, { ...ctx, now: endsAt }, rules).map(r => (r.verdict.eligible ? r : { ...r, verdict: judgeAtZero(r.holder, ctx, endsAt, rules) }))
}

export function winners(ranked: Ranked[], rules: Rules = DEFAULT_RULES): Ranked[] {
  return ranked.filter(r => r.verdict.eligible).slice(0, rules.shares.length)
}
