'use client'

import type { MarketView } from '@/data/view'
import type { Ranked } from '@/engine/ranking'
import { useWallet, WalletCard } from './WalletCard'

/** A full Solana address, as far as the browser needs to know. The server decides. */
export const LOOKS_LIKE_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

const NONE: Ranked[] = []

/** One wallet the board doesn't list (it carries the deepest holders only), asked for by address. */
export function WalletLookup({ address, market }: { address: string; market: MarketView }) {
  const stand = useWallet(address, market, NONE)
  return (
    <div className="rise-in py-4">
      <WalletCard address={address} stand={stand} market={market} />
    </div>
  )
}
