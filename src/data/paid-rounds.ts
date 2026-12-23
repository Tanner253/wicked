'use client'

import { useEffect, useSyncExternalStore } from 'react'
import { IS_LIVE } from '@/live/public'
import type { LiveResult } from '@/live/snapshot'
import { useLiveUniverse } from './hooks'
import { apiOf } from './live-universe'
import { FEATURED_SLUG } from './tokens'
import { settledRounds, type MarketView, type RoundResult } from './view'

/**
 * Every round that paid somebody. The live feed carries only the latest dozen
 * rounds, so pages that look further back ask for the paid ones here: once,
 * and again only before a gap could open between the two.
 */
export interface PaidBefore {
  rounds: readonly RoundResult[]
  /** False if the oldest were left out. */
  all: boolean
}

/** Ask again after this many rounds: fewer than the feed holds. */
const STALE_ROUNDS = 8
const RETRY_MS = 15_000

/** By coin. */
const got = new Map<string, PaidBefore & { settled: number }>()
const asking = new Set<string>()
const failedAt = new Map<string, number>()
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}

async function ask(slug: string, settled: number) {
  if (asking.has(slug) || Date.now() - (failedAt.get(slug) ?? 0) < RETRY_MS) return
  asking.add(slug)
  try {
    const res = await fetch(`${apiOf(slug)}/payouts`)
    if (!res.ok) throw new Error(String(res.status))
    const { rounds, all } = (await res.json()) as { rounds: LiveResult[]; all: boolean }
    got.set(slug, { rounds, all, settled })
    for (const l of listeners) l()
  } catch {
    failedAt.set(slug, Date.now())
  } finally {
    asking.delete(slug)
  }
}

/** One coin's, the site's own unless another is named. Null while they are on their way. The demo keeps all its rounds itself. */
export function usePaidBefore(slug: string = FEATURED_SLUG): PaidBefore | null {
  const m = useLiveUniverse()?.listing(slug)?.market
  const settled = m ? settledRounds(m) : 0
  const now = useSyncExternalStore(subscribe, () => got.get(slug) ?? null, () => null)
  useEffect(() => {
    // Every new answer from the feed comes by here, so a failed try is made again.
    const last = got.get(slug)
    if (IS_LIVE && m && (!last || settled - last.settled >= STALE_ROUNDS)) void ask(slug, settled)
  }, [m, settled, slug])
  return now
}

/** The rounds that paid somebody, newest first: the feed's own, then the older ones. */
export function paidRounds(m: Pick<MarketView, 'results' | 'lastPaid'>, before: PaidBefore | null): RoundResult[] {
  const byRound = new Map<number, RoundResult>()
  for (const r of [...m.results, ...(m.lastPaid ? [m.lastPaid] : []), ...(before?.rounds ?? [])]) if (r.winners.length > 0 && !byRound.has(r.round)) byRound.set(r.round, r)
  return [...byRound.values()].sort((a, b) => b.round - a.round)
}
