import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { ListingFlow } from '@/components/launch/ListingFlow'
import { isAddress } from '@/live/address'
import { shut } from '@/live/listings-config'
import { Refused, getListings } from '@/live/listings-server'

export const metadata: Metadata = {
  title: 'List a token',
  description: 'One coin’s Wicked listing: its settings, its payout wallet and its rounds.',
  // Each of these is about somebody's own coin, and most are half-finished.
  robots: { index: false },
}

export default function ListingPage({ params }: PageProps<'/launch/[mint]'>) {
  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
      <p className="mb-6 font-mono text-[11px] tracking-wider text-accent-text uppercase">
        <Link href="/launch" className="hover:underline">
          List a token
        </Link>
      </p>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-2xl bg-deep/60" aria-busy="true" aria-label="Loading the listing" />}>
        <Listing params={params} />
      </Suspense>
    </div>
  )
}

async function Listing({ params }: Pick<PageProps<'/launch/[mint]'>, 'params'>) {
  const { mint } = await params
  if (!isAddress(mint)) notFound()
  await connection()
  // Null only when it couldn't be looked up. Somebody who has burned for this coin must not read that it isn't listed.
  const found = await getListings()
    .then(async all => ({ listings: all, listing: await all?.status(mint).catch(err => (err instanceof Refused ? null : Promise.reject(err))) }))
    .catch(() => null)
  if (!found) {
    return (
      <div role="alert" className="max-w-2xl">
        <h1 className="display text-4xl font-semibold">We can’t look this coin up right now.</h1>
        <p className="mt-3 text-ink-2">Something didn’t answer on our side. Nothing about your listing has changed. Try again in a minute.</p>
        <a href={`/launch/${mint}`} className="mt-6 inline-flex min-h-11 items-center rounded-lg bg-accent px-5 py-2.5 font-semibold text-white hover:bg-accent-2">
          Try again
        </a>
      </div>
    )
  }
  const { listings, listing } = found
  const no = listings ? !listing && shut(listings.config, mint) : { why: 'Listings aren’t open yet.' }
  if (!listings || no) {
    return (
      <div className="max-w-2xl">
        <h1 className="display text-4xl font-semibold">{no ? no.why : null}</h1>
        <p className="mt-3 text-ink-2">There is no listing to show for this coin.</p>
        <Link href="/launch" className="mt-6 inline-flex min-h-11 items-center rounded-lg bg-accent px-5 py-2.5 font-semibold text-white hover:bg-accent-2">
          See how it will work
        </Link>
      </div>
    )
  }
  return <ListingFlow key={mint} mint={mint} site={listings.config.site} initial={listing ?? null} />
}
