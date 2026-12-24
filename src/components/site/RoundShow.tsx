'use client'

import { ShareX } from '@/components/site/ShareX'
import { myWin } from '@/lib/share'
import Link from 'next/link'
import { createContext, use, useCallback, useEffect, useRef, useState } from 'react'
import { useMoney } from '@/components/site/Money'
import { Bell, useAlertSwitch } from '@/components/token/AlertSwitch'
import { getLiveUniverse } from '@/data/live-universe'
import { clock, depth, ordinal, shortAddress } from '@/lib/format'
import { myWallet, useMyWallet } from '@/lib/my-wallet'
import { isPractice, type PracticeFinish } from '@/lib/practice-finish'
import { newMemory, roundView, viewKey, type RoundView } from '@/lib/round-show'
import { CARRIED } from '@/lib/round-text'
import { LAUNCHED, LIVE_TOKEN, solscanTx } from '@/live/public'
import { BAGHOLDER } from './Bagholder'
import { usePracticeFinish } from './use-practice-finish'
import './round-show.css'

/** Whose round it is: the coin of the page, or else ours. */
const Coin = createContext({ page: `/t/${LIVE_TOKEN?.slug}`, ticker: LIVE_TOKEN?.ticker ?? '' })

/** Somebody is typing, or the site's opening is still playing: nothing may cover the page. */
const busy = () => {
  const on = document.activeElement
  return (on instanceof HTMLElement && (on.matches('input, textarea, select') || on.isContentEditable)) || document.querySelector('#intro.on') != null
}

/** The end of a round, over whatever page is open: the last minute, the check, and who was paid or that nobody was. */
export function RoundShow() {
  const [view, setView] = useState<RoundView | null>(null)
  const [coin, setCoin] = useState({ page: `/t/${LIVE_TOKEN?.slug}`, ticker: LIVE_TOKEN?.ticker ?? '' })
  const memory = useRef(newMemory())
  const look = useRef<() => void>(() => {})

  useEffect(() => {
    const universe = getLiveUniverse()
    let shown = ''
    let slug = LIVE_TOKEN?.slug
    look.current = () => {
      const feed = universe.looking()
      const market = feed.market
      // Another coin's rounds have numbers of their own, so nothing seen of the last one's counts.
      if (market && feed.slug && feed.slug !== slug) {
        slug = feed.slug
        memory.current = newMemory()
        setCoin({ page: `/t/${slug}`, ticker: feed.symbol ?? '' })
      }
      const next = market ? roundView(market, memory.current, busy(), myWallet()) : null
      if (viewKey(next) === shown) return
      shown = viewKey(next)
      setView(next)
    }
    return universe.subscribe(() => look.current())
  }, [])

  const close = useCallback((what: string) => {
    memory.current.closed.add(what)
    look.current()
  }, [])

  // The big scene's picture is fetched in the last minute, so it is there at 0:00.
  const near = view?.kind === 'last'
  useEffect(() => {
    if (near) for (const src of ['/brand/paid.webp', '/brand/dud-404.webp']) new Image().src = src
  }, [near])

  return (
    <Coin value={coin}>
      <p className="sr-only" role="status">
        {view ? spoken(view) : ''}
      </p>
      {view?.kind === 'last' && <LastMinute view={view} onClose={() => close(`band:${view.round}`)} />}
      {view?.kind === 'check' && <Checking key={view.round} view={view} onClose={() => close(`band:${view.round}`)} />}
      {view?.kind === 'nobody' && <Nobody key={view.result.round} view={view} onClose={() => close(`band:${view.result.round}`)} />}
      {view?.kind === 'paid' && (view.full ? <Paid view={view} onClose={() => close(`full:${view.result.round}`)} /> : <PaidStrip view={view} onClose={() => close(`strip:${view.result.round}`)} />)}
    </Coin>
  )
}

/** For a screen reader: once per part, not once a second. */
function spoken(v: RoundView): string {
  if (v.kind === 'last') return `Round ${v.round} ends in under a minute.`
  if (v.kind === 'check') return `Round ${v.round} is over. Checking who gets paid.`
  if (v.kind === 'nobody' && isPractice(v.result)) return `Round ${v.result.round}: practice finish. Nothing was sent, and the pot rolls over.`
  if (v.kind === 'nobody') return `Round ${v.result.round}: nobody was paid. The pot rolls over.`
  return `Round ${v.result.round} paid ${v.result.winners.length} ${v.result.winners.length === 1 ? 'wallet' : 'wallets'}.`
}

function Close({ onClose, label }: { onClose: () => void; label: string }) {
  return (
    <button type="button" onClick={onClose} aria-label={label} className="rs-close">
      <svg viewBox="0 0 20 20" aria-hidden>
        <path d="M4 4L16 16M16 4L4 16" stroke="currentColor" strokeWidth="2.4" />
      </svg>
    </button>
  )
}

/** For whoever just saw a round pay nobody and has no alerts yet. They are about our own coin only. */
function TellMe() {
  const { page } = use(Coin)
  const { possible, on, busy, note, flip } = useAlertSwitch()
  // Switched on from here, it stays to say so. Whoever had them on already has no use for it.
  if (!LAUNCHED || page !== `/t/${LIVE_TOKEN?.slug}` || !possible || (on && !note && !busy)) return null
  return (
    <>
      <button type="button" onClick={on ? undefined : flip} disabled={busy} data-on={on || undefined} className="rs-tell">
        <Bell />
        <span>{busy ? 'One moment…' : on ? 'Alerts on' : 'Alert me when it pays'}</span>
      </button>
      <p role="status" className={note ? 'rs-told' : 'sr-only'}>
        {note}
      </p>
    </>
  )
}

const TEN = 10

function LastMinute({ view, onClose }: { view: Extract<RoundView, { kind: 'last' }>; onClose: () => void }) {
  const money = useMoney()
  const mine = useMyWallet()
  const { secs, inLine, more } = view
  const { page } = use(Coin)
  const place = mine ? inLine.indexOf(mine) + 1 : 0
  const n = inLine.length + more
  const counting = secs <= TEN
  return (
    <aside aria-label="The last minute of the round" className="rs-band rs-last" data-ten={counting || undefined}>
      <span aria-hidden className="rs-fuse" style={{ transform: `scaleX(${Math.max(0, secs - 1) / 60})` }} />
      <Link href={page} className="rs-row">
        <span className="rs-clock" aria-hidden>
          {counting ? (
            // Printed like the poster: violet, red, then black on top, each second a new sheet.
            <span key={secs} className="rs-plates">
              <i>{secs}</i>
              <i>{secs}</i>
              <i>{secs}</i>
            </span>
          ) : (
            clock(secs * 1000)
          )}
        </span>
        <span className="min-w-0">
          <strong className="rs-lead">{money.fmt(view.pot)} in the pot</strong>
          <span className="rs-sub">
            {view.needs != null ? (
              <>
                {place > 0 ? <b>You’re {ordinal(place)} in line.</b> : `${n} in line.`} It pays from {money.fmt(view.needs)}, so this one {n > 0 ? 'is a practice finish.' : 'rolls over and grows.'}
              </>
            ) : place > 0 ? (
              <b>You’re {ordinal(place)} in line. Selling puts you out.</b>
            ) : n === 0 ? (
              'Nobody in line. It rolls over unless that changes.'
            ) : (
              <>
                {/* No room for addresses on a phone. */}
                <span className="sm:hidden">{more > 0 ? `${n} in line, the first ${inLine.length} get paid` : `${n} in line to get paid`}</span>
                <span className="max-sm:hidden">
                  {n} in line: {inLine.map(shortAddress).join(', ')}
                  {more > 0 && ` and ${more} more`}
                </span>
              </>
            )}
          </span>
        </span>
      </Link>
      <Close onClose={onClose} label="Hide until the next round" />
    </aside>
  )
}

function Checking({ view, onClose }: { view: Extract<RoundView, { kind: 'check' }>; onClose: () => void }) {
  return (
    <aside aria-label="The round is being checked" className="rs-band rs-paper">
      <div className="rs-row">
        <svg viewBox="0 0 90 182" aria-hidden className="rs-man">
          <path fillRule="evenodd" d={BAGHOLDER} />
        </svg>
        <span className="min-w-0">
          <strong className="rs-lead">{view.sig ? 'Payment sent.' : `Round ${view.round} is over.`}</strong>
          <span className="rs-sub">
            {view.sig ? (
              <>
                Waiting for Solana to confirm it.{' '}
                <a href={solscanTx(view.sig)} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-2">
                  See it on Solscan ↗
                </a>
              </>
            ) : (
              <>
                Checking the chain for who gets paid<span aria-hidden className="rs-dots" />
              </>
            )}
          </span>
        </span>
      </div>
      <Close onClose={onClose} label="Hide" />
    </aside>
  )
}

function Nobody({ view, onClose }: { view: Extract<RoundView, { kind: 'nobody' }>; onClose: () => void }) {
  const money = useMoney()
  const { result: r, before } = view
  const { page } = use(Coin)
  const rolled = !r.status || r.status === 'rollover'
  const grew = before != null && r.potBefore > before ? r.potBefore - before : null
  const finish = usePracticeFinish(isPractice(r) ? `${page}/payouts/${r.round}/receipt` : null)
  // A moment without a band, rather than one that says something else first.
  if (finish === undefined) return null
  if (finish) return <Finish finish={finish} grew={grew} onClose={onClose} />
  return (
    <aside aria-label="How the round ended" className="rs-band rs-dark">
      <div className="rs-row">
        {/* eslint-disable-next-line @next/next/no-img-element -- already the size it is shown at */}
        <img src="/brand/dud-404.webp" alt="" width={520} height={650} className="rs-dud" />
        <span className="min-w-0">
          <strong className="rs-lead">{r.small ? `Round ${r.round}: the pot rolls over.` : rolled ? `Round ${r.round}: nobody qualified.` : `Round ${r.round} paid nobody.`}</strong>
          <span className="rs-sub">
            {rolled ? (
              <>
                {r.small ? `${money.fmt(r.potBefore)} of the ${money.fmt(r.small.min)} it takes to pay` : `All ${money.fmt(r.potBefore)} stays in the pot`}
                {grew != null && <span className="text-amber">, {money.fmt(grew)} more than last round</span>}.{' '}
                <Link href={`${page}#qualify`} className="font-semibold whitespace-nowrap text-accent-text hover:underline">
                  Do you qualify? →
                </Link>
              </>
            ) : (
              CARRIED[r.status!]
            )}
          </span>
        </span>
      </div>
      <TellMe />
      <Close onClose={onClose} label="Hide" />
    </aside>
  )
}

const SLIPS = 3

/** A round whose pot wasn't full yet still ends with a line: who a full one would have paid. Slips in outline only, since nobody got them. */
function Finish({ finish: f, grew, onClose }: { finish: PracticeFinish; grew: number | null; onClose: () => void }) {
  const money = useMoney()
  const mine = useMyWallet()
  const { page } = use(Coin)
  const n = f.places.length
  const won = f.places.find(p => p.wallet === mine)
  const missed = won ? undefined : f.missed.find(m => m.wallet === mine)
  // Yours always shows, in its place.
  const rows = f.places.filter(p => p.wallet === mine || p.place <= (won && won.place > SLIPS ? SLIPS - 1 : SLIPS))
  const more = n - rows.length + f.behind
  return (
    <aside aria-label="The practice finish" className="rs-band rs-dark rs-dry">
      <Link href={`${page}/payouts/${f.round}`} prefetch={false} className="rs-row">
        <span className="rs-said">
          <span className="rs-tag">Practice finish · nothing sent</span>
          <strong className="rs-lead">{won ? `You’d have been ${ordinal(won.place)}: ${money.fmt(won.sol)}.` : n === 1 ? 'A full pot would have paid this one.' : `A full pot would have paid these ${n}.`}</strong>
          <span className="rs-sub">
            {missed && <b>You missed it by one rule: {missed.why.charAt(0).toLowerCase() + missed.why.slice(1)}. </b>}
            Round {f.round} held {money.fmt(f.pot)} of the {money.fmt(f.needs)} it takes to pay{grew != null && <span className="text-amber">, {money.fmt(grew)} more than last round</span>}. <b className="whitespace-nowrap text-accent-text">See the line →</b>
          </span>
        </span>
        <span className="rs-slips">
          {rows.map((p, i) => (
            <span key={p.wallet} className={`rs-slip ${p.wallet === mine ? 'mine' : ''}`} style={{ animationDelay: `${0.3 + i * 0.35}s` }}>
              <span className="rs-place">{ordinal(p.place)}</span>
              <span className="min-w-0 flex-1 truncate">
                {p.wallet === mine ? 'You' : shortAddress(p.wallet)} <span className="rs-down">{depth(p.drawdownPct)} down</span>
              </span>
              <span className="rs-sum">{money.fmt(p.sol)}</span>
            </span>
          ))}
          {more > 0 && <span className="rs-more">and {more} more in line</span>}
        </span>
      </Link>
      <TellMe />
      <Close onClose={onClose} label="Hide" />
    </aside>
  )
}

function Paid({ view, onClose }: { view: Extract<RoundView, { kind: 'paid' }>; onClose: () => void }) {
  const money = useMoney()
  const mine = useMyWallet()
  const { result: r } = view
  const total = r.winners.reduce((s, w) => s + w.sol, 0)
  // Yours lands last, on top.
  const rows = [...r.winners.filter(w => w.wallet !== mine).slice(0, r.winners.some(w => w.wallet === mine) ? SLIPS - 1 : SLIPS), ...r.winners.filter(w => w.wallet === mine)]
  const hidden = r.winners.length - rows.length

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [onClose])

  return (
    <section aria-label={`Round ${r.round} paid`} className="rs-show" onClick={onClose}>
      <Close onClose={onClose} label="Close" />
      <div className="rs-stage" aria-hidden>
        <span className="rs-burst" />
        <span className="rs-burst in" />
        {/* eslint-disable-next-line @next/next/no-img-element -- fetched in the last minute under this exact address */}
        <img src="/brand/paid.webp" alt="" width={1100} height={1375} className="rs-art" />
      </div>
      <div className="rs-words">
        <h2 className="rs-head">
          Round {r.round} paid <span className="text-mint">{money.fmt(total)}</span>
        </h2>
        <ol className="rs-slips">
          {rows.map((w, i) => (
            <li key={w.wallet} className={w.wallet === mine ? 'mine' : undefined} style={{ animationDelay: `${0.55 + i * 0.28}s` }}>
              <span className="rs-place">{ordinal(w.place)}</span>
              <span className="min-w-0 flex-1 truncate">
                {w.wallet === mine ? (
                  'You. It’s in your wallet.'
                ) : (
                  <>
                    {shortAddress(w.wallet)} <span className="rs-down">{depth(w.drawdownPct)} down</span>
                  </>
                )}
              </span>
              <span className="rs-sum">+{money.fmt(w.sol)}</span>
            </li>
          ))}
        </ol>
        <p className="rs-note">
          {hidden > 0 && `And ${hidden} more. `}Sent straight to {r.winners.length === 1 ? 'the wallet' : 'their wallets'}. {money.fmt(r.split.burn)} more is set aside to buy and burn $WICK.
        </p>
        <Actions view={view} total={total} mine={mine} />
      </div>
    </section>
  )
}

function Actions({ view, total, mine }: { view: Extract<RoundView, { kind: 'paid' }>; total: number; mine: string | null }) {
  const { result: r } = view
  const { page, ticker } = use(Coin)
  const win = r.winners.find(w => w.wallet === mine)
  const text = `Round ${r.round} on Wicked just paid ${r.winners.length} ${r.winners.length === 1 ? 'holder who was' : 'holders who were'} down: ${total.toFixed(3)} SOL, straight to ${r.winners.length === 1 ? 'the wallet' : 'their wallets'}.`
  const post = win ? myWin(page, ticker, r.round, win) : { text, url: `${page}/payouts/${r.round}`, picture: `${page}/payouts/${r.round}/opengraph-image` }
  return (
    <div className="rs-actions" onClick={e => e.stopPropagation()}>
      {r.sig && (
        <a href={solscanTx(r.sig)} target="_blank" rel="noopener noreferrer" className="rs-button main">
          See it on Solscan ↗
        </a>
      )}
      <ShareX {...post} url={location.origin + post.url} className="rs-button">
        Share on X
      </ShareX>
    </div>
  )
}

function PaidStrip({ view, onClose }: { view: Extract<RoundView, { kind: 'paid' }>; onClose: () => void }) {
  const money = useMoney()
  const mine = useMyWallet()
  const { result: r } = view
  const { page } = use(Coin)
  const won = r.winners.find(w => w.wallet === mine)
  const total = r.winners.reduce((s, w) => s + w.sol, 0)
  return (
    <aside aria-label="The round’s payout" className={`rs-band ${won ? 'rs-won' : 'rs-paper'}`}>
      <Link href={`${page}/payouts/${r.round}`} prefetch={false} className="rs-row">
        <svg viewBox="0 0 90 182" aria-hidden className="rs-man">
          <path fillRule="evenodd" d={BAGHOLDER} />
        </svg>
        <span className="min-w-0">
          <strong className="rs-lead">{won ? `You were paid ${money.fmt(won.sol)}.` : `Round ${r.round} paid ${money.fmt(total)}.`}</strong>
          <span className="rs-sub">
            {won ? 'It’s in your wallet.' : `${r.winners.length} ${r.winners.length === 1 ? 'wallet that was' : 'wallets that were'} down got it in SOL.`} <b>See the round →</b>
          </span>
        </span>
      </Link>
      <Close onClose={onClose} label="Close" />
    </aside>
  )
}
