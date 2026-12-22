import { useSyncExternalStore } from 'react'
import { isAddress } from '@/live/address'

/**
 * The visitor's own wallet address, typed in to follow where it stands. Kept in
 * this browser only, for every token page. An address is public: nothing is
 * connected or signed.
 */

const KEY = 'wicked.wallet'
let mine: string | null | undefined
const listeners = new Set<() => void>()

export function myWallet(): string | null {
  if (mine !== undefined) return mine
  try {
    const kept = globalThis.localStorage?.getItem(KEY) ?? null
    mine = kept && isAddress(kept) ? kept : null
  } catch {
    mine = null
  }
  return mine
}

export function setMyWallet(address: string | null) {
  mine = address
  try {
    if (address) globalThis.localStorage?.setItem(KEY, address)
    else globalThis.localStorage?.removeItem(KEY)
  } catch {
    // A private window can refuse storage: it is still followed until the page closes.
  }
  for (const l of listeners) l()
}

/** The address in what somebody pasted: the address itself, or a pump.fun, Solscan or similar link to it. */
export function addressIn(text: string): string | null {
  // One that lost a character on the way still looks right, but doesn't decode.
  return text.match(/(?<![0-9A-Za-z])[1-9A-HJ-NP-Za-km-z]{32,44}(?![0-9A-Za-z])/g)?.find(isAddress) ?? null
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Null on the server and until the page is running. */
export function useMyWallet(): string | null {
  return useSyncExternalStore(subscribe, myWallet, () => null)
}
