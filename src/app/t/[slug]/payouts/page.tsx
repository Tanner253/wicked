import type { Metadata } from 'next'
import { Suspense } from 'react'
import { Skeleton, TokenPayouts } from '@/components/token/TokenViews'

export const metadata: Metadata = { title: 'Payouts' }

export default function PayoutsPage({ params }: PageProps<'/t/[slug]/payouts'>) {
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      <Suspense fallback={<Skeleton />}>
        <Payouts params={params} />
      </Suspense>
    </div>
  )
}

async function Payouts({ params }: Pick<PageProps<'/t/[slug]/payouts'>, 'params'>) {
  return <TokenPayouts slug={(await params).slug} />
}
