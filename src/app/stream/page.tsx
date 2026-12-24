import type { Metadata } from 'next'
import { Suspense } from 'react'
import { SetupWaiting, StreamSetup } from '@/components/overlay/StreamSetup'
import { pageMeta } from '@/lib/page-meta'

export const metadata: Metadata = pageMeta('Put the pot on your stream or website', 'Free, for OBS or any web page: the pot filling up, the clock burning down, every buy called out and every payout going off, live.', '/stream')

export default function StreamPage() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
      <p className="font-mono text-[11px] tracking-wider text-accent-text uppercase">For streamers and coin teams</p>
      <h1 className="display mt-3 max-w-3xl text-5xl font-semibold sm:text-6xl">Put the pot on your stream, or your website.</h1>
      <p className="mt-4 max-w-xl text-ink-2">The pot fills up, the fuse burns down, buys get called out, and a payout goes off live in front of everybody watching. Free, for $WICK and every coin listed here.</p>
      <Suspense fallback={<SetupWaiting />}>
        <StreamSetup />
      </Suspense>
    </div>
  )
}
