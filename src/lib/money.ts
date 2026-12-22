import { sol } from './format'

/** Which money amounts are shown in. Everything is worked out and paid in SOL either way. */
export type Currency = 'usd' | 'sol'

const trim = (s: string) => s.replace(/\.0+$/, '')

/** Dollars the way traders write them: $15k, $1.24M, $4.10, <$0.01. */
export function usd(n: number): string {
  if (!Number.isFinite(n) || n === 0) return '$0'
  const a = Math.abs(n)
  const s = n < 0 ? '\u2212' : ''
  if (a >= 999_950_000) return `${s}$${trim((a / 1e9).toFixed(2))}B`
  if (a >= 999_950) return `${s}$${trim((a / 1e6).toFixed(2))}M`
  if (a >= 99_950) return `${s}$${(a / 1e3).toFixed(0)}k`
  if (a >= 999.5) return `${s}$${trim((a / 1e3).toFixed(1))}k`
  if (a >= 99.95) return `${s}$${a.toFixed(0)}`
  if (a >= 0.005) return `${s}$${a.toFixed(2)}`
  return `${s}<$0.01`
}

/** SOL with its unit, shortened once it runs to five figures. */
export function solText(n: number): string {
  const a = Math.abs(n)
  const s = n < 0 ? '\u2212' : ''
  if (a >= 9_999.5) return `${s}${trim((a / 1e3).toFixed(1))}k SOL`
  return `${s}${sol(a)} SOL`
}

/** One amount of SOL in the chosen currency. Without a dollar price it stays in SOL. */
export function money(n: number, currency: Currency, rate: number | null): string {
  return currency === 'usd' && rate ? usd(n * rate) : solText(n)
}

/** The same with its sign always shown, for profit and loss. */
export function signedMoney(n: number, currency: Currency, rate: number | null): string {
  return `${n > 0 ? '+' : ''}${money(n, currency, rate)}`
}
