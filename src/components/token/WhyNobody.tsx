import type { MarketView } from '@/data/view'
import { blockedBy, whyNobody } from '@/lib/why'

/** Every wallet that isn't in line right now, by the rule that keeps it out. */
export function WhyNobody({ market, className = '' }: { market: MarketView; className?: string }) {
  const lines = whyNobody(market.blocked ?? blockedBy(market.ranked()), market.rules)
  if (lines.length === 0) return null
  return (
    <ul className={`grid gap-1.5 text-sm text-ink-3 ${className}`}>
      {lines.map(({ id, n, text }) => (
        <li key={id} className="grid grid-cols-[2.25rem_minmax(0,1fr)] gap-2">
          <span className="text-right font-mono text-ink-2 tabular">{n}</span>
          <span>{text}</span>
        </li>
      ))}
    </ul>
  )
}
