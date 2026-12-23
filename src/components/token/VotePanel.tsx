'use client'

import bs58 from 'bs58'
import Link from 'next/link'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { castVote, serverNow, useVote } from '@/data/use-vote'
import { ballotOf, leading, MAX_WEIGHT_SHARE, potName, QUESTIONS, reached, sameBallot, samePayout, SPLIT_NAMES, voteMessage, type Ballot, type Question } from '@/engine/ballot'
import { DEFAULT_SETTINGS, SETTING_OPTIONS, sharesFor } from '@/engine/listing'
import type { Rules } from '@/engine/rules'
import { clock, compact, shortAddress } from '@/lib/format'
import { openIn, subscribeWallets, walletApps, whyNotSigned, type WalletApp } from '@/lib/wallet'
import { IS_LIVE, LIVE_TOKEN, PRACTICE_RUN } from '@/live/public'
import type { VoteView } from '@/live/server'

const ASK: Record<Question, string> = { winners: 'How many win each round?', split: 'How do they share it?', roundMinutes: 'How long is a round?', minPot: 'How much SOL before it pays?' }
const NONE: readonly WalletApp[] = []

/** `pot` is false for votes from before the pot's size was asked for: they never said. */
const inWords = (b: Ballot, pot = true) => `${b.winners} ${b.winners === 1 ? 'winner' : 'winners'}, ${b.winners > 1 ? `${SPLIT_NAMES[b.split]}, ` : ''}${b.roundMinutes} min rounds${!pot ? '' : b.minPot > 0 ? `, pays from ${potName(b.minPot)}` : ', pays a pot of any size'}`

/** What a vote changed, said short: "3 → 5 winners, 15 → 30 min rounds". */
function difference(from: Ballot | null, to: Ballot): string {
  if (!from) return inWords(to)
  return [
    from.winners !== to.winners ? `${from.winners} → ${to.winners} ${to.winners === 1 ? 'winner' : 'winners'}` : '',
    to.winners > 1 && from.split !== to.split ? `${SPLIT_NAMES[from.split]} → ${SPLIT_NAMES[to.split]} split` : '',
    from.roundMinutes !== to.roundMinutes ? `${from.roundMinutes} → ${to.roundMinutes} min rounds` : '',
    from.minPot !== to.minPot ? `pays from ${potName(from.minPot)} → ${potName(to.minPot)}` : '',
  ]
    .filter(Boolean)
    .join(', ')
}

function useNow(): number {
  const [now, setNow] = useState(0)
  useEffect(() => {
    const tick = () => setNow(serverNow())
    tick()
    const t = setInterval(tick, 1_000)
    return () => clearInterval(t)
  }, [])
  return now
}

/** The always-open vote on how the pot pays: what is in place, how the votes stand, and a way to cast one. */
export function VotePanel({ rules }: { rules: Rules }) {
  const { view, mine, failed } = useVote(rules)
  const [picked, setPicked] = useState<Ballot | null>(null)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null)
  const [choosing, setChoosing] = useState(false)
  const apps = useSyncExternalStore(subscribeWallets, walletApps, () => NONE)
  const now = useNow()
  // A link here is followed before the board has loaded, so the browser finds nothing to scroll to.
  useEffect(() => {
    if (window.location.hash === '#vote') document.getElementById('vote')?.scrollIntoView()
  }, [])

  const inPlace = view?.now ?? ballotOf(rules) ?? DEFAULT_SETTINGS
  const holders = view ? view.decides === 'holders' : IS_LIVE && !PRACTICE_RUN
  const ballot = picked ?? (holders ? mine.holder?.ballot : null) ?? mine.visitor ?? { winners: inPlace.winners, split: inPlace.split, roundMinutes: inPlace.roundMinutes, minPot: inPlace.minPot }
  const cast = mine.visitor != null && sameBallot(mine.visitor, ballot)

  const send = async (run: () => Promise<string>) => {
    setBusy(true)
    setSaid(null)
    try {
      setSaid({ ok: true, text: await run() })
      setPicked(null)
      setChoosing(false)
    } catch (err) {
      setSaid({ ok: false, text: err instanceof Error ? err.message : 'That didn’t work. Try again.' })
    } finally {
      setBusy(false)
    }
  }
  const asVisitor = () =>
    send(async () => {
      await castVote(ballot)
      return holders ? 'Counted as a visitor’s vote. It shows what people want. Only holders’ votes are counted into the rules.' : 'Your vote is in. Change it any time.'
    })
  const withWallet = (app: WalletApp) =>
    send(async () => {
      const at = serverNow()
      const signed = await app
        .sign(wallet => voteMessage({ ballot, wallet, at, mint: LIVE_TOKEN!.mint, ticker: LIVE_TOKEN!.ticker }))
        .catch(err => Promise.reject(new Error(whyNotSigned(err))))
      await castVote(ballot, { wallet: signed.address, signature: bs58.encode(signed.signature), at })
      return `Your vote is in, from ${shortAddress(signed.address)}. It weighs the $WICK that wallet bought and keeps. A wallet’s first vote counts after half an hour.`
    })

  return (
    <section id="vote" aria-labelledby="vote-heading" className="scroll-mt-40">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2">
        <h2 id="vote-heading" className="display text-2xl font-semibold sm:text-3xl">
          Vote on how this pot pays
        </h2>
        {view && now > 0 && IS_LIVE && (
          <p className="font-mono text-sm text-ink-3">
            next count in <span className="text-amber tabular">{clock(Math.max(0, view.countAt - now))}</span>
          </p>
        )}
      </div>
      <p className="mt-2 max-w-3xl text-sm text-ink-2">
        {holders
          ? `Always open. One token, one vote, for tokens you bought and have held ${rules.minHoldMinutes} minutes, up to ${MAX_WEIGHT_SHARE * 100}% of the supply in one wallet. Votes are counted every hour, and the leading answers run from the next round.`
          : PRACTICE_RUN
            ? '$WICK’s holders will steer their pot with this vote once it’s live. Until then, try it on this pretend pot: one vote per browser, counted every hour, and the leading answers run from the next round.'
            : 'Demo: made-up votes plus yours, and nothing changes here. Once $WICK is live its holders’ votes are counted every hour, and the leading answers run from the next round.'}
      </p>

      <Status view={view} failed={failed} holders={holders} />

      <div className="mt-5 grid gap-x-8 gap-y-6 sm:grid-cols-2">
        {QUESTIONS.map(q => (
          <Choices key={q} q={q} ballot={ballot} inPlace={inPlace} view={view} onPick={b => { setPicked(b); setSaid(null) }} />
        ))}
      </div>

      <div className="mt-6 grid gap-x-8 gap-y-4 border-t border-line pt-5 md:grid-cols-[auto_minmax(0,1fr)]">
        <div className="flex flex-wrap items-center gap-3 self-start">
          {holders ? (
            <button type="button" disabled={busy || !view} onClick={() => setChoosing(c => !c)} aria-expanded={choosing} className={PRIMARY}>
              {mine.holder ? 'Change my vote' : 'Vote with your wallet'}
            </button>
          ) : (
            <button type="button" disabled={busy || cast || !view} onClick={asVisitor} className={PRIMARY}>
              {busy ? 'Voting…' : cast ? 'Voted' : mine.visitor ? 'Change my vote' : 'Vote'}
            </button>
          )}
          {holders && (
            <button type="button" disabled={busy || !view} onClick={asVisitor} className="min-h-11 rounded-lg border border-line-strong px-4 text-sm text-ink hover:border-ink-3 disabled:opacity-60">
              No $WICK? Vote as a visitor
            </button>
          )}
        </div>
        <div className="text-sm text-ink-2">
          {holders && mine.holder && (
            <p>
              Your vote from {shortAddress(mine.holder.wallet)}: <span className="text-ink">{inWords(mine.holder.ballot)}</span>.
            </p>
          )}
          {mine.visitor && (
            <p>
              Your {holders ? 'visitor’s ' : ''}vote: <span className="text-ink">{inWords(mine.visitor)}</span>.
            </p>
          )}
          <p role="status" className={said ? (said.ok ? 'text-ink' : 'text-amber') : 'sr-only'}>
            {said?.text}
          </p>
          {holders && (
            <p className={said || mine.holder || mine.visitor ? 'mt-2' : ''}>
              <strong className="font-semibold text-ink">Why connect?</strong> Votes change who gets paid, so only $WICK holders&rsquo; votes count. Signing a message proves the wallet is yours.
              It&rsquo;s free, it isn&rsquo;t a transaction, and it can&rsquo;t move your funds.
            </p>
          )}
          <p className="mt-1 text-xs text-ink-3">
            The rules that stop manipulation, and the burn, aren&rsquo;t on the ballot.{' '}
            <Link href="/how-it-works#rules" className="text-accent-text hover:underline">
              Those rules
            </Link>
          </p>
        </div>
        {choosing && <WalletChoice apps={apps} busy={busy} onPick={withWallet} />}
      </div>

      {view && view.log.length > 0 && (
        <div className="mt-6 border-t border-line pt-4">
          <h3 className="text-sm font-semibold">What votes have changed</h3>
          <ol className="mt-2 grid gap-1 text-sm text-ink-2">
            {view.log.slice(0, 5).map(c => (
              <li key={`${c.round}:${c.at}`}>
                <span className="mr-3 font-mono text-xs text-ink-3">from round {c.round}</span>
                {difference(c.from, c.to)}
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  )
}

const PRIMARY = 'min-h-11 rounded-lg bg-accent px-5 font-semibold text-white hover:bg-accent-2 disabled:bg-haze disabled:text-ink-3'

/** One line on what happens next. */
function Status({ view, failed, holders }: { view: VoteView | null; failed: boolean; holders: boolean }) {
  const line = 'mt-4 border-l-2 pl-3 text-sm'
  if (!view) return <p className={`${line} border-line-strong text-ink-3`}>{failed ? 'The votes couldn’t be loaded. Trying again…' : 'Loading the votes…'}</p>
  const { deciding: t, quorum: q } = view
  if (view.next) {
    return (
      <p className={`${line} border-amber text-ink`}>
        The vote decided: from round {view.next.fromRound}, {inWords(view.next.ballot)}.
      </p>
    )
  }
  const votes = `${t.voters.toLocaleString('en-US')} ${t.voters === 1 ? 'vote' : 'votes'}${holders ? `, ${compact(t.weight)} $WICK` : ''}`
  const lead = view.now ? leading(t, view.now) : null
  const visitors = view.crowd && view.crowd.voters > 0 && view.now ? leading(view.crowd, view.now) : null
  return (
    <div className={`${line} grid gap-1 border-accent text-ink-2`}>
      <p>
        <span className="font-mono text-ink">{votes}</span> so far.{' '}
        {!reached(t, q)
          ? holders
            ? `A count changes something once ${q.voters} wallets have voted with ${compact(q.weight)} $WICK between them.`
            : 'Yours would be the first.'
          : lead && view.now && !samePayout(lead, view.now)
            ? <>Leading: <span className="text-ink">{difference(view.now, lead)}</span>.</>
            : 'The pot already pays the way most votes want.'}
      </p>
      {visitors && (
        <p className="text-ink-3">
          {view.crowd!.voters.toLocaleString('en-US')} {view.crowd!.voters === 1 ? 'visitor' : 'visitors'} would pick {inWords(visitors, Object.keys(view.crowd!.answers.minPot).length > 0)}. Only holders&rsquo; votes are counted into the rules.
        </p>
      )}
    </div>
  )
}

/** One question on one line: its options side by side, each filled from the bottom by its share of the votes. */
function Choices({ q, ballot, inPlace, view, onPick }: { q: Question; ballot: Ballot; inPlace: Ballot; view: VoteView | null; onPick: (b: Ballot) => void }) {
  const t = view?.deciding
  const row = (t?.answers[q] ?? {}) as Record<string, number>
  const options = SETTING_OPTIONS[q]
  const voted = t != null && t.weight > 0
  // One winner takes it all, however it would be split.
  const moot = q === 'split' && ballot.winners === 1
  return (
    <fieldset disabled={moot} className={moot ? 'opacity-50' : ''}>
      <legend className="text-sm font-semibold">{ASK[q]}</legend>
      <div className="mt-2 grid gap-1.5" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map(o => {
          const share = voted ? (row[o] ?? 0) / t.weight : 0
          const on = ballot[q] === o
          const now = inPlace[q] === o
          const notes = [voted ? `${Math.round(share * 100)}%` : '', now ? 'now' : ''].filter(Boolean).join(' · ')
          return (
            <label
              key={o}
              className={`relative grid min-h-14 cursor-pointer content-center justify-items-center gap-0.5 overflow-hidden rounded-lg border px-1 py-1.5 text-center has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent-text ${on ? 'border-accent-text bg-accent/20 shadow-[inset_0_0_0_1px_var(--color-accent-text)]' : 'border-line hover:border-line-strong'}`}
            >
              <span aria-hidden className="absolute inset-x-0 bottom-0 bg-accent/35 transition-[height] duration-500" style={{ height: `${share * 100}%` }} />
              <input type="radio" name={`vote-${q}`} checked={on} onChange={() => onPick({ ...ballot, [q]: o })} className="sr-only" />
              {q === 'split' && <Shares shares={sharesFor(ballot.winners, o as Ballot['split'])} on={on} />}
              <span className={`relative text-sm leading-tight ${on ? 'font-semibold text-ink' : 'text-ink-2'}`}>{named(q, o)}</span>
              {notes && <span className={`relative font-mono text-[11px] leading-tight ${now ? 'text-amber' : 'text-ink-3'}`}>{notes}</span>}
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}

/** An option in a word: the question above it says the rest. */
function named(q: Question, o: string | number): string {
  if (q === 'roundMinutes') return `${o} min`
  if (q === 'minPot') return Number(o) === 0 ? 'Any' : String(o)
  if (q === 'split') return SPLIT_NAMES[o as Ballot['split']].replace(/^./, c => c.toUpperCase())
  return String(o)
}

/** What each place gets, as bars. */
function Shares({ shares, on }: { shares: readonly number[]; on: boolean }) {
  const most = Math.max(...shares)
  return (
    <span aria-hidden className="relative mb-0.5 flex h-5 items-end gap-0.5">
      {shares.map((s, i) => (
        <span key={i} className={`w-1 transition-[height] duration-300 ${on ? 'bg-ink' : 'bg-ink-3'}`} style={{ height: `${(s / most) * 100}%` }} />
      ))}
    </span>
  )
}

/** The wallets in this browser, or a way to open the page in one. */
function WalletChoice({ apps, busy, onPick }: { apps: readonly WalletApp[]; busy: boolean; onPick: (app: WalletApp) => void }) {
  const box = 'inline-flex min-h-11 items-center gap-2.5 rounded-lg border border-line-strong px-4 text-sm font-semibold text-ink hover:border-ink-3 disabled:opacity-60'
  if (apps.length > 0) {
    return (
      <div className="flex flex-wrap items-center gap-2 md:col-span-2">
        {apps.map(app => (
          <button key={app.name} type="button" disabled={busy} onClick={() => onPick(app)} className={box}>
            {/* eslint-disable-next-line @next/next/no-img-element -- the wallet's own icon, a small data: image */}
            {app.icon && <img src={app.icon} alt="" width={20} height={20} className="size-5 rounded" />}
            {busy ? 'Waiting for the wallet…' : `Sign with ${app.name}`}
          </button>
        ))}
      </div>
    )
  }
  const here = `${window.location.origin}${window.location.pathname}#vote`
  return (
    <div className="flex flex-wrap items-center gap-2 md:col-span-2">
      <p className="basis-full text-sm text-ink-2">No Solana wallet found in this browser. On a phone, open this page in your wallet&rsquo;s app:</p>
      {openIn(here, window.location.origin).map(o => (
        <a key={o.name} href={o.href} className={box}>
          Open in {o.name}
        </a>
      ))}
    </div>
  )
}
