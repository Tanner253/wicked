import { PERSONAS } from '@/demo/market'
import type { MarketView } from '@/data/view'
import { shortAddress } from '@/lib/format'
import { myWallet } from '@/lib/my-wallet'

/** 'cast' names the demo's characters (for the story); 'address' shows wallets as they'd appear live. */
export type NameMode = 'cast' | 'address'

export interface WalletName {
  name: string
  blurb: string
  isYou: boolean
  isCast: boolean
}

export function nameOf(market: MarketView, address: string, mode: NameMode = 'address'): WalletName {
  const persona = market.wallet(address)?.persona
  if (persona === 'you') return { name: 'You', blurb: PERSONAS.you.blurb, isYou: true, isCast: false }
  // The address the visitor follows as their own. Known in the browser only.
  if (address === myWallet()) return { name: 'You', blurb: '', isYou: true, isCast: false }
  if (mode === 'cast' && persona && persona !== 'crowd') {
    return { name: PERSONAS[persona].name, blurb: PERSONAS[persona].blurb, isYou: false, isCast: true }
  }
  return { name: shortAddress(address), blurb: '', isYou: false, isCast: false }
}
