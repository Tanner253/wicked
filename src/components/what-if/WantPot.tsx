'use client'

import bs58 from 'bs58'
import { useRouter } from 'next/navigation'
import { useState, type ReactNode } from 'react'
import { NoWallet, Told, Trouble, WalletButtons, post, saidNo, siteNow, useWallets } from '@/components/launch/bits'
import type { WalletApp } from '@/lib/wallet'
import type { Wanting } from '@/live/listing-public'
import { wantMessage } from '@/live/want-message'
import { holders } from './words'

/** Where a holder signs for a pot. The flyer beside it loses a tab for each one. `children` is what to do next. */
export function WantPot({ mint, ticker, site, n, children }: { mint: string; ticker: string; site: string; n: number | null; children: ReactNode }) {
  const router = useRouter()
  const wallets = useWallets()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<Wanting | null>(null)
  const count = Math.max(n ?? 0, done?.n ?? 0)

  const sign = async (app: WalletApp) => {
    setError(null)
    setBusy(`Waiting for ${app.name}…`)
    try {
      let at = 0
      const { address, signature } = await app.sign(wallet => wantMessage({ site, mint, wallet, at: (at = siteNow()) }))
      setBusy('Counting you in…')
      setDone((await (await post(`/api/listings/${mint}/want`, { wallet: address, signature: bs58.encode(signature), at })).json()) as Wanting)
      router.refresh()
    } catch (err) {
      setError(
        err instanceof Told
          ? err.message
          : err instanceof Error && err.message === 'wrapped'
            ? 'This wallet signs texts in a way we can’t check, as some hardware wallets do. It can’t be used for this.'
            : saidNo(err)
              ? 'Nothing was signed. Press the button again when you’re ready.'
              : `${app.name} didn’t sign. Unlock it and try again.`,
      )
    } finally {
      setBusy(null)
    }
  }

  return (
    <section aria-labelledby="want" className="mt-10 max-w-xl border-t-4 border-red pt-5">
      <h2 id="want" className="display text-2xl font-semibold break-words sm:text-3xl">
        {done ? (done.first ? `You’re number ${done.n}.` : 'You’re already on it.') : `Hold $${ticker}? Ask for its pot.`}
      </h2>
      <p role="status" className="mt-2 text-ink-2">
        {done ? (
          <>One tab is yours. {count > 1 ? `${holders(count)} have signed so far.` : 'Every pot starts with one.'} Now get the rest of the holders to sign.</>
        ) : (
          <>
            {count > 0 && <strong className="font-semibold text-ink">{holders(count)} signed already. </strong>}
            Sign with the wallet that holds it and take a tab off the flyer. Whoever goes to list ${ticker} here sees how many of you there are.
          </>
        )}
      </p>
      {done ? (
        <div className="mt-4">{children}</div>
      ) : open ? (
        <div className="mt-4 flex flex-wrap gap-2.5">{wallets.length ? <WalletButtons wallets={wallets} verb="Sign" disabled={busy != null} onPick={app => void sign(app)} /> : <NoWallet />}</div>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="mt-4 inline-flex min-h-11 items-center justify-center rounded-lg bg-ink px-5 font-semibold text-abyss hover:bg-white">
          Take a tab
        </button>
      )}
      {busy && (
        <p role="status" className="mt-3 text-sm text-ink-2">
          {busy}
        </p>
      )}
      {error && (
        <div className="mt-3">
          <Trouble>{error}</Trouble>
        </div>
      )}
      {!done && <p className="mt-3 text-sm text-ink-3">Free, and not a transaction: it can’t move your funds. Only the number of holders is shown, never who.</p>}
    </section>
  )
}
