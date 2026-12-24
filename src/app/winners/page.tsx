import type { Metadata } from 'next'
import { pageMeta } from '@/lib/page-meta'
import { IS_LIVE, LAUNCHED, PRACTICE_RUN } from '@/live/public'
import { AlertSwitch } from '@/components/token/AlertSwitch'
import { Winners } from '@/components/token/Winners'

export const metadata: Metadata = pageMeta(
  'Winners',
  IS_LIVE
    ? 'The biggest Wicked payouts, the deepest holders ever paid, and the wallets paid the most.'
    : 'Demo: the biggest simulated Wicked payouts, the deepest holders paid, and the wallets paid the most.',
  '/winners',
)

export default function WinnersPage() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
      <p className={`font-mono text-[11px] tracking-wider uppercase ${LAUNCHED ? 'text-accent-text' : 'text-amber'}`}>{PRACTICE_RUN ? 'Practice winners' : IS_LIVE ? 'Winners' : 'Demo winners'}</p>
      <h1 className="display mt-3 text-5xl font-semibold sm:text-6xl">{PRACTICE_RUN ? 'Every payout we would have made.' : IS_LIVE ? 'Who got paid.' : 'Every payout, ranked.'}</h1>
      <p className="mt-4 max-w-xl text-ink-2">
        {PRACTICE_RUN
          ? 'Worked out on another project’s real trades. Nobody was paid: the biggest amounts, the deepest wallets, and the ones picked most.'
          : `${IS_LIVE ? 'The biggest payouts' : 'Every simulated payout on every demo token. The biggest'}, the deepest underwater when paid, and the wallets paid the most.`}
      </p>
      {LAUNCHED && <AlertSwitch className="mt-6 min-h-11" />}
      <div className="mt-12">
        <Winners />
      </div>
    </div>
  )
}
