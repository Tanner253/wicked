import type { LiveResult } from '@/live/snapshot'
import { sol } from './format'

/** One payout a wallet got. */
export interface PaidRound {
  round: number
  at: number
  place: number
  /** How many were paid in that round. */
  of: number
  sol: number
  drawdownPct: number
  /** The transaction it came in. */
  sig: string | null
}

/** Everything the pot ever paid one wallet. */
export interface PaidWallet {
  wallet: string
  /** In total. */
  sol: number
  /** Its rank among the paid wallets, by what they got, and how many there are. */
  place: number
  wallets: number
  /** Whether it still never sold or sent any away. */
  neverSold: boolean
  /** Newest first. */
  rounds: PaidRound[]
  now: number
}

/** The part of finished rounds that is about one wallet. */
export function payoutsTo(wallet: string, rounds: readonly LiveResult[]): PaidRound[] {
  return rounds.flatMap(r => {
    const w = r.winners.find(x => x.wallet === wallet)
    return w ? [{ round: r.round, at: r.at, place: w.place, of: r.winners.length, sol: w.sol, drawdownPct: w.drawdownPct, sig: r.sig }] : []
  })
}

/** "once", "twice", "3 times". */
export const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`)

/** How many payouts the picture has room for: the latest. */
export const STICKS = 8

/** The payouts as sticks, oldest first, each as tall as its amount next to the biggest (0 to 1). */
export function sticks(rounds: readonly PaidRound[]): { round: number; sol: number; tall: number }[] {
  const shown = rounds.slice(0, STICKS).reverse()
  const most = Math.max(...shown.map(r => r.sol))
  return shown.map(r => ({ round: r.round, sol: r.sol, tall: most > 0 ? r.sol / most : 0 }))
}

/** What to post about it. */
export function paidPost(p: PaidWallet, who: string | null, ticker: string): string {
  const n = p.rounds.length
  const amount = `${sol(p.sol)} SOL from the $${ticker} pot`
  if (!who) return n === 1 ? `Got wicked, got paid: ${amount}.` : `Got wicked ${times(n)}, got paid ${times(n)}: ${amount} so far.`
  return n === 1 ? `${who} got wicked, then got paid: ${amount}.` : `${who} got wicked ${times(n)} and got paid ${times(n)}: ${amount} so far.`
}
