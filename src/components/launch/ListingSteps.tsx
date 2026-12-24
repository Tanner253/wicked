import { LISTING_BURN_WICK } from '@/engine/listing'
import { MIN_SHARE_BPS, STARTER_SOL } from '@/live/listing-public'
import './listing-steps.css'

/** The same steps the coin's own page ticks off one by one (ListingStatus.tsx), before anybody has to begin. */
const STEPS = [
  ['Sign your settings', 'With the wallet that controls the coin’s creator fees. It’s free, sends no transaction, and the coin gets a payout wallet of its own.'],
  [`Burn ${LISTING_BURN_WICK.toLocaleString('en-US')} $WICK`, 'Once. Your wallet does it from this site, or you paste the transaction.'],
  ['Share your creator fees', `On pump.fun, with that payout wallet: all of them, or at least ${MIN_SHARE_BPS / 100}%. Add ${STARTER_SOL} SOL for network fees.`],
  ['Round 1 starts by itself', 'Your coin gets its own page, chart and pot. Once the pot is full, the next 0:00 pays whoever is in line.'],
]

export function ListingSteps() {
  return (
    <section aria-labelledby="steps-heading">
      <h2 id="steps-heading" className="font-mono text-[11px] tracking-wider text-ink-3 uppercase">
        What happens then
      </h2>
      <ol className="steps mt-4">
        {STEPS.map(([title, body], i) => (
          <li key={title}>
            <span aria-hidden className="steps-n">
              {i + 1}
            </span>
            <h3 className="font-semibold">{title}</h3>
            <p className="mt-0.5 max-w-lg text-sm text-ink-2">{body}</p>
          </li>
        ))}
      </ol>
    </section>
  )
}
