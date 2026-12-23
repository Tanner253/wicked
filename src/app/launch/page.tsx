import type { Metadata } from 'next'
import { pageMeta } from '@/lib/page-meta'
import Link from 'next/link'
import { LaunchForm } from '@/components/launch/LaunchForm'
import { StartListing } from '@/components/launch/StartListing'
import { HOLDERS_PCT } from '@/components/tokenomics/SplitBar'
import { LISTING_BURN_WICK } from '@/engine/listing'
import { DEFAULT_RULES } from '@/engine/rules'
import { listingsOpen } from '@/live/listings-config'

/** LISTINGS_OPEN and everything it needs. Read when the site is built, like every setting on Vercel. */
const OPEN = listingsOpen()

export const metadata: Metadata = pageMeta(
  'List a token',
  OPEN
    ? 'Share your pump.fun creator fees with a Wicked pot that pays your deepest holders every round. You keep your keys.'
    : 'How listing will work: share your pump.fun creator fees with a Wicked pot that pays your deepest holders every round. Listings are not open yet.',
  '/launch',
)

const WHY = [
  ['Your holders get a reason to stay', `${HOLDERS_PCT}% of each payout goes to holders who are down and never sold. One sale and they’re out of line.`],
  ['You pick how it pays', 'How many winners, how the pot is split and how often. The rules against cheating are the same for everyone.'],
  ['You keep your keys', `You share your creator fees on pump.fun from your own wallet. Listing ${OPEN ? 'burns' : 'will burn'} ${LISTING_BURN_WICK.toLocaleString('en-US')} $WICK, once. After that it costs ${DEFAULT_RULES.burnPct + DEFAULT_RULES.platformPct}% of payouts: ${DEFAULT_RULES.burnPct}% buys and burns $WICK, ${DEFAULT_RULES.platformPct}% runs Wicked.`],
]

export default function LaunchPage() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
      <p className="font-mono text-[11px] tracking-wider text-accent-text uppercase">For creators</p>
      <h1 className="display mt-3 max-w-3xl text-5xl font-semibold sm:text-6xl">List your token. Pay the people who stayed.</h1>
      <p className="mt-4 max-w-xl text-ink-2">
        {OPEN ? 'Your' : 'Listings aren\u2019t open yet. This is how it will work: your'} creator fees become a pot, and every round it pays the holders who rode the dip without selling.
      </p>
      {OPEN && (
        <div className="mt-10">
          <StartListing />
        </div>
      )}
      <ul className="mt-10 grid gap-8 sm:grid-cols-3">
        {WHY.map(([head, body]) => (
          <li key={head} className="border-t-2 border-accent pt-3">
            <h2 className="font-semibold">{head}</h2>
            <p className="mt-1 text-sm text-ink-2">{body}</p>
          </li>
        ))}
      </ul>
      <Link href="/tokenomics" className="mt-3 inline-flex min-h-11 items-center font-mono text-xs text-accent-text hover:underline">
        Where every fee goes →
      </Link>
      {!OPEN && (
        <div className="mt-12">
          <LaunchForm />
        </div>
      )}
    </div>
  )
}
