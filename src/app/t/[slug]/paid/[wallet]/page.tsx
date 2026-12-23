import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { NeverPaid, PaidWallet } from '@/components/token/PaidWallet'
import { Skeleton } from '@/components/token/TokenViews'
import { findAny, liveOf } from '@/data/listed'
import { shortAddress } from '@/lib/format'
import { isAddress } from '@/live/address'
import { IS_LIVE, PRACTICE_RUN } from '@/live/public'
import { paidTo } from '@/live/server'

/** Anybody can type an address into the link, so the words promise nothing: the card and the page say how it stands. */
export async function generateMetadata({ params }: PageProps<'/t/[slug]/paid/[wallet]'>): Promise<Metadata> {
  const { slug, wallet } = await params
  const token = await findAny(slug)
  if (!token || !IS_LIVE || PRACTICE_RUN || !isAddress(wallet)) return {}
  const title = `What the $${token.ticker} pot paid ${shortAddress(wallet)}`
  const description = `Every payout to ${shortAddress(wallet)}, each with its transaction on Solana.`
  return {
    title,
    description,
    alternates: { canonical: '/winners' },
    openGraph: { type: 'website', siteName: 'Wicked', title, description, url: `/t/${slug}/paid/${wallet}` },
    twitter: { card: 'summary_large_image', title, description },
  }
}

export default function PaidPage({ params }: PageProps<'/t/[slug]/paid/[wallet]'>) {
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      <Suspense fallback={<Skeleton />}>
        <Paid params={params} />
      </Suspense>
    </div>
  )
}

async function Paid({ params }: Pick<PageProps<'/t/[slug]/paid/[wallet]'>, 'params'>) {
  const { slug, wallet } = await params
  // Nobody is paid in the demo or a practice run.
  const token = IS_LIVE && !PRACTICE_RUN && isAddress(wallet) ? await findAny(slug) : undefined
  if (!token) notFound()
  await connection()
  const live = await liveOf(token)
  if (!live) notFound()
  const paid = await paidTo(live, wallet)
  return paid ? <PaidWallet paid={paid} slug={slug} ticker={token.ticker} /> : <NeverPaid wallet={wallet} slug={slug} ticker={token.ticker} />
}
