'use client'

import bs58 from 'bs58'
import Link from 'next/link'
import { useEffect, useId, useState, type ReactNode } from 'react'
import { CoinPicture } from '@/components/site/CoinArt'
import { DEFAULT_SETTINGS, LISTING_BURN_WICK, rulesFor, type ListingSettings } from '@/engine/listing'
import { DEFAULT_RULES } from '@/engine/rules'
import { isAddress } from '@/live/address'
import { MAX_TEAM, listingMessage } from '@/live/listing-message'
import { hueOf, type CoinLook, type PublicListing } from '@/live/listing-public'
import { pumpFunCoin, solscanAccount } from '@/live/public'
import { shortAddress } from '@/lib/format'
import { useCoinProfile } from '@/lib/use-coin-profile'
import type { WalletApp } from '@/lib/wallet'
import { FIELD, LABEL, NoWallet, PLAIN, Told, Trouble, WalletButtons, errorOf, hearClock, post, saidNo, siteNow, useWallets } from './bits'
import { ListingStatus } from './ListingStatus'
import { BannerPreview, RulesPreview, SettingsCard } from './Settings'

/**
 * One coin's listing, from "is this my coin" to its running rounds. The page
 * can be closed and opened again at any point: everything it shows comes from
 * the server, and the server gets it from the chain.
 */

const R = DEFAULT_RULES
const HOLDERS = 100 - R.burnPct - R.platformPct
const BURN = `${LISTING_BURN_WICK.toLocaleString('en-US')} $WICK`

export function ListingFlow({ mint, site, initial }: { mint: string; site: string; initial: PublicListing | null }) {
  const [listing, setListing] = useState(initial)
  const [look, setLook] = useState<CoinLook | { error: string } | null>(null)
  const [tries, setTries] = useState(0)
  const [editing, setEditing] = useState(false)
  const none = listing == null

  useEffect(() => {
    if (!none) return
    const stop = new AbortController()
    const ask = () => fetch(`/api/listings/${mint}/coin`, { cache: 'no-store', signal: stop.signal })
    // The chain sometimes takes a second to answer. Once more by itself, before anybody has to press a button.
    ask()
      .then(async res => (res.status === 503 ? (await new Promise(r => setTimeout(r, 2_000)), stop.signal.aborted ? res : ask()) : res))
      .then(async res => {
        hearClock(res)
        return res.ok ? ((await res.json()) as CoinLook) : { error: await errorOf(res) }
      })
      .catch(() => ({ error: 'Couldn’t reach the site. Check your connection and try again.' }))
      .then(found => {
        if (stop.signal.aborted) return
        setLook(found)
        if ('listing' in found && found.listing) setListing(found.listing)
      })
    return () => stop.abort()
  }, [mint, none, tries])

  if (listing && !editing) {
    return (
      <>
        <CoinHead mint={mint} name={listing.name} ticker={listing.ticker} />
        <ListingStatus listing={listing} onNews={setListing} onEdit={() => setEditing(true)} />
      </>
    )
  }
  if (!listing && !look) return <p className="text-ink-2" role="status">Reading your coin from the chain…</p>
  if (!listing && look && 'error' in look) {
    return (
      <Refusal text={look.error}>
        <button
          type="button"
          className={PLAIN}
          onClick={() => {
            setLook(null)
            setTries(n => n + 1)
          }}
        >
          Try again
        </button>
      </Refusal>
    )
  }
  const coin = listing ?? (look as CoinLook).coin
  const problem = listing ? null : (look as CoinLook).problem
  const owner = listing?.newOwner ?? coin?.owner
  return (
    <>
      {coin && <CoinHead mint={mint} name={coin.name} ticker={coin.ticker} />}
      {!listing && !problem && look && 'wants' in look && look.wants > 0 && (
        <p className="mt-5 max-w-2xl border-l-4 border-mint pl-4 text-ink">
          <strong className="font-semibold">{look.wants === 1 ? 'One holder has' : `${look.wants.toLocaleString('en-US')} holders have`} signed for this pot already.</strong> They’re waiting for it.
        </p>
      )}
      {problem || !coin || !owner ? (
        <Refusal text={problem ?? 'This coin can’t be listed.'} />
      ) : (
        <SetUp
          key={listing?.signedAt ?? 0}
          mint={mint}
          site={site}
          owner={owner}
          name={coin.name}
          ticker={coin.ticker}
          burns={listing ? listing.burn.needed && !listing.burn.done : (look as CoinLook).burnNeeded}
          before={listing}
          onDone={next => {
            setListing(next)
            setEditing(false)
            window.scrollTo({ top: 0 })
          }}
          onCancel={listing ? () => setEditing(false) : undefined}
        />
      )}
    </>
  )
}

function CoinHead({ mint, name, ticker }: { mint: string; name: string; ticker: string }) {
  const profile = useCoinProfile(mint)
  return (
    <header className="flex items-center gap-4">
      <CoinPicture src={profile?.image ?? null} ticker={ticker || '?'} hue={hueOf(ticker)} size={56} />
      <div className="min-w-0">
        <h1 className="display truncate text-3xl font-semibold sm:text-4xl">{name || 'Your coin'}</h1>
        <p className="flex flex-wrap gap-x-3 font-mono text-sm text-ink-3">
          {ticker && <span>${ticker}</span>}
          <a href={pumpFunCoin(mint)} target="_blank" rel="noopener noreferrer" className="text-ink-2 hover:text-ink hover:underline">
            {shortAddress(mint)} on pump.fun ↗
          </a>
        </p>
      </div>
    </header>
  )
}

function Refusal({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <div role="alert" className="mt-8 max-w-2xl border-l-4 border-red pl-4">
      <p className="text-lg">{text}</p>
      <div className="mt-4 flex flex-wrap gap-3">
        {children}
        <Link href="/launch" className={PLAIN}>
          Pick another coin
        </Link>
      </div>
    </div>
  )
}

// --- Settings, and the signature over them ---

function SetUp({ mint, site, owner, name, ticker, burns, before, onDone, onCancel }: { mint: string; site: string; owner: string; name: string; ticker: string; burns: boolean; before: PublicListing | null; onDone: (l: PublicListing) => void; onCancel?: () => void }) {
  const id = useId()
  const [settings, setSettings] = useState<ListingSettings>(before?.settings ?? DEFAULT_SETTINGS)
  const [teamText, setTeamText] = useState(before?.team.join('\n') ?? '')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const wallets = useWallets()

  const team = [...new Set(teamText.split(/[\s,]+/).filter(Boolean))]
  const wrong = team.find(w => !isAddress(w))
  const teamError = wrong ? `“${wrong.slice(0, 12)}${wrong.length > 12 ? '…' : ''}” isn’t a Solana address.` : team.length > MAX_TEAM ? `At most ${MAX_TEAM} wallets.` : null

  const sign = async (app: WalletApp) => {
    setError(null)
    if (teamError) return document.getElementById(`${id}-team`)?.focus()
    setBusy(`Waiting for ${app.name}…`)
    let signedAt = 0
    try {
      const { address, signature } = await app.sign(from => {
        if (from !== owner) throw new Told(`${app.name} is on ${shortAddress(from)}. This coin’s creator fees are controlled by ${shortAddress(owner)}: switch to that wallet, then press the button again.`)
        signedAt = siteNow()
        return listingMessage({ site, mint, settings, team, signedAt })
      })
      setBusy(before ? 'Saving…' : 'Making your payout wallet…')
      const res = await post('/api/listings', { mint, settings, team, signedAt, signer: address, signature: bs58.encode(signature) })
      onDone((await res.json()) as PublicListing)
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
    <div className="mt-10 grid gap-12 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="grid content-start gap-7">
        <SettingsCard settings={settings} onChange={setSettings} />

        <div>
          <label htmlFor={`${id}-team`} className="text-sm font-medium">
            Team wallets that must never be paid <span className="font-normal text-ink-3">(optional)</span>
          </label>
          <textarea
            id={`${id}-team`}
            rows={3}
            value={teamText}
            onChange={e => setTeamText(e.target.value)}
            placeholder="One address per line"
            spellCheck={false}
            aria-invalid={teamError != null}
            aria-describedby={`${id}-team-help`}
            className={FIELD}
          />
          <p id={`${id}-team-help`} className={`mt-1.5 text-xs ${teamError ? 'text-red-text' : 'text-ink-3'}`}>
            {teamError ?? 'The wallet that launched the coin and the one that signs here are left out by themselves. The list is public.'}
          </p>
        </div>

        <section aria-labelledby={`${id}-sign`} className="border-t-2 border-accent pt-5">
          <h2 id={`${id}-sign`} className="display text-2xl font-semibold">
            {before ? 'Sign the new settings' : 'Sign to prove it’s your coin'}
          </h2>
          <ul className="mt-3 grid gap-1.5 text-sm text-ink-2">
            <li>
              Use{' '}
              <a href={solscanAccount(owner)} target="_blank" rel="noopener noreferrer" className="font-mono text-accent-text hover:underline">
                {shortAddress(owner)}
              </a>
              , the wallet that controls this coin’s creator fees.
            </li>
            <li>It signs a text with these settings. It is free and sends no transaction.</li>
            <li>We never ask for a private key or a seed phrase. Anybody who does isn’t us.</li>
            {burns && <li>Next you burn {BURN} to list the coin. Nothing is burned in this step.</li>}
            {!before && <li>We hold the key of the payout wallet you get, and the pot sits there until a round pays it out.</li>}
          </ul>
          <div className="mt-5 flex flex-wrap gap-3">
            <WalletButtons wallets={wallets} verb="Sign" disabled={busy != null} onPick={app => void sign(app)} />
            {wallets.length === 0 && <NoWallet />}
            {onCancel && (
              <button type="button" className={PLAIN} onClick={onCancel} disabled={busy != null}>
                Keep the old settings
              </button>
            )}
          </div>
          <p role="status" className="mt-3 text-sm text-ink-3 empty:hidden">
            {busy}
          </p>
          {error && (
            <div className="mt-3">
              <Trouble>{error}</Trouble>
            </div>
          )}
        </section>
      </div>

      <aside className="lg:sticky lg:top-36 lg:self-start">
        <p className={LABEL}>How your page will look</p>
        <div className="mt-3 overflow-hidden rounded-xl border border-line-strong bg-deep">
          <BannerPreview mint={mint} name={name} ticker={ticker} />
          <div className="p-6 [&>dl]:mt-0">
            <RulesPreview rules={rulesFor(settings)} />
          </div>
        </div>
        <p className="mt-4 text-sm text-ink-3">
          {burns && `Listing burns ${BURN}, once. `}Of every payout, {HOLDERS}% goes to holders, {R.burnPct}% buys and burns $WICK and {R.platformPct}% runs Wicked. You can change these settings until round 1 starts. After that they are fixed.
        </p>
      </aside>
    </div>
  )
}
