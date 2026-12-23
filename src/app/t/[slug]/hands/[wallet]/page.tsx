import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { DiamondHands } from '@/components/token/DiamondHands'
import { Skeleton } from '@/components/token/TokenViews'
import { findAny } from '@/data/listed'
import { shortAddress } from '@/lib/format'
import { isAddress } from '@/live/address'
import { IS_LIVE } from '@/live/public'

/** Anybody can type an address into the link, so the words promise nothing: the card and the page say how it stands. */
export async function generateMetadata({ params }: PageProps<'/t/[slug]/hands/[wallet]'>): Promise<Metadata> {
  const { slug, wallet } = await params
  const token = await findAny(slug)
  if (!token || !IS_LIVE || !isAddress(wallet)) return {}
  const title = `Who never sold $${token.ticker}?`
  const description = `How long ${shortAddress(wallet)} has held $${token.ticker}, and everybody else who never sold.`
  const url = `/t/${slug}/hands/${wallet}`
  return {
    title,
    description,
    alternates: { canonical: `/t/${slug}/hands` },
    openGraph: { type: 'website', siteName: 'Wicked', title, description, url },
    twitter: { card: 'summary_large_image', title, description },
  }
}

export default function HandPage({ params }: PageProps<'/t/[slug]/hands/[wallet]'>) {
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      <Suspense fallback={<Skeleton />}>
        <Hand params={params} />
      </Suspense>
    </div>
  )
}

async function Hand({ params }: Pick<PageProps<'/t/[slug]/hands/[wallet]'>, 'params'>) {
  const { slug, wallet } = await params
  // The demo's wallets are made up in the browser: they have no pages of their own.
  if (!IS_LIVE || !isAddress(wallet) || !(await findAny(slug))) notFound()
  return <DiamondHands slug={slug} wallet={wallet} />
}
