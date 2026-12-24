'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { describeRules, potLine, rulesFor } from '@/engine/listing'
import { smallestPot } from '@/engine/payout'
import { MIN_POT_SOL, MIN_SHARE_BPS, STARTER_SOL, type PublicListing } from '@/live/listing-public'
import { LAUNCHED, pumpFunCoin, solscanTx } from '@/live/public'
import { ago, clock, shortAddress, sol } from '@/lib/format'
import { xIntent } from '@/lib/share'
import { Address, BUTTON, CopyLine, LABEL, Light, PLAIN, hearClock, useNow, usePageUrl } from './bits'
import { BurnStep } from './BurnStep'

const WAITING_POLL_MS = 5_000
const ACTIVE_POLL_MS = 15_000

/**
 * A listing from its signature to its first payout and after: what is done,
 * what is next, and its numbers. Everything comes from the server, which gets
 * it from the chain, so the page can be closed and opened again at any point.
 */
export function ListingStatus({ listing: l, onNews, onEdit }: { listing: PublicListing; onNews: (l: PublicListing) => void; onEdit: () => void }) {
  const active = l.status === 'active'
  const [lost, setLost] = useState(false)
  const now = useNow()

  const ask = useCallback(async () => {
    if (document.visibilityState === 'hidden') return
    try {
      const res = await fetch(`/api/listings/${l.mint}`, { cache: 'no-store' })
      hearClock(res)
      if (!res.ok) throw new Error()
      onNews((await res.json()) as PublicListing)
      setLost(false)
    } catch {
      setLost(true)
    }
  }, [l.mint, onNews])

  useEffect(() => {
    const timer = setInterval(() => void ask(), active ? ACTIVE_POLL_MS : WAITING_POLL_MS)
    const back = () => void ask()
    document.addEventListener('visibilitychange', back)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', back)
    }
  }, [active, ask])

  return (
    <div className="mt-10 grid gap-12 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="grid content-start gap-12">
        {l.newOwner && !active && (
          <div role="alert" className="grid justify-items-start gap-3 border-l-4 border-amber pl-4">
            <p>
              <span className="font-mono">{shortAddress(l.newOwner)}</span> controls this coin’s creator fees now, and <span className="font-mono">{shortAddress(l.owner)}</span> signed these settings. Round 1 waits until the wallet in control has signed its own.
            </p>
            <button type="button" className={BUTTON} onClick={onEdit}>
              Sign with {shortAddress(l.newOwner)}
            </button>
          </div>
        )}
        {active && l.progress && now != null && <Pot listing={l} now={now} />}
        <Setup listing={l} now={now} onNews={onNews} />
        {!l.wallet ? (
          <p className="border-l-4 border-amber pl-4 text-sm">This coin’s payout wallet is out of service while we fix a setting on our side, so it isn’t shown. Don’t send anything for this coin until it is back here.</p>
        ) : routed(l) && funded(l) ? (
          <section aria-labelledby="wallet-heading">
            <h2 id="wallet-heading" className={LABEL}>
              This coin’s payout wallet
            </h2>
            <Address value={l.wallet} />
            <p className="mt-2 max-w-xl text-sm text-ink-3">{ABOUT_WALLET}</p>
          </section>
        ) : null}
        {active && LAUNCHED && <Share listing={l} />}
        <p role="status" className="font-mono text-xs text-ink-3">
          {lost ? 'Can’t reach the site right now. Trying again.' : now != null && l.checkedAt ? `Chain last looked at ${ago(Math.max(0, now - l.checkedAt))}. This page keeps itself up to date.` : 'This page keeps itself up to date.'}
        </p>
      </div>

      <aside className="lg:self-start">
        <p className={LABEL}>{active ? 'Settings, fixed since round 1' : 'Settings'}</p>
        <ul className="mt-3 grid gap-1.5 border-t border-line pt-3 text-sm text-ink-2">
          {describeRules(rulesFor(l.settings)).map(x => (
            <li key={x}>{x}</li>
          ))}
          <li>{l.team.length ? `never paid: ${l.team.map(shortAddress).join(', ')}` : 'no team wallets named'}</li>
          <li>
            signed by <span className="font-mono">{shortAddress(l.owner)}</span>
          </li>
        </ul>
        {!active && !l.newOwner && (
          <button type="button" className={`${PLAIN} mt-4`} onClick={onEdit}>
            Change settings
          </button>
        )}
      </aside>
    </div>
  )
}

const routed = (l: PublicListing) => l.shareBps >= MIN_SHARE_BPS
/** A little under the asked amount, for the fee of sending it. */
const funded = (l: PublicListing) => (l.walletSol ?? 0) >= STARTER_SOL * 0.8
const ABOUT_WALLET = 'Made for this coin alone. Wicked holds its key. Every fee that comes in and every payout that goes out can be seen on Solscan.'

interface Item {
  title: string
  done: boolean
  /** What is true already, once it is done. */
  proof: ReactNode
  /** What to do, or what it waits for, until then. */
  todo: ReactNode
}

/** The steps, each ticked by what the chain says and never by a click here. */
function Setup({ listing: l, now, onNews }: { listing: PublicListing; now: number | null; onNews: (l: PublicListing) => void }) {
  const url = usePageUrl()
  const active = l.status === 'active'
  const p = l.progress
  const burned = !l.burn.needed || l.burn.done != null
  const share = `${l.shareBps / 100}% of the creator fees`
  const paid = p?.rounds.find(r => r.status === 'paid' && r.sig)
  const coin = (
    <a href={pumpFunCoin(l.mint)} target="_blank" rel="noopener noreferrer" className="text-accent-text hover:underline">
      your coin on pump.fun ↗
    </a>
  )

  const items: Item[] = [
    { title: 'Settings signed', done: true, proof: `By ${shortAddress(l.owner)}, for free.`, todo: null },
    {
      title: `Burn ${l.burn.amount.toLocaleString('en-US')} $WICK`,
      done: burned,
      proof: l.burn.done ? (
        <>
          {l.burn.done.amount.toLocaleString('en-US')} $WICK burned by {shortAddress(l.burn.done.by)}.{' '}
          <a href={solscanTx(l.burn.done.signature)} target="_blank" rel="noopener noreferrer" className="text-accent-text hover:underline">
            Transaction ↗
          </a>
        </>
      ) : (
        'Not needed for our own practice coin.'
      ),
      todo: (
        <BurnStep
          listing={l}
          now={now}
          notNow={l.newOwner ? 'First the wallet that controls the coin now has to sign, above.' : l.queued ? 'Every place is taken right now, so there is nothing to burn yet. The button is here as soon as one comes free.' : null}
          onNews={onNews}
        />
      ),
    },
    {
      title: 'Point your creator fees at the payout wallet',
      done: routed(l),
      proof: `${share} go to the payout wallet${l.locked ? ', for good' : ''}.`,
      todo: (
        <>
          {!burned && <p className="text-amber">Do this after the burn. Fees that come in before it wait until the listing starts.</p>}
          <p>Open {coin} with the wallet that controls its fees and go to creator fee sharing. Give this address 100%, or the part you want in the pot, at least {MIN_SHARE_BPS / 100}%. You sign that on pump.fun. We can’t do it for you.</p>
          {l.wallet && <Address value={l.wallet} />}
          <p className="text-ink-3">{ABOUT_WALLET}</p>
          <Light on={false}>{l.shareBps ? `Only ${share} go there.` : l.checkedAt ? 'The chain shows no fees going there yet.' : 'Waiting for the first look at the chain.'}</Light>
        </>
      ),
    },
    {
      title: `Send the payout wallet ${STARTER_SOL} SOL for network fees`,
      done: funded(l),
      proof: `The wallet holds ${sol(l.walletSol ?? 0)} SOL.`,
      todo: (
        <>
          <p>From any wallet, to {routed(l) ? 'this address' : 'the address above'}. It pays Solana for collecting your fees and sending payouts. It isn’t part of the pot, and it doesn’t come back.</p>
          {routed(l) && l.wallet && <Address value={l.wallet} />}
          <Light on={false}>{l.walletSol == null ? 'Not looked at yet.' : `The wallet holds ${sol(l.walletSol)} SOL.`}</Light>
        </>
      ),
    },
    {
      title: 'First fees arrive',
      done: (p?.feesSol ?? 0) > 0,
      proof: `${sol(p?.feesSol ?? 0)} SOL so far.`,
      todo: (
        <p>
          Nothing to do. Every trade of {coin} adds to them. {l.payouts ? 'We collect once 0.01 SOL is waiting.' : 'They wait on pump.fun until payouts for listings are switched on.'}
        </p>
      ),
    },
    {
      title: 'First round starts',
      done: active,
      proof: `${p ? `Round ${p.round} is running. ` : ''}Your settings are fixed.`,
      todo:
        l.queued && burned ? (
          <p className="text-amber">Every place is taken right now. Yours starts by itself when one comes free, in the order the coins burned. Your burn stays counted.</p>
        ) : (
          <p>It starts by itself once {l.burn.needed ? 'the burn and the fee sharing are' : 'the fee sharing is'} green. Your settings are fixed from then on. You don’t have to keep this page open.</p>
        ),
    },
    {
      title: 'First payout',
      done: (p?.paidOutSol ?? 0) > 0,
      proof: (
        <>
          {sol(p?.paidOutSol ?? 0)} SOL paid to holders so far.{' '}
          {paid?.sig && (
            <a href={solscanTx(paid.sig)} target="_blank" rel="noopener noreferrer" className="text-accent-text hover:underline">
              Latest ↗
            </a>
          )}
        </>
      ),
      todo: (
        <p>
          {l.payouts
            ? `At the end of a round, once the pot holds ${sol(smallestPot(rulesFor(l.settings), MIN_POT_SOL))} SOL and somebody qualifies.`
            : 'Payouts for listings are switched off for now. Rounds work out who they would pay and send nothing.'}{' '}
          <Link href="/how-it-works" className="text-accent-text hover:underline">
            Who qualifies →
          </Link>
        </p>
      ),
    },
  ]
  const done = items.filter(x => x.done).length
  const steps = (
    <ol className="mt-6 grid gap-7">
      {items.map((x, i) => (
        <Step key={x.title} n={i + 1} done={x.done} title={x.title}>
          {x.done ? <Light on>{x.proof}</Light> : l.wallet || active ? x.todo : <p>Paused while we fix a setting on our side.</p>}
        </Step>
      ))}
    </ol>
  )
  if (done === items.length) {
    return (
      <details>
        <summary className="inline-flex min-h-11 cursor-pointer items-center text-accent-text hover:underline">Setup, all {done} steps done</summary>
        {steps}
      </details>
    )
  }
  return (
    <section aria-labelledby="setup-heading">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="setup-heading" className="display text-2xl font-semibold">
          Setup
        </h2>
        <p className="font-mono text-xs text-ink-3">
          {done} of {items.length} done
        </p>
      </div>
      {steps}
      {url && (
        <div className="mt-8 max-w-xl text-sm text-ink-3">
          Come back to this page any time. Its link shows only what is public anyway.
          <CopyLine value={url} />
        </div>
      )}
    </section>
  )
}

function Step({ n, done, title, children }: { n: number; done: boolean; title: string; children: ReactNode }) {
  return (
    <li className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-4">
      <span aria-hidden className={`display grid size-10 place-items-center rounded-full text-lg font-semibold ${done ? 'bg-mint text-abyss' : 'border-2 border-line-strong text-ink-2'}`}>
        {done ? '✓' : n}
      </span>
      <div className="grid gap-2 text-sm text-ink-2">
        <h3 className="pt-1.5 text-lg font-semibold text-ink">
          {title}
          {done && <span className="sr-only"> (done)</span>}
        </h3>
        {children}
      </div>
    </li>
  )
}

/** The token page's link, a post to send yourself, and the picture X shows with it. */
function Share({ listing: l }: { listing: PublicListing }) {
  const here = usePageUrl()
  if (!here) return null
  const url = `${new URL(here).origin}/t/${l.mint}`
  const text = `$${l.ticker} is on Wicked. ${potLine(rulesFor(l.settings))}`
  return (
    <section aria-labelledby="share-heading">
      <h2 id="share-heading" className="display text-2xl font-semibold">
        Share it
      </h2>
      <CopyLine value={url}>
        <Link href={`/t/${l.mint}`} className={PLAIN}>
          Open
        </Link>
      </CopyLine>
      {l.payouts ? (
        <div className="mt-5 grid justify-items-start gap-3">
          <p className="max-w-xl border-l-4 border-line-strong pl-4 text-sm text-ink-2">{text}</p>
          <a href={xIntent(text, url)} target="_blank" rel="noopener noreferrer" className={BUTTON}>
            Post it on X ↗
          </a>
          <p className="text-xs text-ink-3">Opens X with the text filled in. You send it yourself.</p>
        </div>
      ) : (
        <p className="mt-3 text-sm text-ink-3">A post is ready here once payouts for listings are switched on. Until then the rounds are practice.</p>
      )}
      <figure className="mt-6 max-w-xl">
        {/* eslint-disable-next-line @next/next/no-img-element -- drawn by our own route, already the right size */}
        <img src={`/t/${l.mint}/card`} alt={`The share card for $${l.ticker}`} width={1200} height={630} loading="lazy" className="h-auto w-full rounded-xl border border-line-strong bg-deep" />
        <figcaption className="mt-2 text-xs text-ink-3">The picture that shows under the link.</figcaption>
      </figure>
      <p className="mt-6 max-w-xl text-sm text-ink-2">
        Your pot, its clock and every payout can run live on your own website, or over your stream.{' '}
        <Link href={`/stream?coin=${l.mint}&for=site`} className="font-semibold text-accent-text hover:underline">
          Get the code →
        </Link>
      </p>
    </section>
  )
}

function Pot({ listing: l, now }: { listing: PublicListing; now: number }) {
  const p = l.progress!
  return (
    <section aria-labelledby="pot-heading">
      <h2 id="pot-heading" className="display text-2xl font-semibold">
        {l.payouts ? 'The rounds are running' : 'Practice rounds are running'}
      </h2>
      {!l.payouts && (
        <p className="mt-2 max-w-xl border-l-4 border-amber pl-4 text-sm text-ink-2">
          Payouts for listings are switched off for now. Each round works out who it would pay, on real trades, and sends nothing. The pot rolls over.
        </p>
      )}
      <dl className="mt-5 grid grid-cols-2 gap-6 sm:grid-cols-4">
        {(
          [
            ['Pot now', `${sol(p.pot)} SOL`],
            [`Round ${p.round} ends in`, clock(p.endsAt - now)],
            ['Paid to holders', `${sol(p.paidOutSol)} SOL`],
            ['Set aside to burn $WICK', `${sol(p.burnOwedSol)} SOL`],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="border-l border-line pl-3">
            <dt className="text-sm text-ink-3">{label}</dt>
            <dd className="font-mono text-xl tabular">{value}</dd>
          </div>
        ))}
      </dl>
      {!l.burning && <p className="mt-3 text-sm text-ink-3">The burn share is kept in the wallet until $WICK is live, then it buys and burns it.</p>}
      {p.problems.map(text => (
        <p key={text} className="mt-3 border-l-4 border-amber pl-4 text-sm">
          {text}
        </p>
      ))}
      <h3 className={`${LABEL} mt-8`}>Last rounds</h3>
      {p.rounds.length === 0 ? (
        <p className="mt-2 text-sm text-ink-3">None has ended yet.</p>
      ) : (
        <ol className="mt-2 divide-y divide-line border-y border-line">
          {p.rounds.map(r => (
            <li key={r.round} className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 text-sm">
              <span>
                <span className="font-mono">Round {r.round}</span> <span className="text-ink-3">{ago(Math.max(0, now - r.at))}</span>
              </span>
              {r.status === 'paid' ? (
                <span className="font-mono text-mint">
                  paid {sol(r.sol)} SOL to {r.wallets}{' '}
                  {r.sig && (
                    <a href={solscanTx(r.sig)} target="_blank" rel="noopener noreferrer" className="text-accent-text hover:underline">
                      transaction ↗
                    </a>
                  )}
                </span>
              ) : r.wallets > 0 ? (
                <span className="font-mono text-amber">
                  practice: would pay {sol(r.sol)} SOL to {r.wallets}
                </span>
              ) : (
                <span className="text-ink-3">{r.status === 'failed' ? 'did not go through, rolled over' : 'rolled over'}</span>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
