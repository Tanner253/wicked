import { LIVE_TOKEN } from '@/live/public'

/** Stays on screen on every page of a practice run: whose coin this is, and that nobody should buy it for us. */
export function PracticeStrip() {
  return (
    <div className="bg-amber text-abyss">
      <p className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 px-4 py-1.5 text-sm leading-snug font-semibold sm:px-6">
        <strong className="display text-base font-extrabold tracking-tight uppercase">Test listing: do not buy</strong>
        <span>
          ${LIVE_TOKEN?.ticker} is another project&rsquo;s coin. They didn&rsquo;t list it here, it isn&rsquo;t $WICK, and the pot is pretend.
        </span>
      </p>
    </div>
  )
}
