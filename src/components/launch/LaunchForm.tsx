'use client'

import bs58 from 'bs58'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { CoinArt } from '@/components/site/CoinArt'
import { DEFAULT_SETTINGS, SETTING_OPTIONS, rulesFor, sharesFor, type ListingSettings, type SplitStyle } from '@/engine/listing'
import { splitPot } from '@/engine/payout'
import { DEFAULT_RULES } from '@/engine/rules'
import { lookupCoin, mintFrom, type CoinProfile, type Lookup } from '@/lib/coin-profile'
import { IS_LIVE, pumpFunCoin } from '@/live/public'
import { sol } from '@/lib/format'

const R = DEFAULT_RULES
const SPLIT_NAME: Record<SplitStyle, string> = { top: 'Top-heavy', balanced: 'Balanced', even: 'Even' }
const WINNER_HINT: Record<ListingSettings['winners'], string> = {
  1: 'One payout a round, up to what that wallet is down. The rest stays in the pot.',
  2: 'Two payouts a round.',
  3: 'The default: three payouts a round.',
  5: 'Smaller payouts, more holders paid each round.',
}
const BAR = ['bg-mint', 'bg-mint/75', 'bg-mint/55', 'bg-mint/40', 'bg-mint/25']
const compactTokens = (n: number) => new Intl.NumberFormat('en-US', { notation: 'compact' }).format(n)

function mintError(value: string): string | null {
  if (!value) return 'Paste the token’s mint address from pump.fun.'
  try {
    if (bs58.decode(value).length !== 32) return 'That isn’t a Solana address: it should decode to 32 bytes.'
  } catch {
    return 'That isn’t a Solana address: it has characters base58 doesn’t use.'
  }
  return null
}

/** Listing setup. On demo data it validates and previews, and says plainly that nothing is created. */
export function LaunchForm() {
  const id = useId()
  const [mint, setMint] = useState('')
  const [name, setName] = useState('')
  const [ticker, setTicker] = useState('')
  const [touched, setTouched] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [settings, setSettings] = useState<ListingSettings>(DEFAULT_SETTINGS)
  const [coin, setCoin] = useState<{ mint: string; result: Lookup | { status: 'looking' } } | null>(null)
  const profile = coin?.result.status === 'found' ? coin.result.profile : null
  /** The lookup in progress, and what the last one wrote in the name and ticker boxes. */
  const job = useRef<AbortController | null>(null)
  const filled = useRef({ name: '', ticker: '' })
  useEffect(() => () => job.current?.abort(), [])

  /** Writes a coin's details in, but never over something the creator typed. */
  const fill = (found: CoinProfile | null) => {
    const was = filled.current
    const now = { name: found?.name ?? '', ticker: found?.ticker ?? '' }
    filled.current = now
    setName(v => (!v.trim() || v === was.name ? now.name : v))
    setTicker(v => (!v.trim() || v === was.ticker ? now.ticker : v))
  }

  const changeMint = async (value: string) => {
    const next = mintFrom(value)
    setMint(next)
    setSubmitted(false)
    if (next === coin?.mint && coin.result.status !== 'failed') return
    job.current?.abort()
    if (mintError(next)) {
      setCoin(null)
      if (coin) fill(null)
      return
    }
    const stop = new AbortController()
    job.current = stop
    setCoin({ mint: next, result: { status: 'looking' } })
    // Typed by hand, an address can look complete one character early.
    await new Promise(done => setTimeout(done, 250))
    if (stop.signal.aborted) return
    const result = await lookupCoin(next, stop.signal)
    if (stop.signal.aborted) return
    setCoin({ mint: next, result })
    fill(result.status === 'found' ? result.profile : null)
  }

  const set = <K extends keyof ListingSettings>(key: K) => (value: ListingSettings[K]) => {
    setSettings(s => ({ ...s, [key]: value }))
    setSubmitted(false)
  }

  const errors = {
    mint: mintError(mint.trim()),
    name: name.trim() ? null : 'Give the listing a name.',
    ticker: /^[A-Za-z0-9]{2,10}$/.test(ticker.trim()) ? null : 'Tickers are 2 to 10 letters or digits.',
  }
  const valid = !errors.mint && !errors.name && !errors.ticker
  const rules = rulesFor(settings)
  const shares = rules.shares
  const round = rules.roundMinutes
  const hold = rules.minHoldMinutes
  const example = splitPot(1, shares.length, rules).winners
  const holdersPct = 100 - rules.platformPct - rules.burnPct
  const hue = [...(ticker || 'WICK')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setTouched(true)
    if (valid) return setSubmitted(true)
    // Take the user to the first problem rather than leaving the errors above the fold.
    const first = (['mint', 'name', 'ticker'] as const).find(k => errors[k])
    document.getElementById(`${id}-${first}`)?.focus()
  }

  const field = 'mt-1.5 w-full rounded-lg border border-line bg-deep/60 px-3 py-2.5 text-ink placeholder:text-ink-3 focus:border-accent-text focus:outline-none'
  const show = (key: keyof typeof errors) => touched && errors[key]

  return (
    <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_380px]">
      <form onSubmit={submit} noValidate className="grid content-start gap-7">
        <div>
          <label htmlFor={`${id}-mint`} className="text-sm font-medium">
            Token mint address
          </label>
          <input
            id={`${id}-mint`}
            value={mint}
            onChange={e => void changeMint(e.target.value)}
            placeholder="Paste the address or your pump.fun link"
            spellCheck={false}
            autoComplete="off"
            aria-invalid={!!show('mint')}
            aria-describedby={`${id}-mint-help`}
            className={`${field} font-mono text-base sm:text-sm`}
          />
          <p id={`${id}-mint-help`} className={`mt-1.5 text-xs ${show('mint') ? 'text-red' : 'text-ink-3'}`}>
            {show('mint') || 'Any pump.fun token whose fee sharing can still be edited (not locked). We look up its name, ticker, picture and links for you.'}
          </p>
          <div role="status">{coin && <CoinStatus result={coin.result} hue={hue} />}</div>
        </div>

        <div className="grid gap-5 sm:grid-cols-[1fr_10rem]">
          <div>
            <label htmlFor={`${id}-name`} className="text-sm font-medium">
              Name
            </label>
            <input
              id={`${id}-name`}
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="Sunk Cost"
              aria-invalid={!!show('name')}
              aria-describedby={show('name') ? `${id}-name-err` : undefined}
              className={field}
            />
            {show('name') && (
              <p id={`${id}-name-err`} className="mt-1.5 text-xs text-red-text">
                {errors.name}
              </p>
            )}
          </div>
          <div>
            <label htmlFor={`${id}-ticker`} className="text-sm font-medium">
              Ticker
            </label>
            <input
              id={`${id}-ticker`}
              value={ticker}
              onChange={e => setTicker(e.target.value.toUpperCase())}
              placeholder="SUNK"
              aria-invalid={!!show('ticker')}
              aria-describedby={show('ticker') ? `${id}-ticker-err` : undefined}
              className={`${field} font-mono uppercase`}
            />
            {show('ticker') && (
              <p id={`${id}-ticker-err`} className="mt-1.5 text-xs text-red-text">
                {errors.ticker}
              </p>
            )}
          </div>
        </div>

        <div className="grid gap-6 rounded-xl border border-line p-5 sm:p-6">
          <div>
            <h2 className="text-lg font-semibold">How to reward your holders</h2>
            <p className="mt-1 text-sm text-ink-3">
              Pick how your pot pays. The rules that stop manipulation are the same on every listing, and nothing here can loosen them.{' '}
              <a href="/how-it-works#listing" className="text-accent-text hover:underline">
                What stays fixed
              </a>
            </p>
          </div>
          <Choice
            legend="Winners per round"
            options={SETTING_OPTIONS.winners}
            value={settings.winners}
            onChange={set('winners')}
            label={n => String(n)}
            hint={WINNER_HINT[settings.winners]}
          />
          {settings.winners > 1 && (
            <Choice
              legend="Split between places"
              options={SETTING_OPTIONS.split}
              value={settings.split}
              onChange={set('split')}
              label={s => `${SPLIT_NAME[s]} ${sharesFor(settings.winners, s).map(x => Math.round(x * 100)).join('/')}`}
              hint="How the winners' share divides from first place down."
            />
          )}
          <Choice
            legend="Round length"
            options={SETTING_OPTIONS.roundMinutes}
            value={settings.roundMinutes}
            onChange={set('roundMinutes')}
            label={m => `${m} min`}
            hint="Shorter rounds pay smaller pots more often."
          />
          <Choice
            legend="Buyback and burn"
            options={SETTING_OPTIONS.burnPct}
            value={settings.burnPct}
            onChange={set('burnPct')}
            label={p => `${p}%`}
            hint={settings.burnPct ? `${settings.burnPct}% of each payout buys your token back and burns it. It comes out of what holders get.` : 'No burn: holders get it all, after the platform share.'}
          />
          <div className="grid gap-6 border-t border-line pt-5">
            <p className="text-xs text-ink-3">Stricter limits, if you want them. The defaults are the floor.</p>
            <Choice
              legend="Hold before a wallet can be paid"
              options={SETTING_OPTIONS.holdMinutes}
              value={settings.holdMinutes}
              onChange={set('holdMinutes')}
              label={m => `${m} min`}
              hint="Longer holds make a pumped entry costlier to fake. Each buy then counts at no more than the average price over this long after it, so on a falling chart counted losses, and payouts, come out smaller."
            />
            <Choice
              legend="Smallest bag that can be paid"
              options={SETTING_OPTIONS.minBalance}
              value={settings.minBalance}
              onChange={set('minBalance')}
              label={n => `${compactTokens(n)} tokens`}
              hint="A bigger floor keeps dust wallets out of line."
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <button type="submit" className="rounded-lg bg-accent px-5 py-2.5 font-semibold text-white hover:bg-accent-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            Preview listing
          </button>
          <p className="text-xs text-ink-3">
            Planned: no listing fee. Each paying round pays out up to {R.payoutPct}% of the pot: {holdersPct}% of that to holders, {rules.platformPct}% to the platform
            {rules.burnPct ? `, ${rules.burnPct}% to buyback-and-burn` : ''}.
          </p>
        </div>

        {submitted && (
          <div role="status" className="rise-in rounded-xl border border-amber/40 bg-amber/10 p-4 text-sm text-ink-2">
            <p className="font-semibold text-amber">{IS_LIVE ? 'Listings are not open yet: nothing was created.' : 'Demo mode: nothing was created.'}</p>
            <p className="mt-1">
              Your settings are valid. When listings open, this step creates the listing with these rewards and gives you its pot address. You then add that address in
              pump.fun’s creator fee sharing from your own wallet, and rounds start as soon as fees arrive. Your keys never leave your wallet.
            </p>
          </div>
        )}
      </form>

      <aside className="lg:sticky lg:top-24 lg:self-start">
        <p className="font-mono text-[11px] tracking-wider text-ink-3 uppercase">Preview</p>
        <div className="mt-3 overflow-hidden rounded-2xl border border-line-strong bg-deep p-6">
          {profile?.banner && <Banner key={profile.banner} src={profile.banner} />}
          <div className="flex items-center gap-3">
            <CoinPicture src={profile?.image ?? null} ticker={ticker || 'WICK'} hue={hue} size={48} />
            <div className="min-w-0">
              <p className="truncate text-lg font-semibold">{name || 'Your token'}</p>
              <p className="font-mono text-xs text-ink-3">${ticker || 'TICKER'}</p>
            </div>
          </div>
          {coin && profile && (
            <ul className="mt-3 flex flex-wrap gap-x-4 font-mono text-xs">
              {[...profile.links, { label: 'pump.fun', url: pumpFunCoin(coin.mint) }].map(l => (
                <li key={l.url}>
                  <a href={l.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex min-h-11 items-center text-accent-text hover:underline">
                    {l.label} ↗
                  </a>
                </li>
              ))}
            </ul>
          )}
          <dl className="mt-6 grid grid-cols-2 gap-4 font-mono text-sm">
            <div>
              <dt className="text-[11px] tracking-wider text-ink-3 uppercase">Pays every</dt>
              <dd className="text-xl">{round} min</dd>
            </div>
            <div>
              <dt className="text-[11px] tracking-wider text-ink-3 uppercase">Hold first</dt>
              <dd className="text-xl">{hold} min</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-[11px] tracking-wider text-ink-3 uppercase">Smallest bag paid</dt>
              <dd className="text-xl">{rules.minBalance.toLocaleString('en-US')} tokens</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-[11px] tracking-wider text-ink-3 uppercase">
                {shares.length === 1 ? '1 winner a round' : `${shares.length} winners a round`}
              </dt>
              <dd className="mt-2 flex h-2 gap-px overflow-hidden rounded-full">
                {shares.map((s, i) => (
                  <span key={i} className={BAR[i]} style={{ width: `${s * 100}%` }} />
                ))}
              </dd>
              <dd className="mt-3 grid gap-1 text-xs">
                <span className="text-ink-3">From a 1 SOL pot, when every place is filled:</span>
                {example.map((w, i) => (
                  <span key={i} className="flex justify-between">
                    <span className="text-ink-2">#{i + 1} · {Math.round(shares[i] * 100)}%</span>
                    <span className="text-mint tabular">+{sol(w)} SOL</span>
                  </span>
                ))}
                <span className="flex justify-between text-ink-3">
                  <span>burn · platform</span>
                  <span className="tabular">
                    {sol(splitPot(1, shares.length, rules).burn)} · {sol(splitPot(1, shares.length, rules).platform)} SOL
                  </span>
                </span>
                <span className="text-ink-3">Each winner is paid at most what it is down; the rest stays in the pot.</span>
              </dd>
            </div>
          </dl>
        </div>
        <ol className="mt-6 grid gap-3 text-sm text-ink-3">
          <li>
            <span className="font-mono text-accent-text">1 ·</span> Pick your rewards and create the listing here.
          </li>
          <li>
            <span className="font-mono text-accent-text">2 ·</span> In pump.fun, share creator fees with the pot address you get. You sign that from
            your own wallet; nobody asks for your keys.
          </li>
          <li>
            <span className="font-mono text-accent-text">3 ·</span> Rounds run on the clock. When someone qualifies, the payout goes to their wallet in SOL.
          </li>
        </ol>
      </aside>
    </div>
  )
}

/** What the lookup found, under the address box. */
function CoinStatus({ result, hue }: { result: Lookup | { status: 'looking' }; hue: number }) {
  if (result.status === 'looking') return <p className="mt-2 text-sm text-ink-3">Looking the coin up…</p>
  if (result.status === 'failed') return <p className="mt-2 text-sm text-amber">Couldn’t reach the token lists. Type the name and ticker yourself.</p>
  if (result.status === 'unknown') {
    return (
      <p className="mt-2 text-sm text-amber">
        No token list knows this address yet. Check it’s the coin’s address, not its pool’s. A brand-new coin can take a few minutes: you can type its name and
        ticker yourself.
      </p>
    )
  }
  const { name, ticker, image, warning } = result.profile
  return (
    <>
      <p className="mt-2 flex items-center gap-2 text-sm text-mint">
        <CoinPicture src={image} ticker={ticker ?? '?'} hue={hue} size={28} />
        <span className="min-w-0 truncate">
          Found {name ?? 'it'}
          {ticker && ` ($${ticker})`}
        </span>
      </p>
      {warning && <p className="mt-1 text-sm text-amber">{warning}</p>}
    </>
  )
}

/** The coin's own picture, or its initials when it has none or it won't load. */
function CoinPicture({ src, ...art }: { src: string | null; ticker: string; hue: number; size: number }) {
  const [broken, setBroken] = useState<string | null>(null)
  if (!src || broken === src) return <CoinArt {...art} />
  return (
    // eslint-disable-next-line @next/next/no-img-element -- the picture is on the token list's servers, not ours
    <img
      src={src}
      width={art.size}
      height={art.size}
      alt=""
      referrerPolicy="no-referrer"
      onError={() => setBroken(src)}
      className="shrink-0 rounded-full object-cover"
      style={{ width: art.size, height: art.size }}
    />
  )
}

function Banner({ src }: { src: string }) {
  const [broken, setBroken] = useState(false)
  if (broken) return null
  return (
    // eslint-disable-next-line @next/next/no-img-element -- as above
    <img src={src} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="-mx-6 -mt-6 mb-5 aspect-3/1 w-[calc(100%+3rem)] max-w-none object-cover" />
  )
}

/** One setting as a row of radio buttons: a real fieldset, so keyboards and screen readers get a group. */
function Choice<T extends string | number>({
  legend,
  options,
  value,
  onChange,
  label,
  hint,
}: {
  legend: string
  options: readonly T[]
  value: T
  onChange: (value: T) => void
  label: (value: T) => string
  hint: string
}) {
  const name = useId()
  const hintId = useId()
  return (
    <fieldset>
      <legend className="text-sm font-medium">{legend}</legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {options.map(opt => (
          <label key={String(opt)} className="cursor-pointer">
            <input
              type="radio"
              name={name}
              value={String(opt)}
              checked={opt === value}
              onChange={() => onChange(opt)}
              aria-describedby={hintId}
              className="peer sr-only"
            />
            <span className="inline-flex min-h-11 items-center rounded-lg border border-line px-3.5 font-mono text-sm text-ink-2 peer-checked:border-accent-text peer-checked:bg-accent/20 peer-checked:text-ink peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent-text hover:border-line-strong">
              {label(opt)}
            </span>
          </label>
        ))}
      </div>
      <p id={hintId} className="mt-1.5 text-xs text-ink-3">
        {hint}
      </p>
    </fieldset>
  )
}
