'use client'

import { useEffect, useMemo, useSyncExternalStore } from 'react'
import type { PricePoint } from '@/lib/chart'
import { joined, unpack, type PriceLife } from '@/lib/price-life'
import { IS_LIVE } from '@/live/public'
import { apiOf } from './live-universe'
import type { MarketView } from './view'

/**
 * A coin's prices from its first trade on. The live feed carries the last six
 * hours; what came before is asked for here, once, and again only before a gap
 * could open between the two.
 */
export interface Prices {
  points: readonly PricePoint[]
  /** They go back to the coin's first trade. */
  whole: boolean
  /** What came before the feed is still on its way. */
  loading: boolean
}

const RETRY_MS = 15_000
/** How much of the feed the answer has to overlap. */
const OVERLAP_MS = 60 * 60_000
const NONE: readonly PricePoint[] = []

/** By coin. `points` is null while there was only a failed try. */
const got = new Map<string, { now: number; points: PricePoint[] | null }>()
const asking = new Set<string>()
const failedAt = new Map<string, number>()
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}

async function ask(slug: string) {
  if (asking.has(slug) || Date.now() - (failedAt.get(slug) ?? 0) < RETRY_MS) return
  asking.add(slug)
  try {
    const res = await fetch(`${apiOf(slug)}/prices`)
    if (!res.ok) throw new Error(String(res.status))
    const life = (await res.json()) as PriceLife
    got.set(slug, { now: life.now, points: unpack(life) })
  } catch {
    failedAt.set(slug, Date.now())
    // The chart does with the feed's six hours until a later try works.
    if (!got.has(slug)) got.set(slug, { now: 0, points: null })
  } finally {
    asking.delete(slug)
    for (const l of listeners) l()
  }
}

/** The demo keeps all its prices itself. */
export function usePrices(slug: string, market: MarketView | null): Prices {
  const life = useSyncExternalStore(subscribe, () => got.get(slug), () => undefined)
  const recent = market?.prices ?? NONE
  const feedFrom = recent[0]?.at ?? 0
  useEffect(() => {
    // Every new answer from the feed comes by here, so a failed try is made again. The first look doesn't wait for the feed.
    const last = got.get(slug)
    if (IS_LIVE && (!last || !last.points || (feedFrom > 0 && last.now < feedFrom + OVERLAP_MS))) void ask(slug)
  }, [slug, feedFrom, market])
  const points = useMemo(() => joined(life?.points, recent), [life, recent])
  return { points, whole: !IS_LIVE || life?.points != null, loading: IS_LIVE && !life }
}
