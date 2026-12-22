'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { CoinArt } from '@/components/site/CoinArt'
import { useListing } from '@/data/hooks'
import { describeRules } from '@/engine/listing'
import { TOKEN_SUPPLY, type DemoToken } from '@/demo/tokens'
import { PRACTICE_RUN, pumpFunCoin, solscanAccount } from '@/live/public'
import { clock, shortAddress, sol } from '@/lib/format'

const TABS = [
  { seg: '', label: 'Board' },
  { seg: '/payouts', label: 'Payouts' },
  { seg: '/stats', label: 'Stats' },
]

const DemoTag = () => <span className="rounded bg-amber/15 px-1.5 py-0.5 font-mono text-[11px] text-amber">demo token</span>
const PracticeTag = () => <span className="rounded bg-amber px-1.5 py-0.5 font-mono text-[11px] font-semibold text-abyss">not ours · do not buy</span>

export function TokenHeader({ token }: { token: DemoToken }) {
  const listing = useListing(token.slug)
  const path = usePathname()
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

  const minor: [string, string][] = [
    ['Holders', holders != null ? String(holders) : '–'],
    ['Market cap', m ? `${sol(m.price * TOKEN_SUPPLY, 1)} SOL` : '–'],
    [PRACTICE_RUN ? 'Would have paid' : 'Paid out', m ? `${sol(m.paidOutSol, 2)} SOL` : '–'],
  ]

  return (
    <div className="border-b border-line">
      <div className="mx-auto max-w-7xl px-4 pt-10 sm:px-6">
        <div className="flex flex-wrap items-center gap-4">
          <CoinArt ticker={token.ticker} hue={token.hue} size={56} />
          <div className="min-w-0">
            <h1 className="display text-4xl font-semibold sm:text-5xl">{token.name}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-2 font-mono text-sm text-ink-3">
              ${token.ticker}
              {token.platform && <span className="rounded bg-accent/20 px-1.5 py-0.5 text-[11px] text-accent-text">platform token</span>}
              {PRACTICE_RUN && <PracticeTag />}
              {mint ? (
                <>
                  <a href={solscanAccount(mint)} target="_blank" rel="noopener noreferrer" className="rounded bg-mint/10 px-1.5 py-0.5 text-[11px] text-mint hover:underline">
                    mint {shortAddress(mint)} ↗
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
        <p className="mt-3 max-w-2xl text-ink-2">{token.tagline}</p>
        {m && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="font-mono text-[11px] tracking-wider text-ink-3 uppercase">How it pays</span>
            <ul className="flex flex-wrap gap-1.5 font-mono text-xs text-ink-2">
              {describeRules(m.rules).map(label => (
                <li key={label} className="rounded border border-line px-2 py-1">
                  {label}
                </li>
              ))}
            </ul>
            <Link href="/how-it-works#listing" className="font-mono text-xs text-accent-text hover:underline">
              set by the listing
            </Link>
          </div>
        )}

        <dl className="mt-8 flex flex-wrap items-end gap-x-10 gap-y-6">
          <div>
            <dt className="font-mono text-[11px] tracking-wider text-ink-3 uppercase">Round {m?.round ?? '–'} pays in</dt>
            <dd className="mt-1 font-mono text-4xl text-amber tabular sm:text-5xl">{m ? clock(m.displayMsLeft) : '–:––'}</dd>
          </div>
          <div>
            <dt className="font-mono text-[11px] tracking-wider text-ink-3 uppercase">Pot</dt>
            <dd className="mt-1 font-mono text-4xl tabular sm:text-5xl">
              {m ? sol(m.pot) : '–'} <span className="text-xl text-ink-3">SOL</span>
            </dd>
          </div>
          <div className="flex flex-wrap gap-x-8 gap-y-3 lg:ml-auto">
            {minor.map(([label, value]) => (
              <div key={label} className="border-l border-line pl-4">
                <dt className="font-mono text-[11px] tracking-wider text-ink-3 uppercase">{label}</dt>
                <dd className="mt-1 font-mono text-lg tabular">{value}</dd>
              </div>
            ))}
          </div>
        </dl>
        <div className="mt-6 flex items-center gap-3 font-mono text-[11px] text-ink-3" aria-hidden>
          <span>round {m?.round ?? '–'}</span>
          <div className="h-0.5 flex-1 overflow-hidden rounded-full bg-line">
            <div className="h-full bg-accent transition-[width] duration-300" style={{ width: `${progress * 100}%` }} />
          </div>
          <span className="text-amber">0:00</span>
        </div>

        <nav aria-label={`${token.name} sections`} className="mt-2 flex gap-1">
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
