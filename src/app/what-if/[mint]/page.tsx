import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { LookBack } from '@/components/what-if/LookBack'
import { Skeleton } from '@/components/token/TokenViews'
import { isAddress } from '@/live/address'
import { listingsOpen } from '@/live/listings-config'
import { lookBack, wantsFor } from '@/live/look-back-server'

/** Anybody can type an address into the link, so the words here promise nothing: the flyer says how it stands. */
export async function generateMetadata({ params }: PageProps<'/what-if/[mint]'>): Promise<Metadata> {
  const { mint } = await params
  if (!isAddress(mint) || !listingsOpen()) return {}
  const look = await lookBack(mint).catch(() => null)
  const title = look?.day && look.ticker ? `What $${look.ticker}’s holders missed` : 'What did this coin’s holders miss?'
  const description = 'What a pump.fun coin’s last 24 hours of trading would have put aside for its holders on Wicked. An estimate.'
  return {
    title,
    description,
    robots: { index: false },
    openGraph: { type: 'website', siteName: 'Wicked', title, description, url: `/what-if/${mint}` },
    twitter: { card: 'summary_large_image', title, description },
  }
}

export default function WhatIfCoinPage({ params }: PageProps<'/what-if/[mint]'>) {
  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
      <Suspense fallback={<Skeleton />}>
        <Result params={params} />
      </Suspense>
    </div>
  )
}

async function Result({ params }: Pick<PageProps<'/what-if/[mint]'>, 'params'>) {
  const { mint } = await params
  if (!isAddress(mint) || !listingsOpen()) notFound()
  await connection()
  const [look, wants] = await Promise.all([lookBack(mint).catch(() => null), wantsFor(mint)])
  if (look) return <LookBack look={look} wants={wants} />
  return (
    <div role="alert" className="max-w-2xl">
      <h1 className="display text-4xl font-semibold">We can’t look this coin up right now.</h1>
      <p className="mt-3 text-ink-2">Solana or DexScreener didn’t answer. Try again in a minute.</p>
      <div className="mt-6 flex flex-wrap gap-2.5">
        <a href={`/what-if/${mint}`} className="inline-flex min-h-11 items-center rounded-lg bg-accent px-5 font-semibold text-white hover:bg-accent-2">
          Try again
        </a>
        <Link href="/what-if" className="inline-flex min-h-11 items-center rounded-lg border border-line-strong px-5 font-semibold hover:border-ink-3">
          Another coin
        </Link>
      </div>
    </div>
  )
}
