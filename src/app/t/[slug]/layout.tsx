import { SITE_CARD } from '@/lib/page-meta'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { TokenHeader } from '@/components/token/TokenHeader'
import { cardOf, findAny } from '@/data/listed'
import { rulesToday } from '@/data/token-rules'
import { LISTED } from '@/data/tokens'
import { IS_LIVE, LAUNCHED, LIVE_TOKEN, PRACTICE_RUN } from '@/live/public'
import { BRAND } from '@/lib/brand'
import { SITE_URL } from '@/lib/site'

/**
 * The link preview: our coin's pot as it stands, another project's own card, or
 * else the site's. Round pages override it with their own. Sites keep a preview
 * for days, so the picture carries its date.
 */
const potCard = (slug: string, ticker: string) => ({ url: `/t/${slug}/pot-card`, width: 1200, height: 630, alt: `The $${ticker} pot: how much SOL it holds, and when it pays.` })

export function generateStaticParams() {
  return LISTED.map(t => ({ slug: t.slug }))
}

export async function generateMetadata({ params }: LayoutProps<'/t/[slug]'>): Promise<Metadata> {
  const token = await findAny((await params).slug)
  if (!token) return {}
  const description = PRACTICE_RUN
    ? `A practice run of Wicked’s payouts on another project’s coin. $${token.ticker} is not $WICK and not ours: do not buy it for us. No payouts are sent.`
    : `${token.tagline} ${IS_LIVE ? 'Live' : 'Simulated'} round, pot and who is first in line for the next payout.`
  const card = cardOf(token) ?? (LAUNCHED && token.slug === LIVE_TOKEN?.slug ? potCard(token.slug, token.ticker) : SITE_CARD)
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
    openGraph: { type: 'website', siteName: 'Wicked', title: social, description, images: [card] },
    twitter: { card: 'summary_large_image', title: social, description, images: [card] },
  }
}

/** The slug is read inside Suspense so every token link shares one prefetched shell. */
export default function TokenLayout({ params, children }: LayoutProps<'/t/[slug]'>) {
  return (
    <>
      <Suspense fallback={<div className="h-[707px] sm:h-[578px] md:h-[469px] lg:h-[417px] border-b border-line" aria-busy="true" />}>
        <Header params={params} />
      </Suspense>
      {children}
    </>
  )
}

async function Header({ params }: Pick<LayoutProps<'/t/[slug]'>, 'params'>) {
  const token = await findAny((await params).slug)
  if (!token) notFound()
  return <TokenHeader token={token} site={SITE_URL} today={await rulesToday(token)} />
}
