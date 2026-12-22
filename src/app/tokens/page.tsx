import type { Metadata } from 'next'
import { IS_LIVE, PRACTICE_RUN } from '@/live/public'
import { TokenTable } from '@/components/token/TokenTable'

export const metadata: Metadata = {
  title: 'Tokens',
  description: IS_LIVE
    ? 'Every token with a Wicked pot: when it pays next, how big the pot is and how far down first place is.'
    : 'Demo: simulated tokens running the real Wicked rules. When each pays next, its pot, and how far down first place is.',
}

export default function TokensPage() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
      <p className="font-mono text-[11px] tracking-wider text-accent-text uppercase">Catalog</p>
      <h1 className="display mt-3 text-5xl font-semibold sm:text-6xl">{PRACTICE_RUN ? 'One test listing.' : IS_LIVE ? 'Every pot, live.' : 'Every pot, simulated.'}</h1>
      <p className="mt-4 max-w-xl text-ink-2">{PRACTICE_RUN ? 'Another project’s coin on its real trades, with a pretend pot. They didn’t list it here. Do not buy it for us.' : IS_LIVE ? 'Each token runs its own rounds.' : 'These demo tokens run on simulated trades with the real rules.'} Pick one to see who is underwater and who gets paid next.</p>
      <div className="mt-10">
        <TokenTable />
      </div>
    </div>
  )
}
