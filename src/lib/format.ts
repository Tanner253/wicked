export function shortAddress(address: string): string {
  return `${address.slice(0, 4)}…${address.slice(-4)}`
}

export function sol(n: number, digits?: number): string {
  if (!Number.isFinite(n) || n === 0) return '0'
  const d = digits ?? (Math.abs(n) >= 10 ? 1 : Math.abs(n) >= 1 ? 2 : 3)
  return n.toFixed(d)
}

export function pct(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return '—'
  return `${n > 0 ? '+' : ''}${n.toFixed(1)}%`
}

/** How far under water, unsigned, for sentences that already say "down" or "below". */
export function depth(n: number): string {
  return `${Math.abs(n).toFixed(1)}%`
}

const COMPACT = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
export function compact(n: number): string {
  return COMPACT.format(n)
}

/** 1st, 2nd, 3rd... for places in a round (at most 10). */
export const ordinal = (n: number) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`

/** m:ss for a countdown. */
export function clock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

/** How long something has lasted: "24 min", "12 h 24 min", "3 d 4 h". */
export function lasted(ms: number): string {
  const m = Math.max(0, Math.floor(ms / 60_000))
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  return h < 48 ? `${h} h ${m % 60} min` : `${Math.floor(h / 24)} d ${h % 24} h`
}

/** "3 min ago" style. Spelled out, so small caps can't turn minutes into "M" (millions). */
export function ago(ms: number): string {
  const m = Math.floor(ms / 60_000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.floor(m / 60)
  return h < 48 ? `${h} h ${m % 60} min ago` : `${Math.floor(h / 24)} d ${h % 24} h ago`
}
