import type { Holder, RoundContext } from './types'

/** The rules of a round. */
export interface Rules {
  /** Minutes between payouts. */
  roundMinutes: number
  /** Minimum token balance to qualify. */
  minBalance: number
  /**
   * Minutes a wallet must have held since its first market buy. A later buy
   * also counts toward the average buy and the loss only once it is this old,
   * and at no more than the average price over these minutes after it.
   */
  minHoldMinutes: number
  /**
   * A wallet must be down at least this many SOL on its counted buys, beyond
   * what it was already paid, so dust bags can't farm a quiet pot.
   */
  minLossSol: number
  /** The closing price is the time-weighted average over this many minutes before 0:00, so a last-second dump can't set it. */
  closeWindowMinutes: number
  /** Share of the payout for 1st, 2nd, 3rd… Sums to 1. */
  shares: number[]
  /** SOL the pot must hold before it pays. Until then it rolls over, whoever is in line, so it grows into one worth winning. 0: any pot pays. */
  minPotSol: number
  /** % of the pot paid out each round; the rest seeds the next one. */
  payoutPct: number
  /** % of each payout, on every listing, that buys $WICK and burns it. */
  burnPct: number
  /** % of each payout, on every listing, that goes to the platform in SOL. */
  platformPct: number
  /** % of every creator fee set aside, before it reaches the pot, to buy $WICK and burn it. Only $WICK's own fees: 0 on other listings. */
  feeBurnPct: number
}

export const DEFAULT_RULES: Rules = {
  roundMinutes: 15,
  minBalance: 1_000,
  minHoldMinutes: 15,
  minLossSol: 0.05,
  closeWindowMinutes: 5,
  shares: [0.6, 0.25, 0.15],
  minPotSol: 0,
  payoutPct: 99,
  burnPct: 8,
  platformPct: 4,
  feeBurnPct: 0,
}

export type CheckId =
  | 'balance'
  | 'bought'
  | 'neverSold'
  | 'neverMoved'
  | 'held'
  | 'inLoss'
  | 'lossSize'
  | 'cooldown'

export interface Check {
  id: CheckId
  ok: boolean
  /** The rule, in plain words. */
  rule: string
  /** How this wallet stands against it right now. */
  status: string
}

export interface Verdict {
  eligible: boolean
  /** Short reason for the first rule that fails, for a status chip. */
  blocker: string | null
  /** Every rule, in the order a holder would fix them. */
  checks: Check[]
  /**
   * The counted average buy, SOL per token: over buys at least
   * `minHoldMinutes` old, each at the lower of what it paid and the average
   * price over the `minHoldMinutes` after it. Null with no matured buys.
   */
  entry: number | null
  /** What those same matured buys actually paid per token, for showing next to `entry`. */
  paidEntry: number | null
  /** % change from entry to the price; negative means underwater. */
  drawdownPct: number | null
  /** SOL lost on the counted buys still held, if underwater, before anything already paid. */
  countedLossSol: number
  /**
   * The loss not yet paid: countedLossSol minus every payout this wallet has
   * had (Holder.paidSol), never below 0. Rule 7 needs it to be at least
   * minLossSol, a payout never exceeds it, and ranking breaks ties on it.
   */
  lossSol: number
  /** Minutes still to hold, if the hold rule is the problem. */
  holdMinutesLeft: number
  /**
   * The highest price, SOL per token, at which this wallet is down enough to
   * qualify: what it already was paid counted, every other rule aside. 0 if its
   * counted buys are too small to ever be down that much, null with none counted.
   */
  qualifyAt: number | null
}

/** Rules a holder can never recover from in this wallet. */
/** A wallet with no buys yet can still buy, so only a sale or a send is for good. */
export const PERMANENT_FAILS: ReadonlySet<CheckId> = new Set(['neverSold', 'neverMoved'])

/**
 * Average SOL paid per token over every market buy, fresh or not, before caps.
 * For display only: the rules use the counted average (see countedBuys), which
 * is `verdict.entry`.
 */
export function entryPrice(h: Holder): number | null {
  return h.bought > 0 ? h.spent / h.bought : null
}

const minutes = (ms: number) => ms / 60_000

/**
 * The buys the rules count at `now`, and the SOL they count for.
 *
 * - A buy (lot) counts once it is `minHoldMinutes` old. A newer one, or one
 *   after `now` (settlement can see those), adds to the balance only: a big buy
 *   just before 0:00 can't deepen a loss.
 * - It counts at the lower of what it paid and its cap, the average price over
 *   the `minHoldMinutes` after it: a spike that was dumped straight away counts
 *   at the price that lasted. A matured lot without a cap is capped with
 *   `ctx.twap` when there is one; otherwise it counts at the price it paid.
 * - Lots already pruned count as they were capped (`capCutSol`). A holder
 *   without `recent` counts every buy, at the price paid.
 */
export function countedBuys(
  h: Holder,
  now: number,
  rules: Rules = DEFAULT_RULES,
  twapOf?: RoundContext['twap'],
): { bought: number; spent: number; paid: number } {
  const hold = rules.minHoldMinutes * 60_000
  let freshTokens = 0
  let freshSol = 0
  let cut = h.capCutSol ?? 0
  for (const lot of h.recent ?? []) {
    if (lot.at > now - hold) {
      freshTokens += lot.tokens
      freshSol += lot.sol
      continue
    }
    const cap = lot.cap ?? twapOf?.(lot.at, lot.at + hold) ?? null
    if (cap != null) cut += Math.max(0, lot.sol - lot.tokens * cap)
  }
  if (freshTokens === 0 && freshSol === 0 && cut === 0) return { bought: h.bought, spent: h.spent, paid: h.spent }
  const bought = h.bought - freshTokens
  // Every buy is fresh (or only float residue is left): nothing has matured.
  if (!(bought > h.bought * 1e-9)) return { bought: 0, spent: 0, paid: 0 }
  const paid = Math.max(0, h.spent - freshSol)
  return { bought, spent: Math.max(0, paid - cut), paid }
}

export function judge(h: Holder, ctx: RoundContext, rules: Rules = DEFAULT_RULES): Verdict {
  const counted = countedBuys(h, ctx.now, rules, ctx.twap)
  const entry = counted.bought > 0 ? counted.spent / counted.bought : null
  const paidEntry = counted.bought > 0 ? counted.paid / counted.bought : null
  const drawdownPct = entry && ctx.price > 0 ? ((ctx.price - entry) / entry) * 100 : null
  // Only counted tokens the wallet bought itself: tokens it was sent, or just bought, can't deepen its loss.
  const countedLossSol = entry && ctx.price < entry ? (entry - ctx.price) * Math.min(h.balance, counted.bought) : 0
  // Over its life a wallet is never paid more than it is down: what it was paid comes off.
  const paidSol = Math.max(0, h.paidSol ?? 0)
  const lossSol = Math.max(0, countedLossSol - paidSol)
  const paidNote = paidSol > 0 ? ` (${fmtSol(paidSol).replace(/ SOL$/, '')} already paid)` : ''
  // How far the caps pulled the average below what was paid, in %, when they did.
  const trimmedPct = entry && paidEntry && entry < paidEntry * 0.9995 ? (1 - entry / paidEntry) * 100 : 0
  const heldMin = h.firstBuyAt == null ? 0 : minutes(ctx.now - h.firstBuyAt)
  const holdMinutesLeft = h.firstBuyAt == null ? rules.minHoldMinutes : Math.max(0, rules.minHoldMinutes - heldMin)
  const minLoss = rules.minLossSol
  const countedTokens = Math.min(h.balance, counted.bought)
  const qualifyAt = entry && countedTokens > 0 ? Math.max(0, entry - (minLoss + paidSol) / countedTokens) : null
  const onCooldown = h.lastWinRound != null && h.lastWinRound >= ctx.round - 1

  const checks: Check[] = [
    {
      id: 'bought',
      ok: h.bought > 0,
      rule: 'Bought on the market',
      status: h.bought > 0 ? `Spent ${fmtSol(h.spent)}` : h.gotTransfer ? 'Only received tokens from another wallet' : 'No buys yet',
    },
    {
      id: 'neverSold',
      ok: !h.sold,
      rule: 'Never sold',
      status: h.sold ? 'Sold, so this wallet is out for good' : 'No sells',
    },
    {
      id: 'neverMoved',
      ok: !h.movedOut,
      rule: 'Never sent tokens to another wallet',
      status: h.movedOut ? 'Sent tokens away, so this wallet is out for good' : 'No transfers out',
    },
    {
      id: 'balance',
      ok: h.balance >= rules.minBalance,
      rule: `Hold at least ${rules.minBalance.toLocaleString('en-US')} tokens`,
      status: `Holds ${Math.floor(h.balance).toLocaleString('en-US')}`,
    },
    {
      id: 'held',
      ok: h.firstBuyAt != null && holdMinutesLeft <= 0,
      rule: `Held ${rules.minHoldMinutes} min since first buy (newer buys count after ${rules.minHoldMinutes} min)`,
      status:
        h.firstBuyAt == null
          ? 'Clock starts at the first buy'
          : holdMinutesLeft <= 0
            ? `Held ${Math.floor(heldMin)} min`
            : `${Math.ceil(holdMinutesLeft)} min to go`,
    },
    {
      id: 'inLoss',
      ok: drawdownPct != null && drawdownPct < 0,
      rule: 'Price is below your counted average buy',
      status:
        drawdownPct == null
          ? 'No average buy yet'
          : `${drawdownPct < 0 ? 'Down' : 'Up'} ${Math.abs(drawdownPct).toFixed(1)}%` +
            (trimmedPct > 0 ? ` · counted avg ${trimmedPct.toFixed(0)}% under paid` : ''),
    },
    {
      id: 'lossSize',
      ok: lossSol > 0 && lossSol >= minLoss,
      rule: `Down at least ${rules.minLossSol} SOL, after what it was already paid`,
      status:
        countedLossSol > 0
          ? `Down ${fmtSol(countedLossSol)}${paidNote}, needs ${fmtSol(minLoss)}`
          : `Needs to be down ${fmtSol(minLoss + paidSol)}${paidNote}`,
    },
    {
      id: 'cooldown',
      ok: !onCooldown,
      rule: "Didn't win the last round",
      status: onCooldown ? `Won round ${h.lastWinRound}, so sits this round out` : 'Free to win',
    },
  ]

  const failed = checks.find(c => !c.ok)
  return {
    eligible: !failed,
    blocker: failed ? (failed.id === 'lossSize' && paidSol > 0 && countedLossSol >= minLoss ? 'Loss already paid' : BLOCKER[failed.id](holdMinutesLeft)) : null,
    checks,
    entry,
    paidEntry,
    drawdownPct,
    countedLossSol,
    lossSol,
    holdMinutesLeft,
    qualifyAt,
  }
}

const BLOCKER: Record<CheckId, (holdLeft: number) => string> = {
  bought: () => 'No market buy',
  neverSold: () => 'Sold',
  neverMoved: () => 'Moved tokens out',
  balance: () => 'Holds too little',
  held: left => `${Math.ceil(left)} min to go`,
  inLoss: () => 'In profit',
  lossSize: () => 'Loss too small',
  cooldown: () => 'Won last round',
}

export function fmtSol(sol: number): string {
  if (sol === 0) return '0 SOL'
  if (sol < 0.001) return 'under 0.001 SOL'
  if (sol < 1) return `${sol.toFixed(3)} SOL`
  return `${sol.toFixed(2)} SOL`
}
