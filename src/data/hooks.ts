'use client'

import { useEffect, useSyncExternalStore } from 'react'
import { IS_LIVE } from '@/live/public'
import { getUniverse, type DemoUniverse, type Listing } from './demo-universe'
import { getLiveUniverse, type LiveUniverse } from './live-universe'

/** What every page reads markets from: the demo, or the live token. */
export interface Universe {
  readonly version: number
  subscribe(listener: () => void): () => void
  listing(slug: string): Listing | null
  listings(): Listing[]
}

const current = (): Universe => (IS_LIVE ? getLiveUniverse() : getUniverse())
const subscribe = (listener: () => void) => current().subscribe(listener)
const version = () => current().version

/** For code that follows the markets without being redrawn with every tick. */
export const markets = { subscribe, current }
const serverVersion = () => -1

/**
 * The markets, re-rendering on every tick. Null on the server and during
 * hydration: demo simulations only run in the browser, because server and
 * browser round floating point differently, and the live feed is fetched by
 * the browser.
 */
export function useUniverse(): Universe | null {
  return useSyncExternalStore(subscribe, version, serverVersion) < 0 ? null : current()
}

/** The demo universe, for demo-only controls. Null in live mode. */
export function useDemoUniverse(): DemoUniverse | null {
  const u = useUniverse()
  return !IS_LIVE && u ? (u as DemoUniverse) : null
}

/** The live feed, for its connection status. Null in demo mode. */
export function useLiveUniverse(): LiveUniverse | null {
  const u = useUniverse()
  return IS_LIVE && u ? (u as LiveUniverse) : null
}

/** Faster updates for as long as the calling component is on the page. The demo runs in the browser and needs none. */
export function useFastFeed(): void {
  useEffect(() => (IS_LIVE ? getLiveUniverse().follow() : undefined), [])
}

/** While `on`, the page is on somebody's stream: nobody touches it, but people are watching, so it never counts as idle. */
export function useOnAir(on: boolean): void {
  useEffect(() => (IS_LIVE && on ? getLiveUniverse().broadcast() : undefined), [on])
}

export function useListing(slug: string): Listing | null {
  // Another project's coin gets a feed of its own for as long as somebody looks at it.
  useEffect(() => (IS_LIVE ? getLiveUniverse().watch(slug) : undefined), [slug])
  return useUniverse()?.listing(slug) ?? null
}

/** Null until there is something to show: on the server, during hydration, and before the live feed's first answer. */
export function useListings(): Listing[] | null {
  useEffect(() => (IS_LIVE ? getLiveUniverse().watchAll() : undefined), [])
  const list = useUniverse()?.listings() ?? null
  return list && list.length > 0 ? list : null
}

const noSubscribe = () => () => {}

/** True once running in the browser, false on the server and during hydration. */
export function useInBrowser(): boolean {
  return useSyncExternalStore(noSubscribe, () => true, () => false)
}
