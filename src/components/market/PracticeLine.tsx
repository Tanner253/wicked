import { Money } from '@/components/site/Money'
import { Who } from '@/components/token/Who'
import { depth, ordinal, shortAddress } from '@/lib/format'
import type { PracticeFinish } from '@/lib/practice-finish'

const MISSED = 3

/** Who a full pot would have paid in a round that rolled over. Amber and never signed with a plus: nobody got this. */
export function PracticeLine({ finish: f }: { finish: PracticeFinish }) {
  return (
    <section aria-labelledby="finish-heading">
      <h2 id="finish-heading" className="font-mono text-[11px] tracking-wider text-amber uppercase">
        Practice finish · nothing was sent
      </h2>
      <p className="mt-2 max-w-xl text-sm text-ink-2">
        With <Money sol={f.needs} /> in the pot, the least it pays from, {f.places.length === 1 ? 'this wallet' : `these ${f.places.length} wallets`} would have been paid:
      </p>
      <ol className="mt-3 divide-y divide-line border-y border-line">
        {f.places.map(p => (
          <li key={p.wallet} className="grid grid-cols-[3rem_minmax(0,1fr)_auto] items-center gap-3 py-3">
            <span className="font-mono text-sm text-ink-3">{ordinal(p.place)}</span>
            <span className="min-w-0">
              <span className="block truncate font-mono text-ink-2"><Who wallet={p.wallet} /></span>
              <span className="block font-mono text-xs text-ink-3">{depth(p.drawdownPct)} down</span>
            </span>
            <span className="text-right font-mono text-sm text-amber tabular">would get <Money sol={p.sol} /></span>
          </li>
        ))}
      </ol>
      {f.behind > 0 && <p className="mt-2 text-sm text-ink-3">And {f.behind} more in line behind them.</p>}
      {f.missed.length > 0 && (
        <>
          <h3 className="mt-6 text-sm font-semibold">As far down, but out by one rule</h3>
          <ul className="mt-2 divide-y divide-line border-y border-line text-sm">
            {f.missed.slice(0, MISSED).map(m => (
              <li key={m.wallet} className="grid grid-cols-[7rem_4rem_minmax(0,1fr)] items-baseline gap-3 py-2">
                <span className="font-mono text-ink-2">{shortAddress(m.wallet)}</span>
                <span className="text-right font-mono text-xs text-ink-3">{depth(m.drawdownPct)}</span>
                <span className="text-ink-3">{m.why}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
