'use client'

import { useEffect, useSyncExternalStore } from 'react'
import { lookupCoin, type CoinProfile } from './coin-profile'

/** One lookup per coin per visit, shared by every place that shows its picture. */
const known = new Map<string, CoinProfile | null>()
const asking = new Set<string>()
const listeners = new Set<() => void>()

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

async function ask(mint: string) {
  if (asking.has(mint)) return
  asking.add(mint)
  const found = await lookupCoin(mint, new AbortController().signal).catch(() => null)
  known.set(mint, found?.status === 'found' ? found.profile : null)
  for (const l of listeners) l()
}

/** What the public token lists show for a coin. Undefined until they have answered, null when they have nothing. */
export function useCoinProfile(mint: string | null): CoinProfile | null | undefined {
  const profile = useSyncExternalStore(
    subscribe,
    () => (mint ? known.get(mint) : null),
    () => undefined,
  )
  useEffect(() => {
    if (mint && !known.has(mint)) void ask(mint)
  }, [mint])
  return profile
}
