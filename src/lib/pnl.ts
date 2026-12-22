import type { Holder } from '@/engine/types'

/** How a wallet has done on the token, in SOL, at the last trade price. For showing; the rules never read it. */
export interface Pnl {
  putIn: number
  worth: number
  sold: number
  /** What the pot has paid it. */
  paid: number
  /** worth + sold + paid - putIn. */
  net: number
  /** Net as a % of what was put in, or null if it never bought. */
  netPct: number | null
  /** Tokens came in or went out by transfer, so what they cost or fetched isn't in here. */
  partial: boolean
}

export function pnlOf(h: Holder, price: number): Pnl {
  const worth = h.balance * price
  const sold = h.soldSol ?? 0
  const paid = h.paidSol ?? 0
  const net = worth + sold + paid - h.spent
  return { putIn: h.spent, worth, sold, paid, net, netPct: h.spent > 0 ? (net / h.spent) * 100 : null, partial: h.movedOut || h.gotTransfer }
}
