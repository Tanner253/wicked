'use client'

import { shortAddress } from '@/lib/format'
import { useMyWallet } from '@/lib/my-wallet'

/** A wallet's short address, or "You" for the one the visitor follows as their own. */
export function Who({ wallet }: { wallet: string }) {
  return useMyWallet() === wallet ? <span className="font-sans font-semibold text-ink">You</span> : <>{shortAddress(wallet)}</>
}
