import bs58 from 'bs58'
import { isAddress } from '@/live/address'
import { LIVE_MINT } from '@/live/public'

/**
 * Prizes for the week's best runs, now and then, once $WICK is big enough to
 * carry them. This is what the page and the server both know of them. Nothing
 * here or anywhere else in the code pays one: people look at the runs
 * (winners.ts) and decide.
 */

/** How many of a week's runs can win. */
export const PLACES = 3
/** The market cap that unlocks them, in dollars. */
export const UNLOCKS_AT = 50_000

export interface Prizes {
  state: 'locked' | 'open' | 'unknown'
  /** What the board says about it. */
  line: string
}

/** `cap` is $WICK's market cap in dollars, null while nobody knows it. */
export function prizesAt(cap: number | null): Prizes {
  if (!cap || !(cap > 0)) return { state: 'unknown', line: 'Once $WICK is past a $50k market cap, the week’s top three can win some SOL now and then. Free to enter.' }
  if (cap >= UNLOCKS_AT) return { state: 'open', line: 'Prizes are unlocked: now and then, when the site says so, the week’s top three can win some SOL. Free to enter.' }
  const way = Math.floor((cap / UNLOCKS_AT) * 100)
  return { state: 'locked', line: `Prizes for the week’s top three are locked until $WICK passes a $50k market cap. It is ${way < 1 ? 'less than 1' : way}% of the way there.` }
}

/** All zeros. It is an address, and nobody has the key to it. */
const NOBODY = '11111111111111111111111111111111'

/** Where a prize could go: a Solana address, and not one people paste by mistake. */
export const canBePaid = (address: string): boolean => isAddress(address) && address !== NOBODY && address !== LIVE_MINT

/** Something nobody should ever paste anywhere: a secret key, as text or as a list of numbers, or a seed phrase. */
export function looksSecret(text: string): boolean {
  const plain = text.trim()
  if (/^\[[\d,\s]+\]$/.test(plain) || plain.split(/\s+/).filter(w => /^[a-z]{3,8}$/i.test(w)).length >= 12) return true
  try {
    // A key copied with a space in it falls into two halves, and either could pass for an address.
    return bs58.decode(plain.replace(/\s+/g, '')).length === 64
  } catch {
    return false
  }
}
