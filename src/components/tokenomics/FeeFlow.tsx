'use client'

import { useState } from 'react'
import { splitFees, splitPot } from '@/engine/payout'
import type { Rules } from '@/engine/rules'
import { sol } from '@/lib/format'

/** One place the SOL ends up, with the ink it has everywhere on the site. */
const INK = {
  holders: { fill: 'bg-mint text-abyss', dot: 'bg-mint' },
  burn: { fill: 'bg-amber text-abyss', dot: 'bg-amber' },
  platform: { fill: 'bg-accent text-white', dot: 'bg-accent' },
  stays: { fill: 'bg-haze text-ink-2', dot: 'bg-ink-3' },
} as const

interface Case {
  id: string
  label: string
  rules: Rules
}

/** Follows 1 SOL of creator fees to where it ends up, worked out by the same code that pays rounds. */
export function FeeFlow({ cases }: { cases: Case[] }) {
  const [at, setAt] = useState(0)
  const { rules } = cases[at]
  const fees = splitFees(1, rules)
  const split = splitPot(fees.pot, rules.shares.length, rules)
  const holders = split.winners.reduce((a, b) => a + b, 0)
  const holdersPct = 100 - rules.burnPct - rules.platformPct
  const ends = [
    { ink: INK.holders, label: 'Paid to holders', value: holders, note: `${holdersPct}% of the payout, in SOL, straight to their wallets.` },
    {
      ink: INK.burn,
      label: 'Buys and burns $WICK',
      value: fees.burn + split.burn,
      note: rules.feeBurnPct ? `${rules.feeBurnPct}% of the fee before the pot fills, then ${rules.burnPct}% of the payout.` : `${rules.burnPct}% of the payout.`,
    },
    { ink: INK.platform, label: 'Runs Wicked', value: split.platform, note: `${rules.platformPct}% of the payout.` },
    { ink: INK.stays, label: 'Stays in the pot', value: split.carry, note: `${100 - rules.payoutPct}% seeds the next round.` },
  ]

  return (
    <div className="rounded-xl border border-line-strong bg-deep">
      <div role="group" aria-label="Whose fees" className="grid grid-cols-2 border-b border-line">
        {cases.map((c, i) => (
          <button
            key={c.id}
            type="button"
            aria-pressed={i === at}
            onClick={() => setAt(i)}
            className={`relative min-h-12 px-4 py-3 text-left font-semibold ${i ? 'border-l border-line' : ''} ${i === at ? 'bg-haze/40 text-ink' : 'text-ink-2 hover:text-ink'}`}
          >
            {c.label}
            {i === at && <span aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 bg-accent" />}
          </button>
        ))}
      </div>

      <div className="p-4 sm:p-6" aria-hidden>
        <p className="font-mono text-[11px] tracking-wider text-ink-3 uppercase">1 · A trade pays its creator fee</p>
        <div className="mt-2 flex h-12 items-center rounded-md bg-ink px-4 font-semibold text-abyss">1 SOL of fees</div>

        <p className="mt-6 font-mono text-[11px] tracking-wider text-ink-3 uppercase">2 · {rules.feeBurnPct ? 'The burn comes off first' : 'All of it fills the pot'}</p>
        <div className="mt-2 flex h-12 gap-1 text-sm">
          {rules.feeBurnPct > 0 && (
            <div className={`flex items-center justify-center overflow-hidden rounded-md font-mono font-semibold ${INK.burn.fill}`} style={{ width: `${rules.feeBurnPct}%` }}>
              {rules.feeBurnPct}%
            </div>
          )}
          <div className="flex min-w-0 flex-1 items-center rounded-md border border-line-strong px-4 font-semibold">
            The pot<span className="ml-auto font-mono font-normal text-ink-2">{sol(fees.pot, 2)} SOL</span>
          </div>
        </div>

        <p className="mt-6 font-mono text-[11px] tracking-wider text-ink-3 uppercase">3 · At 0:00 the pot pays out</p>
        <div className="mt-2 flex h-12 gap-1 font-mono text-sm font-semibold">
          {rules.feeBurnPct > 0 && <div style={{ width: `${rules.feeBurnPct}%` }} />}
          <div className="flex min-w-0 flex-1 gap-1">
            <div className={`flex items-center rounded-md px-4 ${INK.holders.fill}`} style={{ width: `${holdersPct}%` }}>
              {holdersPct}% to holders
            </div>
            <div className={`flex items-center justify-center rounded-md ${INK.burn.fill}`} style={{ width: `${rules.burnPct}%` }}>
              <span className="hidden sm:inline">{rules.burnPct}%</span>
            </div>
            <div className={`flex items-center justify-center rounded-md ${INK.platform.fill}`} style={{ width: `${rules.platformPct}%` }}>
              <span className="hidden md:inline">{rules.platformPct}%</span>
            </div>
          </div>
        </div>
      </div>

      <dl className="grid border-t border-line sm:grid-cols-2 lg:grid-cols-4" aria-live="polite">
        {ends.map((e, i) => (
          <div key={e.label} className={`border-line p-4 sm:px-6 ${i ? 'border-t sm:border-t-0' : ''} ${i % 2 ? 'sm:border-l' : ''} ${i > 1 ? 'sm:border-t lg:border-t-0' : ''} ${i === 2 ? 'lg:border-l' : ''}`}>
            <dt className="flex items-center gap-2 text-sm text-ink-2">
              <span aria-hidden className={`size-2.5 rounded-sm ${e.ink.dot}`} />
              {e.label}
            </dt>
            <dd className="display mt-1 text-3xl font-semibold tabular">
              {sol(e.value, 3)} <span className="text-base text-ink-3">SOL</span>
            </dd>
            <dd className="mt-1 text-xs text-ink-3">{e.note}</dd>
          </div>
        ))}
      </dl>
      <p className="border-t border-line px-4 py-3 text-xs text-ink-3 sm:px-6">
        When every place in the round is filled. Nobody is paid more than they are down: whatever that holds back stays in the pot, and the burn and platform shares of the payout shrink with it.
      </p>
    </div>
  )
}
