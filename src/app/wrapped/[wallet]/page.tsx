import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { Skeleton } from '@/components/token/TokenViews'
import { Wrapped } from '@/components/wrapped/Wrapped'
import { shortAddress } from '@/lib/format'
import { YEAR } from '@/lib/wrapped'
import { isAddress } from '@/live/address'
import { LAUNCHED, LIVE_TOKEN } from '@/live/public'

/** Anybody can type an address into the link, so the words promise nothing: the card and the page say how it stands. */
export async function generateMetadata({ params }: PageProps<'/wrapped/[wallet]'>): Promise<Metadata> {
  const { wallet } = await params
  if (!LAUNCHED || !LIVE_TOKEN || !isAddress(wallet)) return {}
  const title = `${shortAddress(wallet)}’s ${YEAR} on $${LIVE_TOKEN.ticker}, wrapped`
  const description = 'Every buy, the drop, the wait and what the pot paid, from the trades on Solana.'
  return {
    title,
    description,
    robots: { index: false },
    openGraph: { type: 'website', siteName: 'Wicked', title, description, url: `/wrapped/${wallet}` },
    twitter: { card: 'summary_large_image', title, description },
  }
}

export default function WalletWrappedPage({ params }: PageProps<'/wrapped/[wallet]'>) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
          <Skeleton />
        </div>
      }
    >
      <Its params={params} />
    </Suspense>
  )
}

async function Its({ params }: Pick<PageProps<'/wrapped/[wallet]'>, 'params'>) {
  const { wallet } = await params
  if (!LAUNCHED || !LIVE_TOKEN || !isAddress(wallet)) notFound()
  return <Wrapped wallet={wallet} ticker={LIVE_TOKEN.ticker} />
}
