'use client'

import { useCallback, useEffect, useId, useState, useSyncExternalStore, type FormEvent } from 'react'
import type { PublicListing } from '@/live/listing-public'
import { OUR_TOKEN, pumpFunCoin, solscanTx } from '@/live/public'
import type { WalletApp } from '@/lib/wallet'
import { FIELD, Light, NoWallet, PLAIN, Told, Trouble, WalletButtons, errorOf, hearClock, post, saidNo, siteNow, useWallets } from './bits'

const CHECK_MS = 5_000
/** A Solana transaction lands within about a minute and a half, or never. */
const LOST_AFTER_MS = 3 * 60_000

/** What a look at a transaction found. `unsure`: our side couldn't look, which says nothing about the burn. */
type Look = 'counted' | 'waiting' | 'unsure'

/**
 * The transaction this browser sent for a coin, kept until our server has
 * counted it. It outlives a reload: somebody who comes back too soon must see
 * their burn being checked, not a button that would burn a second time.
 */
interface Sent {
  sig: string
  at: number
}
const kept = new Map<string, string>()
const watchers = new Set<() => void>()
const keyOf = (mint: string) => `wicked-burn:${mint}`
function readSent(mint: string): string | null {
  try {
    return localStorage.getItem(keyOf(mint))
  } catch {
    return kept.get(mint) ?? null
  }
}
function writeSent(mint: string, sent: Sent | null) {
  try {
    if (sent) localStorage.setItem(keyOf(mint), JSON.stringify(sent))
    else localStorage.removeItem(keyOf(mint))
  } catch {
    if (sent) kept.set(mint, JSON.stringify(sent))
    else kept.delete(mint)
  }
  for (const w of watchers) w()
}
const subscribe = (watcher: () => void) => {
  watchers.add(watcher)
  return () => void watchers.delete(watcher)
}
function parseSent(text: string | null): Sent | null {
  try {
    const { sig, at } = JSON.parse(text ?? 'null') as Sent
    return typeof sig === 'string' && typeof at === 'number' ? { sig, at } : null
  } catch {
    return null
  }
}

/**
 * Burning the $WICK that lists a coin: in the visitor's own wallet, or by
 * showing a burn that was made elsewhere. `notNow` says why nobody should burn
 * for it at the moment. One that was made already can still be shown then.
 */
export function BurnStep({ listing: l, now, notNow, onNews }: { listing: PublicListing; now: number | null; notNow: string | null; onNews: (l: PublicListing) => void }) {
  const id = useId()
  const wallets = useWallets()
  const able = wallets.filter(w => w.send)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pasted, setPasted] = useState('')
  const [unsure, setUnsure] = useState(false)
  const raw = useSyncExternalStore(
    subscribe,
    () => readSent(l.mint),
    () => null,
  )
  const sent = parseSent(raw)
  const amount = `${l.burn.amount.toLocaleString('en-US')} $WICK`

  /** Asks our server to look at a transaction. */
  const check = useCallback(
    async (signature: string): Promise<Look> => {
      const res = await fetch(`/api/listings/${l.mint}/burn`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ signature }) })
      hearClock(res)
      if (res.status === 202) return 'waiting'
      if (res.status === 429 || res.status >= 500) return 'unsure'
      if (!res.ok) throw new Told(await errorOf(res))
      const { listing } = (await res.json()) as { listing: PublicListing | null }
      if (listing) onNews(listing)
      return 'counted'
    },
    [l.mint, onNews],
  )

  const sig = sent?.sig
  useEffect(() => {
    if (!sig) return
    let over = false
    let timer: ReturnType<typeof setTimeout>
    const look = async () => {
      let said: Look = 'unsure'
      try {
        said = await check(sig)
        if (said === 'counted') return over || writeSent(l.mint, null)
      } catch (err) {
        if (err instanceof Told && !over) {
          setError(err.message)
          return writeSent(l.mint, null)
        }
      }
      if (over) return
      setUnsure(said === 'unsure')
      timer = setTimeout(() => void look(), CHECK_MS)
    }
    void look()
    return () => {
      over = true
      clearTimeout(timer)
    }
  }, [sig, check, l.mint])

  const burn = async (app: WalletApp) => {
    setError(null)
    setBusy('Checking everything once more…')
    let asked = false
    try {
      const signature = await app.send!(async from => {
        const res = await post(`/api/listings/${l.mint}/burn/transaction`, { from })
        const { transaction } = (await res.json()) as { transaction: string }
        asked = true
        setBusy(`Look it over in ${app.name}…`)
        return Uint8Array.from(atob(transaction), c => c.charCodeAt(0))
      })
      writeSent(l.mint, { sig: signature, at: siteNow() })
    } catch (err) {
      if (err instanceof Told) setError(err.message)
      else if (saidNo(err) || !asked) setError('Nothing was burned. Press the button again when you’re ready.')
      else setError(`${app.name} didn’t say whether it went through. Look in its history before you try again: if the burn is there, it shows here by itself within a minute.`)
    } finally {
      setBusy(null)
    }
  }

  const show = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!pasted.trim()) return document.getElementById(id)?.focus()
    setBusy('Looking it up on the chain…')
    try {
      const said = await check(pasted)
      if (said === 'waiting') setError('That transaction isn’t final yet, or isn’t on the chain. Wait half a minute and check it again.')
      if (said === 'unsure') setError('We couldn’t look at the chain just now, which says nothing about your burn. Check it again in a minute, and don’t burn twice.')
    } catch (err) {
      setError(err instanceof Told ? err.message : 'Couldn’t reach the site. Check your connection and try again.')
    } finally {
      setBusy(null)
    }
  }

  if (sent) {
    // Only a look that worked can say that it never landed.
    const late = !unsure && now != null && now - sent.at > LOST_AFTER_MS
    return (
      <>
        <Light on={false}>
          {unsure
            ? 'Sent. We can’t look at the chain right now, and keep trying. That says nothing about your burn: it counts once we can see it. Don’t burn again.'
            : late
              ? 'Still not on the chain.'
              : 'Sent. Waiting until the chain says it is final, which takes about half a minute.'}{' '}
          <a href={solscanTx(sent.sig)} target="_blank" rel="noopener noreferrer" className="text-accent-text hover:underline">
            See it ↗
          </a>
        </Light>
        {late && (
          <div className="grid justify-items-start gap-2">
            <p>A transaction that hasn’t landed by now never will, and then nothing was burned. If Solscan shows it as a success, leave this page open.</p>
            <button type="button" className={PLAIN} onClick={() => writeSent(l.mint, null)}>
              It failed, start over
            </button>
          </div>
        )}
      </>
    )
  }

  return (
    <>
      {notNow ? (
        <p>{notNow}</p>
      ) : (
        <>
          <ul className="grid gap-1.5">
            <li>
              <strong className="text-ink">{amount} are destroyed.</strong> They go to nobody, not to us either.
            </li>
            <li>
              <strong className="text-ink">It can’t be undone or refunded,</strong> whatever happens to the listing later.
            </li>
            <li>You look it over and send it in your own wallet. Signing it gives us no access to that wallet.</li>
            <li>Any wallet can burn them. It pays Solana’s fee, well under 0.001 SOL.</li>
            <li>Burning counts as letting go: that wallet can never be paid from $WICK’s own pot again. If you hold $WICK for payouts, burn from another one.</li>
            <li>We follow up to {l.maxEvents.toLocaleString('en-US')} trades and transfers of a coin. Past that its rounds stop and its pot stays where it is.</li>
            {!l.payouts && <li className="text-amber">Payouts for listings are switched off right now. Rounds only show who they would pay.</li>}
          </ul>
          <div className="mt-2 flex flex-wrap gap-3">
            <WalletButtons wallets={able} verb={`Burn ${amount}`} disabled={busy != null} onPick={app => void burn(app)} />
            {wallets.length === 0 ? <NoWallet /> : able.length === 0 && <p>The wallet in this browser can’t send it from here. Use another one, or burn them yourself as below.</p>}
            {OUR_TOKEN && (
              <a href={pumpFunCoin(OUR_TOKEN.mint)} target="_blank" rel="noopener noreferrer" className={PLAIN}>
                Get $WICK ↗
              </a>
            )}
          </div>
        </>
      )}
      <details className="mt-1">
        <summary className="inline-flex min-h-11 cursor-pointer items-center text-accent-text hover:underline">Burned them already?</summary>
        <form onSubmit={e => void show(e)} noValidate className="grid gap-2">
          <label htmlFor={id}>
            Paste the transaction, or its Solscan link. It has to burn at least {amount} in one transaction, with a memo that is this coin’s address. Sending them to an “incinerator” address doesn’t count.
          </label>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
            <input id={id} value={pasted} onChange={e => setPasted(e.target.value)} placeholder="Transaction or Solscan link" spellCheck={false} autoComplete="off" className={`${FIELD} mt-0 min-w-0 sm:flex-1`} />
            <button type="submit" className={PLAIN} disabled={busy != null}>
              Check it
            </button>
          </div>
        </form>
      </details>
      <p role="status" className="text-ink-3 empty:hidden">
        {busy}
      </p>
      {error && <Trouble>{error}</Trouble>}
    </>
  )
}
