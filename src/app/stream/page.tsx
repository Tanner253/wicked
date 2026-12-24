import type { Metadata } from 'next'
import { Suspense } from 'react'
import { SetupWaiting, StreamSetup } from '@/components/overlay/StreamSetup'
import { pageMeta } from '@/lib/page-meta'

export const metadata: Metadata = pageMeta('Put the pot on your stream', 'A free overlay for OBS: the pot filling up, the clock burning down, every buy called out and every payout going off, live.', '/stream')

export default function StreamPage() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
      <p className="font-mono text-[11px] tracking-wider text-accent-text uppercase">For streamers</p>
      <h1 className="display mt-3 max-w-3xl text-5xl font-semibold sm:text-6xl">Put the pot on your stream.</h1>
      <p className="mt-4 max-w-xl text-ink-2">The pot fills up, the fuse burns down, buys get called out, and a payout goes off live in front of your viewers. Free, for $WICK and every coin listed here.</p>
      <Suspense fallback={<SetupWaiting />}>
        <StreamSetup />
      </Suspense>
    </div>
  )
}
