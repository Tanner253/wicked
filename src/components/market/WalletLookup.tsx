'use client'

import type { MarketView } from '@/data/view'
import type { Ranked } from '@/engine/ranking'
import { useWallet, WalletCard } from './WalletCard'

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
