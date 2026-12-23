import { payoutsTo, type PaidWallet } from '@/lib/paid-wallet'
import { MOST_PAID, toResult, type Standing } from './snapshot'
import type { LiveStore } from './store'

/**
 * Everything the pot ever paid one wallet, for its page and card. Null if it
 * never paid it. Anybody can ask about any address, so only a wallet known to
 * be paid costs a look at the rounds.
 */
export async function paidOf(store: LiveStore, s: Standing, wallet: string): Promise<PaidWallet | null> {
  const h = s.stored.get(wallet)
  const sol = h?.paidSol ?? 0
  if (!h || !(sol > 0) || s.excluded.has(wallet)) return null
  const rounds = payoutsTo(wallet, (await store.roundsPaying(wallet, MOST_PAID)).map(toResult))
  if (!rounds.length) return null
  let [place, wallets] = [1, 0]
  for (const other of s.stored.values()) {
    const got = other.paidSol ?? 0
    if (!(got > 0) || s.excluded.has(other.wallet)) continue
    wallets++
    if (got > sol) place++
  }
  return { wallet, sol, place, wallets, neverSold: !h.sold && !h.movedOut && h.balance >= s.snapshot.rules.minBalance, rounds, now: s.snapshot.serverNow }
}
