import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { BagRunner } from '@/components/run/BagRunner'
import { RunGuide } from '@/components/run/RunGuide'
import { readCard } from '@/game/card'

/** Somebody's run, as they shared it. The page is the game; the link's preview card is their picture. */
export async function generateMetadata({ params }: PageProps<'/run/[card]'>): Promise<Metadata> {
  const run = readCard((await params).card)
  if (!run) return {}
  const title = `${run.score.toLocaleString('en-US')} SOLAMIs in John Wicked`
  const description = `${run.candles.toLocaleString('en-US')} candles held before it blew. An endless parkour run along a candlestick chart.`
  return {
    title,
    description,
    // Every shared run is the same page. Only /run itself belongs in a search result.
    robots: { index: false },
    alternates: { canonical: '/run' },
    openGraph: { type: 'website', siteName: 'Wicked', title: `${title} · Wicked`, description },
    twitter: { card: 'summary_large_image', title: `${title} · Wicked`, description },
  }
}

export default function SharedRunPage({ params }: PageProps<'/run/[card]'>) {
  return (
    <>
      <BagRunner />
      <Suspense>
        <Real params={params} />
      </Suspense>
      <RunGuide />
    </>
  )
}

/** An address nobody's run could have made is no page. */
async function Real({ params }: Pick<PageProps<'/run/[card]'>, 'params'>) {
  if (!readCard((await params).card)) notFound()
  return null
}
