/**
 * What one SOL costs in dollars, for showing amounts. Nothing the rules or the
 * payouts do depends on it. Three public price feeds, tried in order.
 */

interface Source {
  name: string
  url: string
  read(body: unknown): number
}

type Json = Record<string, never>
const at = (body: unknown, ...path: (string | number)[]): unknown => path.reduce<unknown>((v, k) => (v as Json | null | undefined)?.[k as string], body)

const WRAPPED_SOL = 'So11111111111111111111111111111111111111112'

export const SOURCES: readonly Source[] = [
  { name: 'Coinbase', url: 'https://api.coinbase.com/v2/prices/SOL-USD/spot', read: b => Number(at(b, 'data', 'amount')) },
  { name: 'Kraken', url: 'https://api.kraken.com/0/public/Ticker?pair=SOLUSD', read: b => Number(at(b, 'result', 'SOLUSD', 'c', 0)) },
  { name: 'Jupiter', url: `https://lite-api.jup.ag/price/v3?ids=${WRAPPED_SOL}`, read: b => Number(at(b, WRAPPED_SOL, 'usdPrice')) },
]

const TIMEOUT_MS = 2_500

/** The first feed to give a sensible price, or null if none does. */
export async function fetchSolUsd(get: typeof fetch = fetch): Promise<number | null> {
  for (const s of SOURCES) {
    try {
      const res = await get(s.url, { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) })
      if (!res.ok) continue
      const usd = s.read(await res.json())
      if (Number.isFinite(usd) && usd > 0) return Math.round(usd * 100) / 100
    } catch {
      // Slow, down or changed its answer: ask the next one.
    }
  }
  return null
}
