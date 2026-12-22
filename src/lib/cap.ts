import { splitPot } from '@/engine/payout'
import { DEFAULT_RULES, type Rules } from '@/engine/rules'

/**
 * Which winners of a settled round the loss cap held back, and by how much.
 *
 * A winner is never paid more than it is down, so its place's full share can
 * be cut. The full split comes from the pot alone; whatever the round actually
 * paid below it is what the cap held back, and that stayed in the pot.
 * Winners go by place, not by list position: a place can be left out (a wallet
 * that couldn't be checked in time keeps its place unpaid).
 */
export function capOf(potBefore: number, paid: readonly { place: number; sol: number }[], rules: Rules = DEFAULT_RULES) {
  const full = splitPot(potBefore, Math.max(0, ...paid.map(w => w.place)), rules)
  const fullFor = (w: { place: number }) => full.winners[w.place - 1] ?? 0
  const capped = paid.map(w => w.sol < fullFor(w) * 0.9995)
  const cut = paid.reduce((s, w) => s + Math.max(0, fullFor(w) - w.sol), 0)
  // The platform and burn shares shrink in step with the winners', so the winners' cut gives the whole.
  const all = full.winners.reduce((s, x) => s + x, 0)
  const heldBack = capped.some(Boolean) && all > 0 ? (full.payout * cut) / all : 0
  return { capped, heldBack, full }
}
