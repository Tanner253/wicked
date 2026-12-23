import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { StartListing } from '@/components/launch/StartListing'
import { Flyer } from '@/components/what-if/Flyer'
import { MostWanted } from '@/components/what-if/MostWanted'
import { FIRST } from '@/components/what-if/words'
import { pageMeta } from '@/lib/page-meta'
import { listingsOpen } from '@/live/listings-config'

export const metadata: Metadata = pageMeta('What did your coin’s holders miss?', 'Paste any pump.fun coin. See what its last 24 hours of trading would have put aside for its holders on Wicked.', '/what-if')

export default function WhatIfPage() {
  // Without listings there is nothing to do about the answer.
  if (!listingsOpen()) notFound()
  return (
    <div className="mx-auto grid max-w-7xl gap-x-16 gap-y-14 px-4 py-12 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,30rem)]">
      <div>
        <p className="font-mono text-[11px] tracking-wider text-accent-text uppercase">Any pump.fun coin</p>
        <h1 className="display mt-3 max-w-3xl text-5xl font-semibold sm:text-6xl">What did your coin’s holders miss?</h1>
        <p className="mt-4 max-w-xl text-ink-2">
          Trades on pump.fun pay the coin’s creator a fee. Paste a coin and see what its last 24 hours of fees would have put aside for the holders who are down and never sold.
        </p>
        <div className="mt-10">
          <StartListing words={FIRST} />
        </div>
        <p className="mt-10 max-w-xl text-sm text-ink-2">
          Do you hold it? Sign for a pot on its flyer, then put the flyer up where the coin’s creator will see it. Is it your coin?{' '}
          <Link href="/launch" className="font-semibold text-accent-text hover:underline">
            List it here
          </Link>
          .
        </p>
      </div>
      <Flyer
        photo={
          <span aria-hidden className="place-items-center bg-haze font-mono font-semibold text-ink">
            ?
          </span>
        }
        sum="About ??? SOL"
        usd={null}
        seen="Last seen in your coin’s creator fees, in the last 24 hours. Would have been set aside for holders who are down and never sold."
        small="Paste a coin to fill this in."
      />
      <Suspense fallback={null}>
        <MostWanted />
      </Suspense>
    </div>
  )
}
