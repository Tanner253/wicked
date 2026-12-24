import { settledRounds, type MarketView, type RoundResult } from '@/data/view'
import { winners } from '@/engine/ranking'
import { stillNeeds } from '@/lib/pot-fill'
import { isPractice } from '@/lib/practice-finish'
import { roundMs } from '@/live/clock'

/**
 * What the end of a round shows over the page, on every page of the live site:
 * its last minute, the check on who gets paid, and how it ended. Worked out
 * from the live feed as it is, so it asks the server for nothing extra.
 */
export type RoundView =
  | { kind: 'last'; round: number; secs: number; pot: number; needs: number | null; inLine: readonly string[]; more: number }
  | { kind: 'check'; round: number; sig: string | null }
  | { kind: 'nobody'; result: RoundResult; before: number | null }
  /** `full` fills the screen; otherwise it is a strip along the bottom. */
  | { kind: 'paid'; result: RoundResult; full: boolean }

export interface RoundMemory {
  /** Rounds settled when the page opened. Those are history: they play no scene. */
  from: number | null
  /** The newest result that came in while watching, and when it did. */
  seen: { round: number; at: number; full: boolean } | null
  /** What the visitor closed: `band:5`, `full:5` or `strip:5`. */
  closed: Set<string>
}

export const newMemory = (): RoundMemory => ({ from: null, seen: null, closed: new Set() })

export const LAST_MS = 60_000
/** The scene slides away just before this: `rs-leave` in round-show.css starts 0.3 s earlier. Change both. */
export const FULL_MS = 10_000
export const STRIP_MS = 70_000
export const NOBODY_MS = 14_000
/** The same with a practice finish to read: who a full pot would have paid. */
export const FINISH_MS = 28_000
/** A result this old is news no more. */
const FRESH_MS = 3 * 60_000
/** A payout found this late (the tab was in the background) gets the strip, not the whole screen. */
const LATE_MS = 60_000
const CHECK_MS = 6 * 60_000

type Market = Pick<MarketView, 'now' | 'round' | 'msLeft' | 'rules' | 'pot' | 'minPot' | 'results' | 'holdsBack' | 'counts' | 'ranked'> & { stage?: { sig: string | null } | null }

/** `busy` while the visitor is typing: then nothing covers the page. `mine` is the wallet they follow as their own. */
export function roundView(m: Market, memory: RoundMemory, busy: boolean, mine: string | null): RoundView | null {
  const done = settledRounds(m)
  memory.from ??= done
  // Paused until a new high, only a pot that isn't full yet has a line to show: a full one would seem to pay.
  if (m.holdsBack === 'off' || (m.holdsBack && stillNeeds(m) == null)) return null

  const latest = m.results[0]
  if (latest && latest.round > memory.from && latest.round !== memory.seen?.round && m.now - latest.at < FRESH_MS) {
    memory.seen = { round: latest.round, at: m.now, full: !busy && m.now - latest.at < LATE_MS && !memory.closed.has(`band:${latest.round}`) }
  }
  const lastMinute = m.msLeft > 0 && m.msLeft <= LAST_MS
  const { seen, closed } = memory
  if (latest && seen?.round === latest.round) {
    const since = m.now - seen.at
    if (latest.winners.length > 0) {
      if (seen.full && since < FULL_MS && !closed.has(`full:${latest.round}`)) return { kind: 'paid', result: latest, full: true }
      // Somebody who was paid keeps the news until they close it, or the next round is about to end.
      const stays = mine != null && latest.winners.some(w => w.wallet === mine) && !lastMinute
      if ((stays || since < STRIP_MS) && !closed.has(`strip:${latest.round}`)) return { kind: 'paid', result: latest, full: false }
    } else if (since < (isPractice(latest) ? FINISH_MS : NOBODY_MS) && !closed.has(`band:${latest.round}`)) {
      return { kind: 'nobody', result: latest, before: m.results[1]?.potBefore ?? null }
    }
  }

  const ended = m.round - 1
  if (ended >= 1 && done < ended && roundMs(m.rules.roundMinutes) - m.msLeft < CHECK_MS) {
    return closed.has(`band:${ended}`) ? null : { kind: 'check', round: ended, sig: m.stage?.sig ?? null }
  }

  if (lastMinute && !closed.has(`band:${m.round}`)) {
    const inLine = winners(m.ranked(), m.rules).map(r => r.holder.wallet)
    return { kind: 'last', round: m.round, secs: Math.ceil(m.msLeft / 1000), pot: m.pot, needs: stillNeeds(m), inLine, more: Math.max(0, (m.counts?.qualify ?? 0) - inLine.length) }
  }
  return null
}

/** Two views with the same key look the same, so the page is only redrawn when it changes. */
export function viewKey(v: RoundView | null): string {
  if (!v) return ''
  if (v.kind === 'last') return `last:${v.round}:${v.secs}:${v.pot.toFixed(4)}:${v.needs}:${v.inLine.join()}:${v.more}`
  if (v.kind === 'check') return `check:${v.round}:${v.sig}`
  return `${v.kind}:${v.result.round}:${v.kind === 'paid' && v.full}`
}
