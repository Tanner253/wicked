import type { Metadata } from 'next'
import { pageMeta } from '@/lib/page-meta'
import { listingsOpen } from '@/live/listings-config'
import { IS_LIVE, PRACTICE_RUN } from '@/live/public'
import { TokenTable } from '@/components/token/TokenTable'
import { LISTED } from '@/data/tokens'

export const metadata: Metadata = pageMeta(
  'Tokens',
  IS_LIVE
    ? 'Every token with a Wicked pot: what is in its pot, what it has paid its holders, its market cap and when it pays next.'
    : 'Demo: simulated tokens running the real Wicked rules. What is in each pot, what it has paid its holders, and when it pays next.',
  '/tokens',
)

/** One coin with a pot, until other projects can list theirs: nothing to pick from yet. */
const ONLY = IS_LIVE && !PRACTICE_RUN && !listingsOpen() && LISTED.length === 1 ? LISTED[0] : null

export default function TokensPage() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
      <p className="font-mono text-[11px] tracking-wider text-accent-text uppercase">Catalog</p>
      <h1 className="display mt-3 text-5xl font-semibold sm:text-6xl">{PRACTICE_RUN ? 'One test listing.' : ONLY ? 'One pot so far.' : IS_LIVE ? 'Every pot, live.' : 'Every pot, simulated.'}</h1>
      <p className="mt-4 max-w-xl text-ink-2">{ONLY ? `$${ONLY.ticker} is the first. Listings for other coins aren’t open yet, and each will run its own rounds here.` : <>{PRACTICE_RUN ? 'Another project’s coin on its real trades, with a pretend pot. They didn’t list it here. Do not buy it for us.' : IS_LIVE ? 'Each token has its own pot and its own rounds.' : 'These demo tokens run on simulated trades with the real rules.'} Pick one to see who is underwater and who gets paid next.</>}</p>
      <div className="mt-10">
        <TokenTable />
      </div>
    </div>
  )
}
