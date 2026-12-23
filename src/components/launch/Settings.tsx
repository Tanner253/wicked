'use client'

import { useId } from 'react'
import { TokenBanner } from '@/components/token/TokenBanner'
import { SETTING_OPTIONS, rulesFor, sharesFor, splitLabel, type ListingSettings, type SplitStyle } from '@/engine/listing'
import { smallestPot, splitPot, tooSmall } from '@/engine/payout'
import type { Rules } from '@/engine/rules'
import { MIN_POT_SOL, hueOf } from '@/live/listing-public'
import { ordinal, sol } from '@/lib/format'
import { useCoinProfile } from '@/lib/use-coin-profile'

/** The fixed menu a listing picks from, and what the picks mean. The preview on /launch and the real thing on /launch/[mint] share both. */

const SPLIT_NAME: Record<SplitStyle, string> = { top: 'Top-heavy', balanced: 'Balanced', even: 'Even' }
const WINNER_HINT: Record<ListingSettings['winners'], string> = {
  1: 'One payout a round, up to what that wallet is down. The rest stays in the pot.',
  2: 'Two payouts a round.',
  3: 'The default: three payouts a round.',
  5: 'Smaller payouts, more holders paid each round.',
  10: 'The most holders paid. Shares get small, so this suits a pot that fills fast.',
}
const BAR = ['bg-mint', 'bg-mint/75', 'bg-mint/55', 'bg-mint/40', 'bg-mint/25']
const compactTokens = (n: number) => new Intl.NumberFormat('en-US', { notation: 'compact' }).format(n)

/** The settings card: everything a project can choose. */
export function SettingsCard({ settings, onChange }: { settings: ListingSettings; onChange: (next: ListingSettings) => void }) {
  const set = <K extends keyof ListingSettings>(key: K) => (value: ListingSettings[K]) => onChange({ ...settings, [key]: value })
  return (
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
          label={s => `${SPLIT_NAME[s]} ${splitLabel(sharesFor(settings.winners, s))}`}
          hint="How the winners' share divides from first place down."
        />
      )}
      <PlaceTable rules={rulesFor(settings)} />
      <Choice
        legend="Round length"
        options={SETTING_OPTIONS.roundMinutes}
        value={settings.roundMinutes}
        onChange={set('roundMinutes')}
        label={m => `${m} min`}
        hint="Shorter rounds pay smaller pots more often."
      />
      <Choice
        legend="Smallest pot that pays"
        options={SETTING_OPTIONS.minPot}
        value={settings.minPot}
        onChange={set('minPot')}
        label={n => (n > 0 ? `${n} SOL` : 'Any size')}
        hint="Until the pot holds this much, every round rolls over. It pays less often, and more each time."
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
  )
}

/** The rules those settings make, with an example round. */
export function RulesPreview({ rules }: { rules: Rules }) {
  const { shares, roundMinutes: round, minHoldMinutes: hold } = rules
  return (
    <dl className="mt-6 grid grid-cols-2 gap-4 font-mono text-sm">
      <div>
        <dt className="text-[11px] tracking-wider text-ink-3 uppercase">Pays every</dt>
        <dd className="text-xl">{round} min</dd>
      </div>
      <div>
        <dt className="text-[11px] tracking-wider text-ink-3 uppercase">Hold first</dt>
        <dd className="text-xl">{hold} min</dd>
      </div>
      <div>
        <dt className="text-[11px] tracking-wider text-ink-3 uppercase">Smallest bag paid</dt>
        <dd className="text-xl">{compactTokens(rules.minBalance)} tokens</dd>
      </div>
      <div>
        <dt className="text-[11px] tracking-wider text-ink-3 uppercase">Smallest pot that pays</dt>
        <dd className="text-xl">{rules.minPotSol > 0 ? `${rules.minPotSol} SOL` : 'Any size'}</dd>
      </div>
      <div className="col-span-2">
        <dt className="text-[11px] tracking-wider text-ink-3 uppercase">
          {shares.length === 1 ? '1 winner a round' : `${shares.length} winners a round`}
        </dt>
        <dd className="mt-2 flex h-2 gap-px overflow-hidden rounded-full">
          {shares.map((s, i) => (
            <span key={i} className={BAR[Math.min(i, BAR.length - 1)]} style={{ width: `${s * 100}%` }} />
          ))}
        </dd>
        <dd className="mt-3 text-xs text-ink-3">Each winner is paid at most what it is down. The rest stays in the pot.</dd>
      </div>
    </dl>
  )
}

const POTS = [0.1, 0.5, 2]

/** What each place gets at a few pot sizes, worked out by the engine that pays, and when the last place gets too small to send. */
function PlaceTable({ rules }: { rules: Rules }) {
  const places = rules.shares.length
  const pots = POTS.map(pot => {
    const { winners } = splitPot(pot, places, rules)
    return { pot, winners, none: tooSmall(pot, winners, Math.max(MIN_POT_SOL, rules.minPotSol)) }
  })
  const from = smallestPot(rules, MIN_POT_SOL)
  return (
    <div>
      <table className="w-full text-right font-mono text-sm tabular">
        <caption className="mb-2 text-left font-sans text-sm text-ink-2">What each place gets from pots of three sizes, when every place is filled</caption>
        <thead className="text-xs text-ink-3">
          <tr className="border-b border-line">
            <th scope="col" className="py-1.5 text-left font-normal">
              Place
            </th>
            {POTS.map(pot => (
              <th key={pot} scope="col" className="py-1.5 font-normal">
                {pot} SOL<span className="sr-only sm:not-sr-only"> pot</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rules.shares.map((share, i) => (
            <tr key={i} className="border-b border-line/60">
              <th scope="row" className="py-1.5 text-left font-normal whitespace-nowrap text-ink-2">
                {ordinal(i + 1)} <span className="text-ink-3">{Math.round(share * 100)}%</span>
              </th>
              {pots.map(p => (
                <td key={p.pot} className={`py-1.5 ${p.none ? 'text-amber' : 'text-ink'}`}>
                  {p.none ? 'rolls over' : sol(p.winners[i])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {from > Math.max(MIN_POT_SOL, rules.minPotSol) ? (
        <p className="mt-3 border-l-4 border-amber pl-4 text-sm text-ink-2">
          With {places} winners a round can only pay once the pot holds about {sol(from)} SOL. Below that, {ordinal(places)} place is less than Solana lets us send, and the whole pot rolls over.
        </p>
      ) : (
        <p className="mt-3 text-xs text-ink-3">A round pays once the pot holds {from} SOL. Smaller pots roll over.</p>
      )}
    </div>
  )
}

/** Made-up prices, for a coin whose own aren't known here yet. */
const EXAMPLE = { prices: Array.from({ length: 30 }, (_, i) => ({ at: i, price: 5 + 3 * Math.sin(i / 3.1) + 1.6 * Math.sin(i * 1.7) })) }

/** The top of the coin's page as it will look: its own banner, or the one drawn for coins without. */
export function BannerPreview({ mint, name, ticker, className = '' }: { mint: string; name: string; ticker: string; className?: string }) {
  const profile = useCoinProfile(mint)
  const token = { mint, slug: mint, name, ticker, tagline: '', seed: 0, ageMinutes: 0, hue: hueOf(ticker) }
  return (
    <figure className={className}>
      <TokenBanner token={token} market={EXAMPLE} />
      {profile !== undefined && !profile?.banner && (
        <figcaption className="px-6 pt-2 text-xs text-ink-3">
          This coin has no banner on the token lists, so its page draws one from its price. <span className="text-amber">Example prices here.</span>
        </figcaption>
      )}
    </figure>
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
