import type { Metadata } from 'next'
import { pageMeta } from '@/lib/page-meta'
import Link from 'next/link'
import { BurnLog } from '@/components/tokenomics/BurnLog'
import { BurnTotals } from '@/components/tokenomics/BurnTotals'
import { FeeFlow } from '@/components/tokenomics/FeeFlow'
import { HOLDERS_PCT } from '@/components/tokenomics/SplitBar'
import { rulesInForce } from '@/data/token-rules'
import { FEATURED_SLUG } from '@/data/tokens'
import { LISTING_BURN_WICK, rulesFor, WICK_FEE_BURN_PCT, wickRules } from '@/engine/listing'
import { DEFAULT_RULES } from '@/engine/rules'
import { listingsOpen } from '@/live/listings-config'
import { IS_LIVE, LAUNCHED, PRACTICE_RUN } from '@/live/public'

const { burnPct, platformPct } = DEFAULT_RULES

export const metadata: Metadata = pageMeta(
  'Tokenomics',
  `Where every fee goes: ${HOLDERS_PCT}% of each payout to holders, ${burnPct}% buys $WICK and burns it, ${platformPct}% runs Wicked. ${WICK_FEE_BURN_PCT}% of $WICK’s own fees are burned first.`,
  '/tokenomics',
)

const BURN: { q: string; a: string }[] = [
  {
    q: 'What feeds it',
    a: `${WICK_FEE_BURN_PCT}% of $WICK’s own creator fees, taken before its pot fills. And ${burnPct}% of every payout, whichever token paid it.`,
  },
  { q: 'When it buys', a: 'Once 0.2 SOL has built up. Buying with cents would mostly pay swap fees.' },
  { q: 'What it does', a: 'Buys $WICK on the open market, then burns exactly what it bought. Both steps are transactions anyone can look up.' },
  { q: 'What it can’t do', a: 'Promise a price. Burning lowers the supply, nothing more.' },
]

const hold = (roundMinutes: number) => [
  ['Get paid for staying', `Down and never sold? You’re in line for the pot when a ${roundMinutes}-minute round ends. The deepest are paid first.`],
  ['Fewer tokens over time', 'No more $WICK can ever be made, and every burn is permanent.'],
  ['Other tokens burn $WICK too', `When a listed token pays its holders, ${burnPct}% of that payout buys and burns $WICK.`],
]
const LIST = [
  ['A reason not to sell', `${HOLDERS_PCT}% of each payout goes to holders who are down and never sold. One sale and they’re out.`],
  ['You pick how it pays', 'How many winners, how the pot is split, how often. The rules against cheating stay the same for everyone.'],
  ['No keys, one burn', `You share your creator fees from your own wallet on pump.fun. Listing ${listingsOpen() ? 'burns' : 'will burn'} ${LISTING_BURN_WICK.toLocaleString('en-US')} $WICK, once. After that the cost is ${burnPct + platformPct}% of what gets paid out.`],
]

const SUPPLY: [string, string][] = [
  ['Supply at launch', '1,000,000,000, the same as every pump.fun coin'],
  ['New tokens', 'None. pump.fun gives up the right to make more'],
  ['Never paid from the pot', 'The wallet that launches the coin, the payout wallet, the platform wallet and any team wallet we name'],
  ['Who holds the pot', 'A wallet we run, so you’re trusting us with it. Its address is public and every payout can be checked'],
]

const eyebrow = 'font-mono text-[11px] tracking-wider uppercase'

export default async function TokenomicsPage() {
  const { roundMinutes } = await rulesInForce()
  return (
    <div>
      <div className="mx-auto max-w-7xl px-4 pt-12 sm:px-6">
        <p className={`${eyebrow} text-accent-text`}>Tokenomics</p>
        <h1 className="display mt-3 max-w-4xl text-5xl leading-[0.95] font-semibold sm:text-7xl">Every trade pays holders and burns $WICK.</h1>
        <p className="mt-5 max-w-2xl text-lg text-ink-2">
          Trading on pump.fun pays a small creator fee. Usually the creator keeps it. Here it goes to the holders who are down the most, and part of it takes
          $WICK out of supply for good.
        </p>
        {LAUNCHED ? (
          <BurnTotals />
        ) : (
          <p className="mt-6 max-w-2xl border-l-2 border-amber pl-4 text-sm text-ink-2">
            $WICK hasn&rsquo;t launched. Nothing has been paid or burned on-chain yet: these are the rules the code runs, not results.
          </p>
        )}

        <section aria-labelledby="flow-heading" className="mt-14">
          <h2 id="flow-heading" className="display text-3xl font-semibold sm:text-4xl">
            Follow 1 SOL of fees
          </h2>
          <div className="mt-6">
            <FeeFlow
              cases={[
                { id: 'wick', label: '$WICK’s own fees', rules: wickRules() },
                { id: 'listed', label: 'A listed token’s fees', rules: rulesFor() },
              ]}
            />
          </div>
        </section>
      </div>

      <section aria-labelledby="burn-heading" className="on-cream mt-20 bg-ink py-16 text-abyss sm:py-20">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 sm:px-6 lg:grid-cols-[1fr_1.5fr]">
          <h2 id="burn-heading" className="display text-5xl leading-[0.95] font-semibold sm:text-6xl">
            How the burn works
          </h2>
          <dl className="grid gap-x-10 gap-y-8 sm:grid-cols-2">
            {BURN.map(x => (
              <div key={x.q} className="border-t-2 border-red pt-3">
                <dt className="text-lg font-semibold">{x.q}</dt>
                <dd className="mt-1 text-abyss/80">{x.a}</dd>
              </div>
            ))}
          </dl>
        </div>
        {LAUNCHED && (
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <BurnLog />
          </div>
        )}
      </section>

      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="mt-20 grid gap-14 lg:grid-cols-2 lg:gap-16">
          <Reasons id="hold" title="If you hold $WICK" rows={hold(roundMinutes)} link={{ href: `/t/${FEATURED_SLUG}`, label: PRACTICE_RUN ? 'Watch the practice run' : IS_LIVE ? 'See who’s in line now' : 'Watch the demo' }} />
          <Reasons
            id="list"
            title="If you list your token"
            rows={LIST}
            note={listingsOpen() ? undefined : 'Listings aren’t open yet.'}
            link={{ href: '/launch', label: 'See how listing works' }}
          />
        </div>

        <section aria-labelledby="supply-heading" className="mt-20">
          <h2 id="supply-heading" className="display text-3xl font-semibold sm:text-4xl">
            Supply and who’s in charge
          </h2>
          <dl className="mt-6 divide-y divide-line border-y border-line">
            {SUPPLY.map(([k, v]) => (
              <div key={k} className="grid gap-1 py-4 sm:grid-cols-[16rem_1fr] sm:gap-6">
                <dt className="font-semibold">{k}</dt>
                <dd className="text-ink-2">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-6 max-w-2xl text-sm text-ink-3">
            You only get paid after losing, and a payout rarely covers the loss. Memecoins are volatile and can go to zero.{' '}
            <Link href="/how-it-works" className="text-accent-text hover:underline">
              Read the full rules
            </Link>
          </p>
        </section>
      </div>
    </div>
  )
}

function Reasons({ id, title, rows, note, link }: { id: string; title: string; rows: string[][]; note?: string; link: { href: string; label: string } }) {
  return (
    <section aria-labelledby={`${id}-heading`}>
      <h2 id={`${id}-heading`} className="display text-3xl font-semibold sm:text-4xl">
        {title}
      </h2>
      <ul className="mt-6 grid gap-6">
        {rows.map(([head, body]) => (
          <li key={head} className="border-t-2 border-accent pt-3">
            <h3 className="text-lg font-semibold">{head}</h3>
            <p className="mt-1 text-ink-2">{body}</p>
          </li>
        ))}
      </ul>
      <p className="mt-6 text-sm text-ink-3">
        {note}{' '}
        <Link href={link.href} className="inline-flex min-h-11 items-center text-accent-text hover:underline">
          {link.label} →
        </Link>
      </p>
    </section>
  )
}
