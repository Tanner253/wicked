import type { Metadata } from 'next'
import { IS_LIVE } from '@/live/public'
import { Winners } from '@/components/token/Winners'

export const metadata: Metadata = {
  title: 'Winners',
  description: IS_LIVE
    ? 'The biggest Wicked payouts, the deepest holders ever paid, and the wallets paid the most.'
    : 'Demo: the biggest simulated Wicked payouts, the deepest holders paid, and the wallets paid the most.',
}

export default function WinnersPage() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
      <p className={`font-mono text-[11px] tracking-wider uppercase ${IS_LIVE ? 'text-accent-text' : 'text-amber'}`}>{IS_LIVE ? 'Winners' : 'Demo winners'}</p>
      <h1 className="display mt-3 text-5xl font-semibold sm:text-6xl">Every payout, ranked.</h1>
      <p className="mt-4 max-w-xl text-ink-2">
        {IS_LIVE ? 'Every payout on every token.' : 'Every simulated payout on every demo token.'} The biggest, the deepest underwater when paid, and the
        wallets paid the most.
      </p>
      <div className="mt-12">
        <Winners />
      </div>
    </div>
  )
}
