import { splitPot, tooSmall } from '@/engine/payout'
import { recheck, type Receipt } from '@/engine/receipt'
import { judge } from '@/engine/rules'
import type { RoundResult } from '@/data/view'

/**
 * How a round would have ended with a full pot: who was in line at 0:00, and
 * what each place gets from the smallest pot that pays. For rounds that rolled
 * over only because the pot wasn't full yet. Nothing was sent, so nothing here
 * may ever look like a payout.
 *
 * Worked out from the round's own receipt, so it is the line settlement found,
 * not the one the page guessed at a moment before.
 */
export interface PracticeFinish {
  round: number
  /** What the pot held, and what it has to hold before it pays: the amounts are for that one. */
  pot: number
  needs: number
  places: { wallet: string; place: number; sol: number; drawdownPct: number }[]
  /** Passed every rule, but came after the last place. */
  behind: number
  /** As far down as those in line, and out by a single rule. Deepest first. */
  missed: { wallet: string; drawdownPct: number; why: string }[]
}

/** Whether a round ended with wallets in line and a pot that couldn't pay them yet. */
export const isPractice = (r: Pick<RoundResult, 'small' | 'winners' | 'practice' | 'receipt' | 'status'>): boolean =>
  r.small != null && r.small.inLine > 0 && r.winners.length === 0 && !r.practice && !!r.receipt && r.status === 'rollover'

/** Null when the pot was full, nobody was in line, payouts were off, or the receipt doesn't add up. */
export function practiceFinish(r: Receipt): PracticeFinish | null {
  const needs = Math.max(r.minPot, r.rules.minPotSol)
  if (r.practice || r.winners.length > 0 || r.line.length === 0 || r.pot >= needs) return null
  if (recheck(r).some(c => !c.ok)) return null

  const ctx = { price: r.price, pot: r.pot, now: r.endsAt, round: r.round }
  const why = (reason: string) => new Set(r.dropped.filter(d => d.why === reason).map(d => d.wallet))
  // As settlement does it: an address that can't be sent SOL loses its place, one that couldn't be checked keeps it and gets nothing.
  const [blocked, unchecked] = [why('blocked'), why('unchecked')]
  const front = r.line.filter(h => !blocked.has(h.wallet)).slice(0, r.rules.shares.length).map(h => ({ wallet: h.wallet, v: judge(h, ctx, r.rules) }))
  const { winners } = splitPot(needs, front.length, r.rules, front.map(x => (unchecked.has(x.wallet) ? 0 : x.v.lossSol)))
  const places = front.map((x, i) => ({ wallet: x.wallet, place: i + 1, sol: winners[i], drawdownPct: x.v.drawdownPct ?? 0 })).filter(p => !unchecked.has(p.wallet))
  if (places.length === 0 || tooSmall(needs, places.map(p => p.sol), needs)) return null

  const missed = r.passedOver.flatMap(h => {
    const v = judge(h, ctx, r.rules)
    const failed = v.checks.filter(c => !c.ok)
    return failed.length === 1 ? [{ wallet: h.wallet, drawdownPct: v.drawdownPct ?? 0, why: failed[0].status }] : []
  })
  return { round: r.round, pot: r.pot, needs, places, behind: Math.max(0, r.eligible - blocked.size - front.length), missed }
}
