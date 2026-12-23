import type { Metadata } from 'next'
import { Suspense } from 'react'
import { DiamondHands } from '@/components/token/DiamondHands'
import { Skeleton } from '@/components/token/TokenViews'

export const metadata: Metadata = { title: 'Who never sold', description: 'Every wallet that never sold or sent away a single token: how long it has held, and the worst drop it sat through.' }

export default function HandsPage({ params }: PageProps<'/t/[slug]/hands'>) {
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      <Suspense fallback={<Skeleton />}>
        <Hands params={params} />
      </Suspense>
    </div>
  )
}

async function Hands({ params }: Pick<PageProps<'/t/[slug]/hands'>, 'params'>) {
  return <DiamondHands slug={(await params).slug} />
}
