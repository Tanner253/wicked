'use client'

import Link from 'next/link'
import type { CSSProperties } from 'react'
import { ShareX } from '@/components/site/ShareX'
import { ago, depth, ordinal, shortAddress, sol } from '@/lib/format'
import { setMyWallet, useMyWallet } from '@/lib/my-wallet'
import { paidPost, sticks, times, type PaidWallet as Paid } from '@/lib/paid-wallet'
import { SITE_URL } from '@/lib/site'
import { solscanAccount, solscanTx } from '@/live/public'
import './paid-wallet.css'

const PLAIN = 'inline-flex min-h-11 items-center justify-center rounded-lg border border-line-strong px-5 font-semibold hover:border-ink-3'

/** What the pot paid one wallet: the total, a stick for each payout, and where to check every one. */
export function PaidWallet({ paid, slug, ticker }: { paid: Paid; slug: string; ticker: string }) {
  const mine = useMyWallet() === paid.wallet
  const n = paid.rounds.length
  const bars = sticks(paid.rounds)
  const page = `/t/${slug}/paid/${paid.wallet}`
  const picture = `${page}/opengraph-image`
  const share = (
    <ShareX text={paidPost(paid, mine ? null : shortAddress(paid.wallet), ticker)} url={`${SITE_URL}${page}`} picture={picture} className="inline-flex min-h-11 items-center justify-center rounded-lg bg-accent px-5 font-semibold text-white hover:bg-accent-2">
      Share on X
    </ShareX>
  )
  return (
    <article className="grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1fr)_440px] lg:grid-rows-[auto_1fr]">
      <header className="lg:col-start-1 lg:row-start-1">
        <Link href="/winners" className="inline-flex min-h-11 items-center font-mono text-xs text-accent-text hover:underline">
          ← Who got paid
        </Link>
        <p className="mt-6 font-mono text-[11px] tracking-wider text-ink-3 uppercase">
          #{paid.place} of {paid.wallets} paid wallets
        </p>
        <h1 className="display mt-2 text-4xl font-semibold sm:text-5xl">{n === 1 ? 'Got wicked. Got paid.' : <><span className="block">Got wicked {times(n)}.</span> <span className="block">Got paid {times(n)}.</span></>}</h1>
        <p className="mt-5 font-mono">
          <span className="block text-5xl text-mint tabular sm:text-6xl">+{sol(paid.sol)} SOL</span>
          <span className="mt-1 flex flex-wrap items-center gap-x-4 text-sm text-ink-3">
            <span>
              {mine && <b className="font-sans font-semibold text-ink">You </b>}
              <a href={solscanAccount(paid.wallet)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-accent-text hover:underline">
                {shortAddress(paid.wallet)} ↗
              </a>
            </span>
            {paid.neverSold && (
              <Link prefetch={false} href={`/t/${slug}/hands/${paid.wallet}`} className="inline-flex min-h-11 items-center text-mint hover:underline">
                still never sold →
              </Link>
            )}
          </span>
        </p>
      </header>

      <aside className="lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-start">
        <p className="mb-2 font-mono text-[11px] tracking-wider text-ink-3 uppercase">Share card</p>
        {/* eslint-disable-next-line @next/next/no-img-element -- the card is already a rendered PNG; resizing it would blur the type */}
        <img src={picture} width={1200} height={630} alt={`Share card: ${sol(paid.sol)} SOL paid to ${shortAddress(paid.wallet)}`} className="block h-auto w-full rounded-lg border border-line" />
        <div className="mt-4 grid gap-2">
          {share}
          {!mine && (
            <button type="button" onClick={() => setMyWallet(paid.wallet)} className={PLAIN}>
              This is my wallet
            </button>
          )}
          <Link href={`/t/${slug}#qualify`} className={PLAIN}>
            {mine ? 'Am I in line now?' : 'Do I qualify?'}
          </Link>
        </div>
      </aside>

      <div className="min-w-0 lg:col-start-1 lg:row-start-2">
        <ol className="paid-sticks" aria-label={n > bars.length ? `The last ${bars.length} payouts` : 'Every payout'}>
          {bars.map((b, i) => (
            <li key={b.round} style={{ '--tall': b.tall, '--i': i } as CSSProperties}>
              <Link prefetch={false} href={`/t/${slug}/payouts/${b.round}`} aria-label={`Round ${b.round}: ${sol(b.sol)} SOL`}>
                <span className="font-mono text-xs font-semibold text-mint tabular sm:text-sm">{sol(b.sol)}</span>
                <span className="paid-stick" aria-hidden>
                  <i />
                </span>
              </Link>
              <span className="font-mono text-[11px] text-ink-3" aria-hidden>
                <span className="max-sm:hidden">round </span>
                {b.round}
              </span>
            </li>
          ))}
        </ol>
        {n > bars.length && <p className="mt-2 font-mono text-xs text-ink-3">The last {bars.length} of {n}. All of them are below.</p>}

        <h2 className="mt-10 font-mono text-[11px] tracking-wider text-ink-3 uppercase">{n === 1 ? 'The payout' : 'Every payout'}</h2>
        <ol className="mt-2 divide-y divide-line border-y border-line">
          {paid.rounds.map(r => (
            <li key={r.round} className="grid grid-cols-[3rem_minmax(0,1fr)_auto] items-center gap-3 py-3">
              <span className="font-mono text-sm text-mint">{ordinal(r.place)}</span>
              <span className="min-w-0">
                <Link prefetch={false} href={`/t/${slug}/payouts/${r.round}`} className="block truncate hover:underline">
                  Round {r.round} <span className="text-ink-3">· {ago(paid.now - r.at)}</span>
                </Link>
                <span className="block font-mono text-xs text-red-text">down {depth(r.drawdownPct)}</span>
              </span>
              <span className="text-right font-mono">
                <span className="block text-lg text-mint tabular">+{sol(r.sol)} SOL</span>
                {r.sig && (
                  <a href={solscanTx(r.sig)} target="_blank" rel="noopener noreferrer" className="text-xs text-accent-text hover:underline">
                    on Solscan ↗
                  </a>
                )}
              </span>
            </li>
          ))}
        </ol>
        <p className="mt-3 max-w-xl text-sm text-ink-3">Down means below its counted average buy when the round ended. Nobody is ever paid more than they’re down.</p>
      </div>
    </article>
  )
}

/** Any address can be typed into the link. */
export function NeverPaid({ wallet, slug, ticker }: { wallet: string; slug: string; ticker: string }) {
  return (
    <section className="max-w-2xl">
      <Link href="/winners" className="inline-flex min-h-11 items-center font-mono text-xs text-accent-text hover:underline">
        ← Who got paid
      </Link>
      <h1 className="display mt-6 text-4xl font-semibold sm:text-5xl">{shortAddress(wallet)} hasn&rsquo;t been paid yet.</h1>
      <p className="mt-4 text-lg text-ink-2">The ${ticker} pot pays the holders furthest below their average buy, as long as they never sold or sent any away.</p>
      <Link href={`/t/${slug}#qualify`} className={`${PLAIN} mt-6`}>
        Do I qualify?
      </Link>
    </section>
  )
}
