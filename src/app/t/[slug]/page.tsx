import { Suspense } from 'react'
import { Skeleton, TokenBoard } from '@/components/token/TokenViews'

export default function TokenPage({ params }: PageProps<'/t/[slug]'>) {
  return (
    <Suspense fallback={<Skeleton tall />}>
      <Board params={params} />
    </Suspense>
  )
}

async function Board({ params }: Pick<PageProps<'/t/[slug]'>, 'params'>) {
  return <TokenBoard slug={(await params).slug} />
}
