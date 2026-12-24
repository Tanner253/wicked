'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { CoinArt, mintOf } from '@/components/site/CoinArt'
import { X_NAME, XSign } from '@/components/site/FollowX'
import { CurrencySwitch, useMoney } from '@/components/site/Money'
import { AlertSwitch } from './AlertSwitch'
import { PotAmount } from './PotAmount'
import { PotFill } from './PotFill'
import { RoundFuse } from './RoundFuse'
import { TokenActions } from './TokenActions'
import { TokenBanner } from './TokenBanner'
import { useListing } from '@/data/hooks'
import { marketCap, settledRounds } from '@/data/view'
import type { DemoToken } from '@/demo/tokens'
import type { Rules } from '@/engine/rules'
import { graduationOf } from '@/live/graduation'
import { LAUNCHED, LIVE_TOKEN, OUR_TOKEN, PRACTICE_RUN, solscanAccount } from '@/live/public'
import { LINKS } from '@/lib/brand'
import { clock, shortAddress } from '@/lib/format'
import { stillNeeds } from '@/lib/pot-fill'
import { paysOrEnds } from '@/lib/why'

const TABS = [
  { seg: '', label: 'Live' },
  { seg: '/payouts', label: 'Payouts' },
  { seg: '/hands', label: 'Never sold' },
  { seg: '/stats', label: 'Stats' },
]

const DemoTag = () => <span className="rounded bg-amber/15 px-1.5 py-0.5 font-mono text-[11px] text-amber">demo token</span>
const PracticeTag = () => <span className="rounded bg-amber px-1.5 py-0.5 font-mono text-[11px] font-semibold text-abyss">not ours · do not buy</span>

/** `today` are the rules in force when the server drew the page: what it says until the live numbers arrive. */
export function TokenHeader({ token, site, today }: { token: DemoToken; site: string; today: Rules }) {
  const listing = useListing(token.slug)
  const path = usePathname()
  const money = useMoney()
  const base = `/t/${token.slug}`
  const m = listing?.market
  const left = m ? m.displayMsLeft / (m.rules.roundMinutes * 60_000) : null
  const late = m != null && m.displayMsLeft <= 60_000
  const holders = m ? (m.holderCount ?? m.ranked().filter(r => r.holder.balance > 0).length) : null
  const mint = mintOf(token)

  // A page made to be shared is about one round or one wallet: a single line of context, no dashboard.
  if (/^\/t\/[^/]+\/(payouts|hands)\/[^/]+$/.test(path)) {
    return (
      <div className="border-b border-line">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
          <Link href={base} className="flex min-w-0 items-center gap-2.5 hover:text-white">
            <CoinArt token={token} size={28} />
            <span className="truncate font-semibold">{token.name}</span>
            <span className="font-mono text-sm text-ink-3">${token.ticker}</span>
          </Link>
          {!mint && <DemoTag />}
          {PRACTICE_RUN && <PracticeTag />}
          {m && (
            <Link href={base} className="ml-auto font-mono text-xs text-ink-2 hover:text-ink">
              Round {m.round} {paysOrEnds(m)} in <span className="text-amber tabular">{clock(m.displayMsLeft)}</span> →
            </Link>
          )}
        </div>
      </div>
    )
  }

  const rules = m?.rules ?? today
  const winners = rules.shares.length
  const every = rules.roundMinutes === 60 ? 'hour' : `${rules.roundMinutes} minutes`
  const needs = m ? stillNeeds(m) : null
  const least = rules.minPotSol
  const stats: { label: string; value: React.ReactNode; note: React.ReactNode }[] = m
    ? [
        {
          label: 'Pot now',
          value: <PotAmount sol={m.pot} round={m.round} />,
          note: PRACTICE_RUN ? `pretend, from $${token.ticker}’s trading fees` : needs != null ? `of ${money.fmt(needs)} to pay` : !mint ? 'demo, from trading fees' : m.giftsSol ? 'from fees and gifts' : 'from trading fees',
        },
        { label: PRACTICE_RUN ? 'Would have paid' : 'Paid to holders', value: money.fmt(m.paidOutSol), note: `in ${settledRounds(m)} ${settledRounds(m) === 1 ? 'round' : 'rounds'}` },
        { label: 'Market cap', value: money.fmt(marketCap(m)), note: money.other(marketCap(m)) ?? '' },
        {
          label: 'Holders',
          value: String(holders),
          note: m.neverSold ? (
            <Link href={`${base}/hands`} className="-my-2 inline-block py-2 text-mint hover:underline">
              {m.neverSold} never sold →
            </Link>
          ) : (
            'wallets with a bag'
          ),
        },
      ]
    : ['Pot now', PRACTICE_RUN ? 'Would have paid' : 'Paid to holders', 'Market cap', 'Holders'].map(label => ({ label, value: '–', note: '\u00a0' }))

  return (
    <div className="border-b border-line">
      <div className="mx-auto max-w-7xl sm:px-6 sm:pt-6">
        <div className="md:grid md:grid-cols-[minmax(0,1fr)_20rem] md:gap-8 lg:grid-cols-[minmax(0,1fr)_27rem]">
          <TokenBanner token={token} market={m ?? null} className="max-h-40 w-full sm:rounded-xl md:order-last" />
          <div className="relative px-4 sm:px-0">
            <div className="flex min-w-0 items-center gap-3 pt-3 md:pt-0">
              <span className="-mt-12 shrink-0 self-start rounded-full border-4 border-abyss md:m-0 md:self-center md:border-0">
                <CoinArt token={token} size={64} />
              </span>
              <div className="min-w-0">
                <h1 className="display text-2xl leading-tight font-semibold sm:text-3xl">{token.name}</h1>
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-sm text-ink-3">
                  ${token.ticker}
                  {token.platform && <span className="rounded bg-accent/20 px-1.5 py-0.5 text-[11px] text-accent-text">platform token</span>}
                  {graduationOf(mint) && (
                    <Link href="/tokenomics#burns" title="It has its own trading pool now. See what was burned on the way." className="rounded bg-mint/15 px-1.5 py-0.5 text-[11px] text-mint hover:underline">
                      graduated
                    </Link>
                  )}
                  {PRACTICE_RUN && <PracticeTag />}
                  {mint ? (
                    <>
                      <a href={solscanAccount(mint)} target="_blank" rel="noopener noreferrer" className="text-[11px] text-ink-2 hover:text-ink hover:underline">
                        {shortAddress(mint)} ↗
                      </a>
                      {mint === OUR_TOKEN?.mint && (
                        <a href={LINKS.x} target="_blank" rel="noopener noreferrer" aria-label={`${X_NAME} on X`} className="relative inline-flex items-center gap-1 text-[11px] text-ink-2 before:absolute before:-inset-x-1 before:-inset-y-2.5 hover:text-ink hover:underline">
                          <XSign size={10} />
                          {X_NAME} ↗
                        </a>
                      )}
                    </>
                  ) : (
                    <DemoTag />
                  )}
                </p>
              </div>
            </div>
            <p className="mt-3 max-w-3xl text-base text-ink-2 sm:text-lg md:mt-4">
              {PRACTICE_RUN ? (
                <>
                  This is what a listing on Wicked looks like, tested on another project&rsquo;s real trades. Every {every} we work out which {winners === 1 ? 'holder' : `${winners} holders`} the pot{' '}
                  <em className="text-amber not-italic">would</em> pay: the ones furthest below their average buy. Nothing is sent.
                </>
              ) : (
                <>
                  Buy, hold and don&rsquo;t sell. {m?.holdsBack === 'high' ? 'After a new all-time high, the pot' : least > 0 ? `Once the pot holds ${least} SOL, the next 0:00` : `Every ${every} the pot`} pays {winners === 1 ? 'the holder' : `up to ${winners} holders`} furthest below{' '}
                  {winners === 1 ? 'its' : 'their'} average buy.
                </>
              )}
            </p>
            {/* No link to where it's sold while it isn't our coin. */}
            {mint && !PRACTICE_RUN && <TokenActions token={token} mint={mint} market={m ?? null} url={site + base} />}
          </div>
        </div>

        <div className="px-4 sm:px-0">
          <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-[auto_repeat(4,minmax(0,1fr))] sm:gap-x-8">
            <div className="col-span-2 sm:col-span-1 sm:pr-4">
              <dt className="text-sm text-ink-3">Round {m?.round ?? '–'} {paysOrEnds(m)} in</dt>
              <dd className={`font-mono text-4xl tabular ${late ? 'text-red-text' : 'text-amber'}`}>{m ? clock(m.displayMsLeft) : '–:––'}</dd>
              <dd>
                {/* A new round is a new fuse: it starts whole, it doesn't grow back. */}
                <RoundFuse key={m?.round ?? 0} left={left} late={late} />
              </dd>
            </div>
            {stats.map(x => (
              <div key={x.label} className="border-l border-line pl-4">
                <dt className="text-sm text-ink-3">{x.label}</dt>
                <dd className="font-mono text-2xl tabular">{x.value}</dd>
                <dd className="text-xs text-ink-3">{x.note}</dd>
              </div>
            ))}
          </dl>
          {m && (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t border-line pt-4">
              <PotFill market={m} className="min-w-0 flex-1 basis-80" />
              {LAUNCHED && token.slug === LIVE_TOKEN?.slug && <AlertSwitch locked={m.holdsBack === 'high'} />}
            </div>
          )}

          <div className="mt-4 flex items-center justify-between gap-1.5 sm:gap-2">
            <nav aria-label={`${token.name} sections`} className="-ml-1.5 flex min-w-0 overflow-x-auto [scrollbar-width:none] sm:ml-0">
              {TABS.map(t => {
                const href = base + t.seg
                const on = path === href || (t.seg !== '' && path.startsWith(`${href}/`))
                return (
                  <Link
                    key={t.label}
                    href={href}
                    aria-current={on ? 'page' : undefined}
                    className={`flex min-h-11 items-center border-b-2 px-1.5 text-sm font-semibold whitespace-nowrap sm:px-3.5 sm:text-[15px] ${on ? 'border-accent text-ink' : 'border-transparent text-ink-3 hover:text-ink'}`}
                  >
                    {t.label}
                  </Link>
                )
              })}
            </nav>
            <CurrencySwitch />
          </div>
        </div>
      </div>
    </div>
  )
}
