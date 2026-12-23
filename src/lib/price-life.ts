import type { PricePoint } from './chart'

/** A coin's whole price history as it is sent: small, because every chart asks for it once. */
export interface PriceLife {
  /** When this was built, unix ms. */
  now: number
  /** The coin's first trade, unix ms. */
  since: number
  /** Seconds after `since`, and SOL per token. Oldest first. */
  points: [number, number][]
}

export const unpack = (life: PriceLife): PricePoint[] => life.points.map(([s, price]) => ({ at: life.since + s * 1000, price }))

/** The live feed's prices, with everything from before they start in front of them. */
export function joined(life: readonly PricePoint[] | null | undefined, recent: readonly PricePoint[]): readonly PricePoint[] {
  if (!life?.length || !recent.length) return recent
  const from = recent[0].at
  return [...life.filter(p => p.at < from), ...recent]
}
