'use client'

import Link from 'next/link'
import { useMoney } from '@/components/site/Money'
import { BAGHOLDER } from '@/components/site/Bagholder'
import { useListing } from '@/data/hooks'
import { FEATURED_SLUG } from '@/data/tokens'
import { lastPaidOf, settledRounds, type MarketView } from '@/data/view'
import { clock, depth } from '@/lib/format'
import { ropeAt } from '@/lib/hero-fuse'
import { nextInLine } from '@/lib/next-in-line'
import { LockedRoad } from '@/components/token/PotFill'
import { stillNeeds } from '@/lib/pot-fill'
import { isPractice } from '@/lib/practice-finish'
import { paysOrEnds, qualifying } from '@/lib/why'
import './hero-round.css'

const dip = (away: number) => (away >= 10 ? `${Math.round(away)}%` : depth(away))

/** The round that ended is still being looked at: nobody knows yet who it pays. */
const checking = (m: MarketView) => m.round > 1 && settledRounds(m) < m.round - 1

/** The poster with its fuse as the round's clock: it burns down to the stick at 0:00. */
export function HeroFuse({ className = '' }: { className?: string }) {
  const m = useListing(FEATURED_SLUG)?.market
  const left = !m ? 1 : checking(m) ? 0 : m.displayMsLeft / (m.rules.roundMinutes * 60_000)
  const { path, tip } = ropeAt(left)
  const late = m != null && !checking(m) && m.displayMsLeft <= 60_000
  return (
    <svg viewBox="330 -450 540 2030" className={`hero-fuse ${className}`} aria-hidden>
      <path d="M640 1424L860 1488V1560H716L468 1463Z" className="fill-accent" />
      <image href="/brand/intro-stick.webp" x={396} y={380} width={232} height={1088} />
      <path d={BAGHOLDER} transform="translate(684 1341) scale(0.868)" className="fill-ink" />
      {left > 0 && (
        <g fill="none" strokeLinecap="round">
          <path d={path} className="stroke-abyss" strokeWidth={50} />
          <path d={path} className="stroke-ink" strokeWidth={36} />
          <path d={path} className="stroke-red" strokeWidth={36} strokeLinecap="butt" strokeDasharray="20 26" />
        </g>
      )}
      <g transform={`translate(${tip[0]} ${tip[1]})`}>
        <image href="/brand/intro-flame.webp" x={-130} y={-255} width={288} height={369} className={`hf-flame ${late ? 'late' : ''}`} />
      </g>
    </svg>
  )
}

/** The round under way, in the homepage's first screen: time, pot and who is in line. */
export function HeroNumbers({ className = '' }: { className?: string }) {
  const m = useListing(FEATURED_SLUG)?.market
  const money = useMoney()
  const n = m ? qualifying(m) : 0
  const first = m && n === 0 ? nextInLine(m.ranked(), m.price)[0] : undefined
  const busy = m != null && checking(m)
  const needs = m ? stillNeeds(m) : null
  const paid = m && lastPaidOf(m)
  const minutes = m ? Math.ceil(m.displayMsLeft / 60_000) : 0
  return (
    <div className={className}>
      <Link
        href={`/t/${FEATURED_SLUG}`}
        className="group block"
        aria-label={!m ? 'See the live round' : busy ? `Round ${m.round - 1} is over, checking who gets paid. See the live round.` : `Round ${m.round} ends in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}, ${money.fmt(m.pot)} ${needs != null ? `of the ${money.fmt(needs)} the pot pays from` : 'in the pot'}. See the live round.`}
      >
        <p className="font-mono text-[11px] tracking-wider text-ink-3 uppercase">{!m ? 'The round under way' : busy ? `Round ${m.round - 1} is over` : `Round ${m.round} ${paysOrEnds(m)} in`}</p>
        <div className="mt-1 flex flex-wrap items-center gap-x-5 gap-y-1">
          <p className={`display text-5xl leading-none font-semibold tabular lg:text-[3.4rem] ${m && !busy && m.displayMsLeft <= 60_000 ? 'text-red-text' : 'text-amber'}`}>
            {!m ? '–' : busy ? <span className="text-2xl lg:text-3xl">Checking who gets paid</span> : clock(m.displayMsLeft)}
          </p>
          <p className="text-[15px] leading-snug text-ink-2">
            <span className="block">
              <span className="font-semibold text-ink tabular">{m ? money.fmt(m.pot) : '–'}</span> {needs != null ? `of the ${money.fmt(needs)} it pays from` : 'in the pot'}
            </span>
            {m?.holdsBack === 'high' && !busy && <span className="block">Payouts paused until a new all-time high</span>}
            {!m?.holdsBack && !busy && <span className={`block ${n > 0 ? 'font-semibold text-mint' : ''}`}>{!m ? 'Looking who is in line' : n > 0 ? `${n} in line if the price stays` : first && first.away >= 0.05 ? needs == null ? `Pays if the price dips ${dip(first.away)}` : `A ${dip(first.away)} dip puts the first in line` : 'Nobody in line right now'}</span>}
          </p>
        </div>
        {m && <LockedRoad market={m} className="short mt-3 max-w-sm" />}
      </Link>
      <div className="mt-1 flex flex-wrap gap-x-6">
        {m && !busy && m.results[0] && isPractice(m.results[0]) && (
          <Link href={`/t/${FEATURED_SLUG}/payouts/${m.results[0].round}`} prefetch={false} className="inline-flex min-h-11 items-center text-sm text-ink-2 hover:text-ink">
            <span>
              Round {m.results[0].round} practice finish: <span className="font-semibold text-amber">{m.results[0].small!.inLine} in line</span>{' '}
              <span className="whitespace-nowrap text-accent-text">see who →</span>
            </span>
          </Link>
        )}
        {/* Fresh, the last payout is the news. Once many rounds have rolled over since, all of them together say more. */}
        {m?.lastPaid && m.paidWallets ? (
          <Link href="/winners" className="inline-flex min-h-11 items-center text-sm text-ink-2 hover:text-ink">
            <span>
              Paid so far: <span className="font-semibold text-mint">{money.fmt(m.paidOutSol)}</span> to {m.paidWallets} {m.paidWallets === 1 ? 'wallet' : 'wallets'}{' '}
              <span className="whitespace-nowrap text-accent-text">see who →</span>
            </span>
          </Link>
        ) : paid && (
          <Link href={`/t/${FEATURED_SLUG}/payouts/${paid.round}`} className="inline-flex min-h-11 items-center text-sm text-ink-2 hover:text-ink">
            <span>
              Last paid: <span className="font-semibold text-mint">{money.fmt(paid.winners.reduce((s, w) => s + w.sol, 0))}</span> to {paid.winners.length === 1 ? '1 holder' : `${paid.winners.length} holders`}{' '}
              <span className="whitespace-nowrap text-accent-text">see it →</span>
            </span>
          </Link>
        )}
      </div>
    </div>
  )
}
