import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { TokenHeader } from '@/components/token/TokenHeader'
import { LISTED, findListed } from '@/data/tokens'
import { IS_LIVE, PRACTICE_RUN } from '@/live/public'
import { BRAND } from '@/lib/brand'

/** The site-wide share card from app/opengraph-image.tsx. Round pages override it with their own. */
const SITE_CARD = { url: '/opengraph-image', width: 1200, height: 630, alt: 'Wicked: a giant lit stick of dynamite and a tiny bagholder standing firm in its shadow.' }

export function generateStaticParams() {
  return LISTED.map(t => ({ slug: t.slug }))
}

export async function generateMetadata({ params }: LayoutProps<'/t/[slug]'>): Promise<Metadata> {
  const token = findListed((await params).slug)
  if (!token) return {}
  const description = PRACTICE_RUN
    ? `A practice run of Wicked’s payouts on another project’s coin. $${token.ticker} is not $WICK and not ours: do not buy it for us. No payouts are sent.`
    : `${token.tagline} ${IS_LIVE ? 'Live' : 'Simulated'} round, pot and who is first in line for the next payout.`
  const social = PRACTICE_RUN ? `Practice run on $${token.ticker}: do not buy · Wicked` : `${token.name} ($${token.ticker}) · Wicked`
  return {
    // Sub-pages read "Stats · Sunk Cost · Wicked"; the board itself "Sunk Cost ($SUNK) · Wicked".
    // The platform token is named Wicked too, so its sub-pages use the ticker: "Stats · $WICK · Wicked".
    title: { default: PRACTICE_RUN ? `Practice run on $${token.ticker}: do not buy` : `${token.name} ($${token.ticker})`, template: `%s · ${token.name === BRAND.name ? `$${token.ticker}` : token.name} · Wicked` },
    description,
    // Somebody else's coin shouldn't turn up in searches as ours.
    ...(PRACTICE_RUN ? { robots: { index: false } } : {}),
    // No url or canonical here: they would carry down to /payouts and /stats.
    // Setting openGraph here replaces the root's, image included, so the site card is named again.
    openGraph: { type: 'website', siteName: 'Wicked', title: social, description, images: [SITE_CARD] },
    twitter: { card: 'summary_large_image', title: social, description, images: [SITE_CARD] },
  }
}

/** The slug is read inside Suspense so every token link shares one prefetched shell. */
export default function TokenLayout({ params, children }: LayoutProps<'/t/[slug]'>) {
  return (
    <>
      <Suspense fallback={<div className="h-[543px] sm:h-[305px] border-b border-line" aria-busy="true" />}>
        <Header params={params} />
      </Suspense>
      {children}
    </>
  )
}

async function Header({ params }: Pick<LayoutProps<'/t/[slug]'>, 'params'>) {
  const token = findListed((await params).slug)
  if (!token) notFound()
  return <TokenHeader token={token} />
}
