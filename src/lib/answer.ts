import { PERMANENT_FAILS, type CheckId, type Rules, type Verdict } from '@/engine/rules'
import type { Holder } from '@/engine/types'
import { clock, depth } from './format'

export interface Answer {
  /** The short answer to "do I qualify?". */
  word: 'Yes' | 'Not yet' | 'Not now' | 'No'
  /** `in`: paid at 0:00 if the price stays. `line`: meets every rule, but isn't near enough the front. `wait`: something can change. `out`: nothing can. */
  tone: 'in' | 'line' | 'wait' | 'out'
  text: string
}

/** Why the round would pay nobody, whoever is in line: payouts are switched off, or paused until a new all-time high, or the pot is still too small to send. */
export type Holds = 'off' | 'high' | 'small' | null

/**
 * Where a wallet stands, said to its owner. Null if there is nothing to judge.
 * `gets` is what its place would pay, already written out, and `cap` writes a
 * price out as a market cap.
 */
export function answerFor(o: { holder: Holder; verdict: Verdict; place: number | null; gets: string | null; holds?: Holds; rules: Rules; practice: boolean; cap: (price: number) => string }): Answer {
  const { holder: h, verdict: v, place, gets, holds = null, rules, practice, cap } = o
  const winners = rules.shares.length
  if (v.eligible) {
    if (place != null && place <= winners) {
      const text =
        holds === 'high'
          ? `You’re #${place} in line, but payouts are paused until a new all-time high. This round rolls over.`
          : holds === 'small'
          ? `You’re #${place} in line, but the pot is still filling${rules.minPotSol > 0 ? `: it pays once it holds ${rules.minPotSol} SOL` : ''}. This round would roll over.`
          : holds === 'off'
            ? `You’re #${place} in line${gets ? `: ${gets} would be yours if payouts were switched on` : ''}.`
            : `You’re #${place} in line${gets ? `: ${gets} ${practice ? 'would be yours' : 'is yours'} at 0:00 if the price stays here` : ''}.`
      return { word: 'Yes', tone: 'in', text }
    }
    const first = winners === 1 ? 'only the first' : `the first ${winners}`
    return { word: 'Yes', tone: 'line', text: `You meet every rule and are ${place != null ? `#${place} in line` : 'further back in line'}. The pot pays ${first}, the ones furthest below their average buy.` }
  }
  const failed = v.checks.find(c => !c.ok)!.id
  const paid = (h.paidSol ?? 0) > 0
  const now = v.entry != null && v.drawdownPct != null ? v.entry * (1 + v.drawdownPct / 100) : null
  const away = v.qualifyAt && now && now > v.qualifyAt ? `, ${depth((1 - v.qualifyAt / now) * 100)} under where it is now` : ''
  const from = v.qualifyAt ? ` You’d qualify at a market cap of ${cap(v.qualifyAt)} or lower${away}.` : ''
  const never = v.qualifyAt === 0 && !paid ? `Your counted buys come to no more than the ${rules.minLossSol} SOL you’d have to be down, so they can’t qualify.` : null
  const text: Record<CheckId, string> = {
    bought: h.gotTransfer ? 'This wallet was sent its tokens. Only tokens it bought itself count.' : 'This wallet hasn’t bought any.',
    neverSold: 'This wallet sold, which rules it out on this token for good.',
    neverMoved: 'This wallet sent tokens away, which rules it out on this token for good.',
    balance: `It holds ${Math.floor(h.balance).toLocaleString('en-US')} tokens, and the smallest bag that can be paid is ${rules.minBalance.toLocaleString('en-US')}.`,
    held: `${clock(v.holdMinutesLeft * 60_000)} left to hold.`,
    inLoss: v.drawdownPct == null ? 'Your buys are too new to count.' : never ?? `You’re ${v.drawdownPct > 0 ? `up ${depth(v.drawdownPct)}` : 'about even'}. The pot pays wallets below their average buy.${from}`,
    lossSize:
      never ??
      (paid
        ? `You’ve ${practice ? 'been counted as paid' : 'been paid'} back ${v.lossSol < 0.0005 ? `all you’re down. You’d have to be down another ${rules.minLossSol} SOL` : `nearly all you’re down: ${v.lossSol.toFixed(3)} SOL is left, and it takes ${rules.minLossSol}`} to be paid again.${from}`
        : `You’re down ${v.lossSol.toFixed(3)} SOL, and it takes at least ${rules.minLossSol}.${from}`),
    cooldown: `You ${practice ? 'would have won' : 'won'} last round, so you sit this one out. You’re back in line for the next.`,
  }
  if (PERMANENT_FAILS.has(failed)) return { word: 'No', tone: 'out', text: text[failed] }
  return { word: failed === 'held' || failed === 'cooldown' ? 'Not yet' : 'Not now', tone: 'wait', text: text[failed] }
}
