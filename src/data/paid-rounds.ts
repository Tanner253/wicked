'use client'

import { useEffect, useSyncExternalStore } from 'react'
import { IS_LIVE } from '@/live/public'
import type { LiveResult } from '@/live/snapshot'
import { useLiveUniverse } from './hooks'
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

let got: (PaidBefore & { settled: number }) | null = null
let asking = false
let failedAt = 0
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}

async function ask(settled: number) {
  if (asking || Date.now() - failedAt < RETRY_MS) return
  asking = true
  try {
    const res = await fetch('/api/live/payouts')
    if (!res.ok) throw new Error(String(res.status))
    const { rounds, all } = (await res.json()) as { rounds: LiveResult[]; all: boolean }
    got = { rounds, all, settled }
    for (const l of listeners) l()
  } catch {
    failedAt = Date.now()
  } finally {
    asking = false
  }
}

/** Null while they are on their way. The demo keeps all its rounds itself. */
export function usePaidBefore(): PaidBefore | null {
  const m = useLiveUniverse()?.market
  const settled = m ? settledRounds(m) : 0
  const now = useSyncExternalStore(subscribe, () => got, () => null)
  useEffect(() => {
    // Every new answer from the feed comes by here, so a failed try is made again.
    if (IS_LIVE && m && (!got || settled - got.settled >= STALE_ROUNDS)) void ask(settled)
  }, [m, settled])
  return now
}

/** The rounds that paid somebody, newest first: the feed's own, then the older ones. */
export function paidRounds(m: Pick<MarketView, 'results' | 'lastPaid'>, before: PaidBefore | null): RoundResult[] {
  const byRound = new Map<number, RoundResult>()
  for (const r of [...m.results, ...(m.lastPaid ? [m.lastPaid] : []), ...(before?.rounds ?? [])]) if (r.winners.length > 0 && !byRound.has(r.round)) byRound.set(r.round, r)
  return [...byRound.values()].sort((a, b) => b.round - a.round)
}
