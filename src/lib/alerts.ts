import { useSyncExternalStore } from 'react'
import { splitPot, tooSmall } from '@/engine/payout'
import { winners } from '@/engine/ranking'
import type { MarketView } from '@/data/view'
import type { LiveResult } from '@/live/snapshot'

/**
 * Browser alerts for the visitor's own wallet: near the end of a round it would
 * be paid in, and when a payout went to it. These come from the open tab itself:
 * nothing is sent to us and nobody is signed up for anything. A browser that can
 * show them with the site closed gets them from our server instead (push.ts).
 */

export interface Alert {
  /** One alert per tag, however many tabs are open. */
  tag: string
  title: string
  body: string
}

type Fmt = (sol: number) => string

/** Said once this close to 0:00. A browser wakes a hidden tab about once a minute, so any later could be too late. */
export const LINE_MS = 150_000
/** After 0:00: when the payout is normally on Solana, and when to stop looking for it. */
export const PAID_FROM_MS = 35_000
export const PAID_UNTIL_MS = 180_000

/** The last rounds this tab has dealt with. */
export interface Told {
  line: number
  paid: number
}

/** What a hidden tab should look up now. Twice a round at most, bar a late payout: every look costs a request. */
export function dueLook(o: { round: number; msLeft: number; sinceEnd: number; told: Told }): 'line' | 'paid' | null {
  if (o.round > 1 && o.told.paid < o.round - 1 && o.sinceEnd >= PAID_FROM_MS && o.sinceEnd < PAID_UNTIL_MS) return 'paid'
  if (o.told.line < o.round && o.msLeft > 0 && o.msLeft <= LINE_MS) return 'line'
  return null
}

/** Null unless the round would pay this wallet if it ended at the price now. */
export function lineAlert(market: MarketView, wallet: string, fmt: Fmt): Alert | null {
  if (market.holdsBack) return null
  const line = winners(market.ranked(), market.rules)
  const at = line.findIndex(r => r.holder.wallet === wallet)
  if (at < 0) return null
  const pay = splitPot(market.pot, line.length, market.rules, line.map(r => r.verdict.lossSol)).winners
  if (market.minPot != null && tooSmall(market.pot, pay, market.minPot)) return null
  const minutes = Math.max(1, Math.round(market.msLeft / 60_000))
  return { tag: `wicked-line-${market.round}`, title: `You’re #${at + 1} in line`, body: `${fmt(pay[at])} is yours in ${minutes} min if the price stays here.` }
}

/** Null unless the round's payout went to this wallet. */
export function paidAlert(result: LiveResult, wallet: string, fmt: Fmt): Alert | null {
  const win = result.status === 'paid' ? result.winners.find(w => w.wallet === wallet) : undefined
  return win ? { tag: `wicked-paid-${result.round}`, title: 'Got wicked, got paid', body: `Round ${result.round} sent you ${fmt(win.sol)}.` } : null
}

const KEY = 'wicked.alerts'
const listeners = new Set<() => void>()

/** Whether a page can show alerts here at all. Android only lets installed apps do it, and iPhones have none in a tab. */
export const canAlert = () => typeof Notification === 'function' && !/Android/i.test(navigator.userAgent)

function alertsOn(): boolean {
  try {
    return canAlert() && Notification.permission === 'granted' && localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

export function show(alert: Alert) {
  try {
    const n = new Notification(alert.title, { body: alert.body, tag: alert.tag, icon: '/brand/mark.png' })
    n.onclick = () => {
      window.focus()
      n.close()
    }
  } catch {
    // A browser that has the word but not the thing. The page still says it all.
  }
}

/** Turns alerts on or off. `blocked` if the browser won't show any from this site. */
export async function setAlerts(on: boolean): Promise<'on' | 'off' | 'blocked'> {
  if (on && (await Notification.requestPermission()) !== 'granted') return 'blocked'
  try {
    if (on) localStorage.setItem(KEY, '1')
    else localStorage.removeItem(KEY)
  } catch {
    return 'blocked'
  }
  for (const l of listeners) l()
  return on ? 'on' : 'off'
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useAlerts(): boolean {
  return useSyncExternalStore(subscribe, alertsOn, () => false)
}
