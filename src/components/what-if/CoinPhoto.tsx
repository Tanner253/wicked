'use client'

import { CoinPicture } from '@/components/site/CoinArt'
import { useCoinProfile } from '@/lib/use-coin-profile'
import { hueOf } from '@/live/listing-public'

/** A coin's own picture, asked for by the visitor's browser. */
export const CoinPhoto = ({ mint, ticker, size }: { mint: string; ticker: string; size: number }) => <CoinPicture src={useCoinProfile(mint)?.image ?? null} ticker={ticker} hue={hueOf(mint)} size={size} />
