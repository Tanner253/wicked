import { DEFAULT_RULES } from '@/engine/rules'

const { burnPct, platformPct } = DEFAULT_RULES
export const HOLDERS_PCT = 100 - burnPct - platformPct

/** How every payout is divided, on every listing. */
export function SplitBar() {
  const parts = [
    { pct: HOLDERS_PCT, label: 'to the holders in line', bar: 'bg-mint' },
    { pct: burnPct, label: 'buys $WICK and burns it', bar: 'bg-amber' },
    { pct: platformPct, label: 'runs Wicked', bar: 'bg-accent' },
  ]
  return (
    <div>
      <div aria-hidden className="flex h-4 gap-1">
        {parts.map(p => (
          <span key={p.label} className={`rounded-sm ${p.bar}`} style={{ width: `${p.pct}%` }} />
        ))}
      </div>
      <dl className="mt-5 grid gap-x-8 gap-y-5 sm:grid-cols-3">
        {parts.map(p => (
          <div key={p.label}>
            <dt className="sr-only">{p.label}</dt>
            <dd>
              <span className="display block text-5xl font-semibold tabular">{p.pct}%</span>
              <span className="mt-1 flex items-center gap-2 text-ink-2">
                <span aria-hidden className={`size-2.5 shrink-0 rounded-sm ${p.bar}`} />
                {p.label}
              </span>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
