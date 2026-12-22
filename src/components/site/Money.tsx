'use client'

import { useMemo, useSyncExternalStore } from 'react'
import { money, signedMoney, usd, type Currency } from '@/lib/money'

/**
 * The SOL/USD switch: one choice for the whole site, kept in this browser, and
 * the dollar price it needs. Dollars are the default, because that is how
 * market caps are read; the site falls back to SOL while there is no price.
 */

interface State {
  currency: Currency
  /** Dollars per SOL, or null while unknown. */
  rate: number | null
}

const CURRENCY_KEY = 'wicked.currency'
const RATE_KEY = 'wicked.sol-usd'
const REFRESH_MS = 5 * 60_000
/** A stored price this old is better than none for the second the fresh one takes. */
const STALE_MS = 6 * 60 * 60_000

const ON_SERVER: State = { currency: 'usd', rate: null }

/** Private windows can refuse storage: the switch still works, it just isn't remembered. */
const stored = (key: string): string | null => {
  try {
    return globalThis.localStorage?.getItem(key) ?? null
  } catch {
    return null
  }
}
const store = (key: string, value: string) => {
  try {
    globalThis.localStorage?.setItem(key, value)
  } catch {}
}

let state: State | null = null
let checkedAt = 0
let timer: ReturnType<typeof setInterval> | null = null
const listeners = new Set<() => void>()

function current(): State {
  if (state) return state
  const [rate, at] = (stored(RATE_KEY) ?? '').split('@').map(Number)
  const usable = rate > 0 && Date.now() - at < STALE_MS
  if (usable) checkedAt = at
  return (state = { currency: stored(CURRENCY_KEY) === 'sol' ? 'sol' : 'usd', rate: usable ? rate : null })
}

function set(patch: Partial<State>) {
  state = { ...current(), ...patch }
  for (const l of listeners) l()
}

async function refresh() {
  if (globalThis.document?.visibilityState === 'hidden' || Date.now() - checkedAt < REFRESH_MS - 1_000) return
  checkedAt = Date.now()
  try {
    const res = await fetch('/api/sol-price')
    const body = res.ok ? ((await res.json()) as { usd?: number }) : null
    if (body?.usd && body.usd > 0) {
      store(RATE_KEY, `${body.usd}@${Date.now()}`)
      set({ rate: body.usd })
    } else checkedAt -= REFRESH_MS - 30_000
  } catch {
    // Try again in half a minute rather than in five.
    checkedAt -= REFRESH_MS - 30_000
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (!timer) {
    current()
    void refresh()
    timer = setInterval(refresh, 30_000)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && timer) {
      clearInterval(timer)
      timer = null
    }
  }
}

export interface MoneyFormat {
  currency: Currency
  rate: number | null
  /** An amount of SOL, in the chosen currency. */
  fmt(sol: number): string
  signed(sol: number): string
  /** The same amount in the other currency, or null without a dollar price. */
  other(sol: number): string | null
}

export function useMoney(): MoneyFormat {
  const s = useSyncExternalStore(subscribe, current, () => ON_SERVER)
  return useMemo(() => {
    const currency: Currency = s.currency === 'usd' && s.rate ? 'usd' : 'sol'
    return {
      currency,
      rate: s.rate,
      fmt: n => money(n, currency, s.rate),
      signed: n => signedMoney(n, currency, s.rate),
      other: n => (s.rate ? money(n, currency === 'usd' ? 'sol' : 'usd', s.rate) : null),
    }
  }, [s])
}

/** One amount, for places that need nothing else from the hook. */
export function Money({ sol, signed = false }: { sol: number; signed?: boolean }) {
  const m = useMoney()
  return <>{signed ? m.signed(sol) : m.fmt(sol)}</>
}

export function CurrencySwitch({ className = '' }: { className?: string }) {
  const { currency, rate } = useMoney()
  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <div role="group" aria-label="Show amounts in" className="flex rounded-lg border border-line p-0.5 font-mono text-xs">
        {(['usd', 'sol'] as const).map(c => (
          <button
            key={c}
            type="button"
            aria-pressed={currency === c}
            disabled={c === 'usd' && !rate}
            onClick={() => {
              store(CURRENCY_KEY, c)
              set({ currency: c })
            }}
            className={`inline-flex min-h-11 min-w-12 items-center justify-center rounded-md px-3 disabled:opacity-40 sm:min-h-0 sm:py-1 ${currency === c ? 'bg-ink text-abyss' : 'text-ink-2 hover:text-ink'}`}
          >
            {c.toUpperCase()}
          </button>
        ))}
      </div>
      {rate && <span className="hidden font-mono text-[11px] whitespace-nowrap text-ink-3 sm:inline">1 SOL = {usd(rate)}</span>}
    </div>
  )
}
