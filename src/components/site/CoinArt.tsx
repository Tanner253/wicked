'use client'

import { useState } from 'react'
import type { DemoToken } from '@/demo/tokens'
import { ART } from '@/lib/brand'
import { useCoinProfile } from '@/lib/use-coin-profile'

/** A listing's address on Solana. Demo tokens have none. */
export const mintOf = (token: DemoToken): string | null => ('mint' in token && typeof token.mint === 'string' ? token.mint : null)

/** A token's picture: ours for $WICK, the coin's own from the public token lists, or its initials. */
export function CoinArt({ token, size = 40 }: { token: DemoToken; size?: number }) {
  const profile = useCoinProfile(token.platform ? null : mintOf(token))
  return <CoinPicture src={token.platform ? ART.mark : (profile?.image ?? null)} ticker={token.ticker} hue={token.hue} size={size} />
}

/** The picture at `src`, or the coin's initials on a flat disc when it has none or it won't load. */
export function CoinPicture({ src, ticker, hue, size }: { src: string | null; ticker: string; hue: number; size: number }) {
  const [broken, setBroken] = useState<string | null>(null)
  if (src && broken !== src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- mostly on the token lists' servers, not ours
      <img
        src={src}
        width={size}
        height={size}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setBroken(src)}
        className="shrink-0 rounded-full bg-sea object-cover"
        style={{ width: size, height: size }}
      />
    )
  }
  return (
    <span
      aria-hidden
      className="inline-grid shrink-0 place-items-center rounded-full font-mono font-bold"
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.32),
        background: `hsl(${hue} 70% 62%)`,
        color: `hsl(${hue} 60% 12%)`,
      }}
    >
      {ticker.slice(0, 2)}
    </span>
  )
}
