'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { CoinArt } from '@/components/site/CoinArt'
import { CurrencySwitch, useMoney } from '@/components/site/Money'
import { useListing } from '@/data/hooks'
import { TOKEN_SUPPLY, type DemoToken } from '@/demo/tokens'
import { PRACTICE_RUN, pumpFunCoin, solscanAccount } from '@/live/public'
import { clock, shortAddress } from '@/lib/format'

const TABS = [
  { seg: '', label: 'Live' },
  { seg: '/payouts', label: 'Payouts' },
  { seg: '/stats', label: 'Stats' },
]

const DemoTag = () => <span className="rounded bg-amber/15 px-1.5 py-0.5 font-mono text-[11px] text-amber">demo token</span>
const PracticeTag = () => <span className="rounded bg-amber px-1.5 py-0.5 font-mono text-[11px] font-semibold text-abyss">not ours · do not buy</span>

export function TokenHeader({ token }: { token: DemoToken }) {
  const listing = useListing(token.slug)
  const path = usePathname()
  const money = useMoney()
  const base = `/t/${token.slug}`
  const m = listing?.market
  const progress = m ? 1 - m.displayMsLeft / (m.rules.roundMinutes * 60_000) : 0
  const holders = m ? (m.holderCount ?? m.ranked().filter(r => r.holder.balance > 0).length) : null
  const mint = 'mint' in token && typeof token.mint === 'string' ? token.mint : null

  // A round's share page is about that round: a single line of context, no dashboard.
  if (/^\/t\/[^/]+\/payouts\/[^/]+$/.test(path)) {
    return (
      <div className="border-b border-line">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
          <Link href={base} className="flex min-w-0 items-center gap-2.5 hover:text-white">
            <CoinArt ticker={token.ticker} hue={token.hue} size={28} />
            <span className="truncate font-semibold">{token.name}</span>
            <span className="font-mono text-sm text-ink-3">${token.ticker}</span>
          </Link>
          {!mint && <DemoTag />}
          {PRACTICE_RUN && <PracticeTag />}
          {m && (
            <Link href={base} className="ml-auto font-mono text-xs text-ink-2 hover:text-ink">
              Round {m.round} pays in <span className="text-amber tabular">{clock(m.displayMsLeft)}</span> →
            </Link>
          )}
        </div>
      </div>
    )
  }

  const winners = m?.rules.shares.length ?? 3
  const every = m ? (m.rules.roundMinutes === 60 ? 'hour' : `${m.rules.roundMinutes} minutes`) : '15 minutes'
  const stats: { label: string; value: string; note: string }[] = m
    ? [
        {
          label: 'Pot now',
          value: money.fmt(m.pot),
          note: PRACTICE_RUN ? `pretend, from $${token.ticker}’s trading fees` : mint ? 'from trading fees' : 'demo, from trading fees',
        },
        { label: PRACTICE_RUN ? 'Would have paid' : 'Paid to holders', value: money.fmt(m.paidOutSol), note: `in ${m.round - 1} ${m.round === 2 ? 'round' : 'rounds'}` },
        { label: 'Market cap', value: money.fmt(m.price * TOKEN_SUPPLY), note: money.other(m.price * TOKEN_SUPPLY) ?? '' },
        { label: 'Holders', value: String(holders), note: 'wallets with a bag' },
      ]
    : ['Pot now', PRACTICE_RUN ? 'Would have paid' : 'Paid to holders', 'Market cap', 'Holders'].map(label => ({ label, value: '–', note: '\u00a0' }))

  return (
    <div className="border-b border-line">
      <div className="mx-auto max-w-7xl px-4 pt-6 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <div className="flex min-w-0 items-center gap-3">
            <CoinArt ticker={token.ticker} hue={token.hue} size={44} />
            <div className="min-w-0">
              <h1 className="display text-2xl leading-tight font-semibold sm:text-3xl">{token.name}</h1>
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-sm text-ink-3">
                ${token.ticker}
                {token.platform && <span className="rounded bg-accent/20 px-1.5 py-0.5 text-[11px] text-accent-text">platform token</span>}
                {PRACTICE_RUN && <PracticeTag />}
                {mint ? (
                  <>
                    <a href={solscanAccount(mint)} target="_blank" rel="noopener noreferrer" className="text-[11px] text-ink-2 hover:text-ink hover:underline">
                      {shortAddress(mint)} ↗
                    </a>
                    {/* No link to where it's sold while it isn't our coin. */}
                    {!PRACTICE_RUN && (
                      <a href={pumpFunCoin(mint)} target="_blank" rel="noopener noreferrer" className="text-[11px] text-ink-2 hover:text-ink hover:underline">
                        pump.fun ↗
                      </a>
                    )}
                  </>
                ) : (
                  <DemoTag />
                )}
              </p>
            </div>
          </div>
          <CurrencySwitch />
        </div>

        <p className="mt-4 max-w-3xl text-base text-ink-2 sm:text-lg">
          {PRACTICE_RUN ? (
            <>
              A test on real trades: every {every} we work out which {winners === 1 ? 'holder' : `${winners} holders`} of this coin the pot <em className="not-italic text-amber">would</em> pay, the ones furthest below their average buy.
              Nothing is sent.
            </>
          ) : (
            <>
              Buy, hold and don&rsquo;t sell. Every {every} the pot pays the {winners === 1 ? 'holder' : `${winners} holders`} furthest below {winners === 1 ? 'its' : 'their'} average buy.
            </>
          )}
        </p>

        <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-[auto_repeat(4,minmax(0,1fr))] sm:gap-x-8">
          <div className="col-span-2 sm:col-span-1 sm:pr-4">
            <dt className="text-sm text-ink-3">Round {m?.round ?? '–'} {PRACTICE_RUN ? 'ends in' : 'pays in'}</dt>
            <dd className="font-mono text-4xl text-amber tabular">{m ? clock(m.displayMsLeft) : '–:––'}</dd>
            <dd className="mt-1.5 h-1 overflow-hidden rounded-full bg-line" aria-hidden>
              <span className="block h-full bg-amber transition-[width] duration-300" style={{ width: `${progress * 100}%` }} />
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

        <nav aria-label={`${token.name} sections`} className="mt-4 flex gap-1">
          {TABS.map(t => {
            const href = base + t.seg
            const on = path === href || (t.seg !== '' && path.startsWith(`${href}/`))
            return (
              <Link
                key={t.label}
                href={href}
                aria-current={on ? 'page' : undefined}
                className={`flex min-h-11 items-center border-b-2 px-3.5 text-[15px] font-semibold ${on ? 'border-accent text-ink' : 'border-transparent text-ink-3 hover:text-ink'}`}
              >
                {t.label}
              </Link>
            )
          })}
        </nav>
      </div>
    </div>
  )
}
