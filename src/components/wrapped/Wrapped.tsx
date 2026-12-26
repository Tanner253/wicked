'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { WalletForm } from '@/components/token/WalletForm'
import { shortAddress } from '@/lib/format'
import { setMyWallet, useMyWallet } from '@/lib/my-wallet'
import { YEAR, type Wrapped as Data } from '@/lib/wrapped'
import { Story } from './Story'
import { coinSlides, coverOf, walletSlides } from './slides'

const LINK = 'inline-flex min-h-11 items-center font-mono text-xs text-accent-text hover:underline'
const NONE: Record<NonNullable<Data['none']>, string> = {
  never: 'never bought any, so there is nothing to wrap.',
  team: 'belongs to the coin’s creator, its team or Wicked, so it has no year here.',
  program: 'belongs to a program, such as a multisig or a trading bot’s vault.',
}

/** The year behind an address, or the coin's own for null. Undefined while it loads, null when it can't be had. */
function useYear(address: string | null): { data: Data | null | undefined; again: () => void } {
  const [got, setGot] = useState<{ of: string | null; data: Data | null } | null>(null)
  const [tries, setTries] = useState(0)
  useEffect(() => {
    const stop = new AbortController()
    fetch(`/api/live/wrapped${address ? `/${address}` : ''}`, { signal: stop.signal })
      .then(r => (r.ok ? (r.json() as Promise<Data>) : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(data => setGot({ of: address, data }))
      .catch(() => stop.signal.aborted || setGot({ of: address, data: null }))
    return () => stop.abort()
  }, [address, tries])
  return {
    data: got && got.of === address ? got.data : undefined,
    again: () => {
      setGot(null)
      setTries(n => n + 1)
    },
  }
}

/**
 * Wicked Wrapped. With an address in the link it is that wallet's year; without
 * one it is the visitor's own, if they ever told us their wallet, else the coin's.
 */
export function Wrapped({ wallet: shown, ticker }: { wallet: string | null; ticker: string }) {
  const own = useMyWallet()
  const [coinOnly, setCoinOnly] = useState(false)
  const address = shown ?? (coinOnly ? null : own)
  const mine = address != null && address === own
  const { data, again } = useYear(address)
  const w = data?.wallet ?? null
  const t = `$${ticker}`
  const title = w ? (mine ? `Your ${YEAR} on ${t}` : `${shortAddress(w.wallet)} on ${t}`) : `${t}’s ${YEAR}`

  return (
    <div className="mx-auto grid max-w-6xl grid-cols-1 gap-x-16 gap-y-8 sm:px-6 sm:py-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
      <div className="mx-auto w-full max-w-md px-4 sm:px-0 lg:order-2 lg:mx-0 lg:w-auto max-sm:max-w-none max-sm:px-0">
        {data ? (
          <Story
            key={`${address}-${mine}`}
            name="Wicked Wrapped"
            cover={(light, lit) => coverOf(w ? `${mine ? 'Your year' : `${shortAddress(w.wallet)}’s year`} on ${t}` : `${t}’s first year`, title, light, lit)}
            slides={w ? walletSlides(data, w, mine) : coinSlides(data, !shown && !address)}
          />
        ) : (
          <div className="wr wr-empty grid place-items-center bg-accent text-ink">
            {data === null ? (
              <p role="alert" className="px-8 text-center">
                <span className="display block text-3xl font-bold">This one didn’t open.</span>
                <button type="button" onClick={again} className="mt-5 min-h-11 rounded-lg bg-abyss px-5 font-semibold">
                  Try again
                </button>
              </p>
            ) : (
              <p role="status" className="display text-3xl font-bold">
                Wrapping it up…
              </p>
            )}
          </div>
        )}
      </div>

      <div className="px-4 pb-10 sm:mx-auto sm:max-w-md sm:px-0 lg:mx-0 lg:max-w-xl lg:pb-0">
        <p className="font-mono text-[11px] tracking-wider text-accent-text uppercase">Wicked Wrapped {YEAR}</p>
        <h1 className="display mt-3 text-4xl leading-[0.95] font-semibold sm:text-6xl">{title}, wrapped.</h1>
        <p className="mt-4 max-w-md text-ink-2">
          {w
            ? 'Every buy, the drop, the wait and what the pot paid, from the trades on Solana. Light the fuse, tap through, and share the last page.'
            : `What everybody did with ${t} this year, from the trades on Solana. Put in a wallet to see its own.`}
        </p>
        {data?.none && address && (
          <p role="status" className="mt-4 max-w-md border-l-4 border-amber pl-3 text-ink">
            <span className="font-mono text-sm">{shortAddress(address)}</span> {NONE[data.none]} Here is the coin’s own year instead.
          </p>
        )}
        <div className="mt-6 max-w-lg">
          {shown && !mine ? (
            <Link href="/wrapped" className="inline-flex min-h-12 items-center rounded-lg bg-accent px-5 font-semibold text-white hover:bg-accent-2">
              See yours
            </Link>
          ) : own ? (
            <p className="flex flex-wrap items-center gap-x-5">
              <span className="font-mono text-sm text-ink-2">{shortAddress(own)}</span>
              <button type="button" className={LINK} onClick={() => setMyWallet(null)}>
                Another wallet
              </button>
              {!shown && (
                <button type="button" className={LINK} onClick={() => setCoinOnly(c => !c)}>
                  {coinOnly ? 'Your year →' : `${t}’s own year →`}
                </button>
              )}
            </p>
          ) : (
            <WalletForm label="Your wallet" />
          )}
        </div>
      </div>
    </div>
  )
}
