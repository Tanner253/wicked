import type { Metadata } from 'next'
import { Suspense } from 'react'
import { Skeleton, TokenStats } from '@/components/token/TokenViews'

export const metadata: Metadata = { title: 'Stats' }

export default function StatsPage({ params }: PageProps<'/t/[slug]/stats'>) {
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      <Suspense fallback={<Skeleton />}>
        <Stats params={params} />
      </Suspense>
    </div>
  )
}

async function Stats({ params }: Pick<PageProps<'/t/[slug]/stats'>, 'params'>) {
  return <TokenStats slug={(await params).slug} />
}
