/** A small price line. Stretches to its box; the stroke stays crisp. Points that carry a time are placed by it. */
export function Sparkline({ prices, className = 'h-8 w-24', points = 120 }: { prices: readonly { price: number; at?: number }[]; className?: string; points?: number }) {
  const data = prices.slice(-points)
  if (data.length < 2) return <span className={className} />
  const lo = Math.min(...data.map(p => p.price))
  const hi = Math.max(...data.map(p => p.price))
  const span = hi - lo || hi || 1
  const [from, to] = [data[0].at, data[data.length - 1].at]
  const x = (p: { at?: number }, i: number) => (from != null && to != null && p.at != null && to > from ? (p.at - from) / (to - from) : i / (data.length - 1)) * 100
  const d = data.map((p, i) => `${i ? 'L' : 'M'}${x(p, i).toFixed(2)},${(38 - ((p.price - lo) / span) * 36).toFixed(2)}`).join('')
  const up = data[data.length - 1].price >= data[0].price
  return (
    <svg viewBox="0 0 100 40" preserveAspectRatio="none" className={className} aria-hidden>
      <path d={d} fill="none" stroke={up ? 'var(--color-accent-text)' : 'var(--color-red)'} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}
