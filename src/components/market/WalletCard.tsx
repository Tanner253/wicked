'use client'

import { useEffect, useState } from 'react'
import { useMoney } from '@/components/site/Money'
import { marketCap, type MarketView } from '@/data/view'
import type { Ranked } from '@/engine/ranking'
import type { Verdict } from '@/engine/rules'
import type { Holder } from '@/engine/types'
import { ago, compact, pct, shortAddress } from '@/lib/format'
import { useMyWallet } from '@/lib/my-wallet'
import { pnlOf } from '@/lib/pnl'
import { IS_LIVE, PRACTICE_RUN, pumpFunProfile, solscanAccount } from '@/live/public'
import type { WalletAnswer } from '@/live/snapshot'
import { Checklist, StatusChip } from './Checklist'

export interface Stand {
  state: 'ready' | 'loading' | 'error'
  /** Null if the wallet never held the coin. */
  holder: Holder | null
  verdict: Verdict | null
  place: number | null
  buys: readonly { at: number; sol: number }[]
  excluded: boolean
  program: boolean
}

const NOTHING: Stand = { state: 'ready', holder: null, verdict: null, place: null, buys: [], excluded: false, program: false }

/** A row of the board, in the shape the card reads. */
export function standOfRow(row: Ranked, market: MarketView): Stand {
  return { ...NOTHING, holder: row.holder, verdict: row.verdict, place: row.place, buys: market.buysOf(row.holder.wallet) }
}

/** How often a wallet that isn't on the board is asked for again, while the page is visible. */
const ASK_AGAIN_MS = 30_000

/** One wallet as the rules see it: from the board, or asked for by address when it is too far down to be on it. */
export function useWallet(address: string | null, market: MarketView, ranked: readonly Ranked[]): Stand {
  const row = address ? ranked.find(r => r.holder.wallet === address) : undefined
  const ask = IS_LIVE && address != null && !row
  const url = ask ? (market.walletUrl?.(address) ?? `/api/live/wallet/${address}`) : null
  const [got, setGot] = useState<{ address: string; answer: WalletAnswer | 'error' } | null>(null)
  const { round } = market

  useEffect(() => {
    if (!url || !address) return
    const stop = new AbortController()
    const look = () => {
      if (document.visibilityState === 'hidden') return
      fetch(url, { signal: stop.signal })
        .then(r => (r.ok ? (r.json() as Promise<WalletAnswer>) : Promise.reject(new Error(String(r.status)))))
        .then(answer => setGot({ address, answer }))
        // An answer from a moment ago is better than none.
        .catch(() => !stop.signal.aborted && setGot(g => (g?.address === address && g.answer !== 'error' ? g : { address, answer: 'error' })))
    }
    // Wait out typing before the first look.
    const first = setTimeout(look, 250)
    const again = setInterval(look, ASK_AGAIN_MS)
    document.addEventListener('visibilitychange', look)
    return () => {
      clearTimeout(first)
      clearInterval(again)
      document.removeEventListener('visibilitychange', look)
      stop.abort()
    }
    // A new round changes everybody's place.
  }, [url, address, round])

  if (row) return standOfRow(row, market)
  if (!ask) return NOTHING
  if (got?.address !== address) return { ...NOTHING, state: 'loading' }
  if (got.answer === 'error') return { ...NOTHING, state: 'error' }
  const { holder, place, excluded, program, buys } = got.answer
  return { state: 'ready', holder, verdict: (holder && market.judge?.(holder)) ?? null, place, buys, excluded, program }
}

/** A wallet's story on this coin: how it is doing, what it put in, and where it stands with the rules. */
export function WalletCard({ address, stand, market }: { address: string; stand: Stand; market: MarketView }) {
  const mine = useMyWallet()
  const isYou = address === (market.youAddress ?? mine)
  return (
    <section aria-label={`Wallet ${shortAddress(address)}`} className="rounded-lg border border-line bg-deep p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="font-mono text-base font-semibold">{isYou ? 'You' : shortAddress(address)}</h3>
        {stand.verdict && !stand.excluded && <StatusChip verdict={stand.verdict} place={stand.place} winners={market.rules.shares.length} />}
        <WalletLinks address={address} />
      </div>
      <div className="mt-4">
        <WalletFacts stand={stand} market={market} />
      </div>
    </section>
  )
}

export function WalletLinks({ address }: { address: string }) {
  const [copied, setCopied] = useState(false)
  const link = 'inline-flex min-h-11 items-center text-accent-text hover:underline'
  return (
    <span className="ml-auto flex flex-wrap items-center gap-x-4 font-mono text-xs">
      <button
        type="button"
        className={link}
        onClick={() => {
          void navigator.clipboard?.writeText(address).then(
            () => {
              setCopied(true)
              setTimeout(() => setCopied(false), 1_500)
            },
            () => undefined,
          )
        }}
      >
        {copied ? 'Copied' : 'Copy address'}
      </button>
      {IS_LIVE && (
        <>
          <a href={pumpFunProfile(address)} target="_blank" rel="noopener noreferrer" className={link}>
            pump.fun ↗
          </a>
          <a href={solscanAccount(address)} target="_blank" rel="noopener noreferrer" className={link}>
            Solscan ↗
          </a>
        </>
      )}
    </span>
  )
}

/** The numbers and the checklist. Shared by the card, the table's open rows and the address lookup. */
export function WalletFacts({ stand, market }: { stand: Stand; market: MarketView }) {
  const m = useMoney()
  const { holder: h, verdict: v } = stand
  if (stand.state === 'loading') return <p className="text-sm text-ink-3">Looking that wallet up…</p>
  if (stand.state === 'error') return <p className="text-sm text-amber">The lookup didn&rsquo;t work. Check the address, or try again in a moment.</p>
  if (stand.program) return <p className="text-sm text-ink-3">That address belongs to a program, such as a multisig or a trading bot&rsquo;s vault, so it can&rsquo;t be in line.</p>
  if (!h || !v) return <p className="text-sm text-ink-3">That wallet has no trades or transfers in this token.</p>

  // What a practice run "paid" never arrived, so it can't count toward how the wallet is doing.
  const p = pnlOf(PRACTICE_RUN ? { ...h, paidSol: 0 } : h, market.price)
  const average = h.bought > 0 ? h.spent / h.bought : null
  const cap = (price: number) => m.fmt(marketCap(market, price))
  const counted = v.entry != null && average != null && Math.abs(v.entry / average - 1) > 0.01 ? v.entry : null
  const facts: [string, string, string?][] = [
    ['Put in', m.fmt(p.putIn)],
    ['Bag is worth', m.fmt(p.worth), `${compact(h.balance)} tokens`],
    ...(p.sold > 0 ? ([['Sold for', m.fmt(p.sold)]] as [string, string][]) : []),
    ...((h.paidSol ?? 0) > 0 ? ([[PRACTICE_RUN ? 'Pot would have paid' : 'Paid by the pot', m.fmt(h.paidSol!)]] as [string, string][]) : []),
    ...(average != null ? ([['Bought at', cap(average), 'average market cap']] as [string, string, string][]) : []),
    ...(counted != null ? ([['Counted at', cap(counted), 'what lasted after its buys']] as [string, string, string][]) : []),
    ...(!v.eligible && !stand.excluded && v.qualifyAt && !h.sold && !h.movedOut ? ([['Down enough at', cap(v.qualifyAt), 'or lower']] as [string, string, string][]) : []),
    ...(h.firstBuyAt != null ? ([['First bought', ago(market.now - h.firstBuyAt)]] as [string, string][]) : []),
  ]
  const missing = v.checks.filter(c => !c.ok).length

  return (
    <>
      <div className="grid gap-x-8 gap-y-5 sm:grid-cols-[auto_minmax(0,1fr)]">
        <div>
          <p className="text-sm text-ink-3">{p.net < 0 ? 'Down' : 'Up'} overall</p>
          <p className={`display text-4xl font-semibold tabular ${p.net < 0 ? 'text-red' : 'text-mint'}`}>{m.signed(p.net)}</p>
          {p.netPct != null && <p className="font-mono text-sm text-ink-2 tabular">{pct(p.netPct)}</p>}
        </div>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-4">
          {facts.map(([label, value, note]) => (
            <div key={label}>
              <dt className="text-xs text-ink-3">{label}</dt>
              <dd className="font-mono text-sm text-ink tabular">{value}</dd>
              {note && <dd className="text-[11px] text-ink-3">{note}</dd>}
            </div>
          ))}
        </dl>
      </div>
      {p.partial && <p className="mt-3 text-xs text-ink-3">Tokens also moved in or out of this wallet without a trade, so its profit or loss here can be off.</p>}
      {stand.excluded ? (
        <p className="mt-4 text-sm text-ink-2">Never paid, whatever it holds: it belongs to the token&rsquo;s creator, its team or Wicked.</p>
      ) : (
        <details className="group mt-4 border-t border-line pt-1">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-sm font-semibold marker:hidden [&::-webkit-details-marker]:hidden">
            {v.eligible ? 'Meets all the rules' : `${missing} ${missing === 1 ? 'rule' : 'rules'} not met: ${v.blocker}`}
            <span aria-hidden className="font-mono text-accent-text transition-transform group-open:rotate-45">
              +
            </span>
          </summary>
          <div className="pt-2 pb-1">
            <Checklist verdict={v} columns={2} />
          </div>
        </details>
      )}
    </>
  )
}
