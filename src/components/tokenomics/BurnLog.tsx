'use client'

import { useState, type CSSProperties } from 'react'
import { useBurns } from '@/data/burns'
import { useListings } from '@/data/hooks'
import { burnTally } from '@/lib/burn'
import { ago } from '@/lib/format'
import { LIVE_TOKEN, solscanTx } from '@/live/public'
import './burn-log.css'

const FIRST = 6
const whole = (n: number) => Math.round(n).toLocaleString('en-US')

/** Every burn the site has made, each with the two transactions that prove it. Live mode only. */
export function BurnLog() {
  const listings = useListings()
  const wick = listings?.find(l => l.token.slug === LIVE_TOKEN?.slug)?.market
  const got = useBurns(wick ? wick.burnedTokens : null)
  const [open, setOpen] = useState(false)
  const burns = got?.burns ?? []
  const most = Math.max(...burns.map(b => b.tokens), 1)
  const others = wick && listings ? burnTally(listings.map(l => l.market), false, wick).tokens - wick.burnedTokens : 0

  return (
    <section id="burns" aria-labelledby="burns-heading" className="mt-16 scroll-mt-36">
      <div className="grid gap-x-10 gap-y-3 lg:grid-cols-[1fr_1.5fr]">
        <h2 id="burns-heading" className="display text-4xl leading-none font-semibold sm:text-5xl">
          Every burn so far
        </h2>
        {wick && (
          <p className="max-w-xl text-lg text-abyss/80">
            Fees have bought and burned <b className="text-abyss tabular">{whole(wick.burnedTokens)}</b> $WICK.
            {others >= 1 && (
              <>
                {' '}
                Other wallets burned <span className="tabular">{whole(others)}</span> more.
              </>
            )}
          </p>
        )}
      </div>
      {burns.length === 0 ? (
        <p className="mt-8 border-t-2 border-abyss pt-4 text-abyss/70">{got ? 'None yet. The first one comes once 0.2 SOL has built up.' : 'Looking them up.'}</p>
      ) : (
        <ol className="mt-8 border-t-2 border-abyss">
          {burns.slice(0, open ? undefined : FIRST).map((b, i) => (
            <li key={b.sig} className="grid grid-cols-[minmax(0,9rem)_1fr] items-center gap-x-4 border-b border-abyss/25 pt-5 pb-2 sm:grid-cols-[minmax(0,20rem)_1fr_auto] sm:gap-x-8 sm:pb-5">
              <span className="burnt" style={{ '--w': `${Math.max(22, (b.tokens / most) * 100)}%` } as CSSProperties} aria-hidden>
                {i === 0 && <Flame />}
              </span>
              <p>
                <span className="display text-[1.7rem] leading-none font-semibold tabular sm:text-3xl">{whole(b.tokens)}</span> <span className="font-semibold">$WICK</span>
                <span className="mt-1 block text-sm text-abyss/70 tabular">
                  {b.buy && (
                    <span className="max-sm:block">
                      for {b.buy.sol.toFixed(4)} SOL of fees<span className="max-sm:hidden">, </span>
                    </span>
                  )}
                  {wick && ago(Math.max(0, wick.now - b.at))}
                </span>
              </p>
              <p className="flex gap-6 text-sm font-semibold max-sm:col-start-2">
                {b.buy && <Proof sig={b.buy.sig} label="Bought" of={b.tokens} />}
                <Proof sig={b.sig} label="Burned" of={b.tokens} />
              </p>
            </li>
          ))}
        </ol>
      )}
      {burns.length > FIRST && !open && (
        <button type="button" onClick={() => setOpen(true)} className="mt-4 min-h-11 font-semibold underline underline-offset-4">
          Show all {burns.length}
        </button>
      )}
    </section>
  )
}

function Proof({ sig, label, of }: { sig: string; label: string; of: number }) {
  return (
    <a href={solscanTx(sig)} target="_blank" rel="noopener noreferrer" aria-label={`${label} ${whole(of)} $WICK: the transaction on Solscan`} className="inline-flex min-h-11 items-center gap-1 underline decoration-abyss/40 underline-offset-4 hover:decoration-abyss">
      {label} <span aria-hidden>↗</span>
    </a>
  )
}

/** The latest one is still burning. */
function Flame() {
  return (
    <svg className="burnt-flame" viewBox="0 0 40 56" width="40" height="56">
      <path d="M20 3c2 9 14 15 14 30 0 12-7 20-15 20S5 46 5 35c0-8 5-11 6-18 3 2 5 5 5 8 4-5 6-13 4-22Z" fill="var(--color-red)" stroke="var(--color-abyss)" strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M21 21c1 6 7 10 7 18 0 7-4 12-9 12s-8-5-8-11c0-5 3-7 4-11 2 1 3 3 3 5 2-3 4-8 3-13Z" fill="var(--color-amber)" />
      <path d="M20 37c1 3 4 5 4 9 0 3-2 5-5 5s-4-2-4-5c0-4 4-5 5-9Z" fill="var(--color-ink)" />
    </svg>
  )
}
