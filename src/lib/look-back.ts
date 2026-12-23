import { DEFAULT_SETTINGS, rulesFor } from '@/engine/listing'
import { smallestPot } from '@/engine/payout'
import { MIN_POT_SOL } from '@/live/listing-public'

/**
 * What a pump.fun coin's last 24 hours of trading would have put in a pot:
 * its volume, times what pump.fun pays the creator of a coin that size. An
 * estimate, and called one wherever it shows. Tried on $WICK on December 23,
 * 2026, it said 2.5 SOL for a day that, going by the pot, brought in between
 * 2.5 and 3.1.
 */

/** A part of the day, traded in one place at about one market cap. */
export interface Stretch {
  /** pump.fun's own curve, or the PumpSwap pool a coin moves to. They pay creators by different tables. */
  venue: 'curve' | 'pool'
  sol: number
  /** Market cap in SOL. */
  cap: number
}

export interface Traded {
  /** Dollars per SOL, as the coin's own price has it. */
  solUsd: number
  stretches: Stretch[]
  /** 24, or less for a coin that is younger than that. */
  hours: number
}

/** The creator's part of a trade, in hundredths of a percent, from each market cap (in SOL) up. Lowest first. */
export type FeeTable = readonly { from: number; bps: number }[]
export interface FeeTables {
  curve: FeeTable
  pool: FeeTable
}

const SOL_MINT = 'So11111111111111111111111111111111111111112'
type Json = Record<string, unknown>
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {})
const amount = (v: unknown) => (Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0)

/**
 * Reads DexScreener's answer about a coin. Only pump.fun's curve and the coin's
 * own pool there count: a pool somebody else opened pays the creator nothing.
 * Null when it lists neither.
 */
export function readTrading(mint: string, pool: string, dex: unknown, now: number): Traded | null {
  const pairs = (Array.isArray(dex) ? dex.map(obj) : []).filter(
    p => p.chainId === 'solana' && obj(p.baseToken).address === mint && obj(p.quoteToken).address === SOL_MINT && (p.dexId === 'pumpfun' || (p.dexId === 'pumpswap' && p.pairAddress === pool)),
  )
  const stretches: Stretch[] = []
  let [solUsd, most, since] = [0, -1, now]
  for (const p of pairs) {
    const rate = amount(p.priceUsd) / amount(p.priceNative)
    const cap = (amount(p.marketCap) || amount(p.fdv)) / rate
    if (!Number.isFinite(rate) || rate <= 0 || !Number.isFinite(cap)) continue
    const [volume, change] = [obj(p.volume), obj(p.priceChange)]
    const day = amount(volume.h24)
    if (day > most) [solUsd, most] = [rate, day]
    if (amount(p.pairCreatedAt)) since = Math.min(since, amount(p.pairCreatedAt))
    // The rate goes by the market cap, and that can halve in an hour. So each stretch gets the one between its two ends.
    const was = (h: string) => cap / Math.max(0.001, 1 + (Number(change[h]) || 0) / 100)
    const [h1, h6] = [Math.min(day, amount(volume.h1)), Math.min(day, amount(volume.h6))]
    const ends = [cap, was('h1'), was('h6'), was('h24')]
    const parts = [h1, Math.max(0, h6 - h1), day - Math.max(h1, h6)]
    parts.forEach((usd, i) => usd > 0 && stretches.push({ venue: p.dexId === 'pumpfun' ? 'curve' : 'pool', sol: usd / rate, cap: Math.sqrt(ends[i] * ends[i + 1]) }))
  }
  return solUsd ? { solUsd, stretches, hours: Math.min(24, Math.max(1, Math.round((now - since) / 3_600_000))) } : null
}

const bpsAt = (table: FeeTable, cap: number) => table.findLast(t => cap >= t.from)?.bps ?? table[0]?.bps ?? 0

export interface Day {
  volumeSol: number
  feesSol: number
  /** Of those fees: to holders, to buying and burning $WICK, to running Wicked. */
  holdersSol: number
  burnSol: number
  platformSol: number
  /** How many rounds of a day could have paid, with the settings a new listing starts from. */
  payouts: number
}

/** `own` is the rate a creator set for the coin, where they set one. */
export function dayOf(traded: Pick<Traded, 'stretches' | 'hours'>, tables: FeeTables, own?: number): Day {
  const rules = rulesFor(DEFAULT_SETTINGS)
  const volumeSol = traded.stretches.reduce((s, x) => s + x.sol, 0)
  const feesSol = traded.stretches.reduce((s, x) => s + (x.sol * (own ?? bpsAt(tables[x.venue], x.cap))) / 10_000, 0)
  const part = (pct: number) => (feesSol * pct) / 100
  return {
    volumeSol,
    feesSol,
    holdersSol: part(100 - rules.burnPct - rules.platformPct),
    burnSol: part(rules.burnPct),
    platformSol: part(rules.platformPct),
    payouts: Math.min(Math.floor((traded.hours * 60) / rules.roundMinutes), Math.floor(feesSol / smallestPot(rules, MIN_POT_SOL))),
  }
}

/** A coin's estimate, or why there is none. */
export interface LookBack {
  mint: string
  name: string
  ticker: string
  /** The coin's page here, if it already runs on Wicked. */
  page: string | null
  /** Why this coin can't be listed, in plain words. */
  problem: string | null
  /** Null for those two, and for a coin with no pump.fun market on DexScreener. */
  day: (Day & Pick<Traded, 'hours' | 'solUsd'>) | null
  /** When it was worked out. */
  at: number
}

/** Two figures, or three after a 1, where two would be off by up to a twentieth: it is an estimate, and should look like one. */
export function about(n: number): string {
  if (!(n > 0)) return '0'
  const r = Number(n.toPrecision(n.toExponential(1)[0] === '1' ? 3 : 2))
  return r >= 1_000 ? Math.round(r).toLocaleString('en-US') : r >= 0.01 ? String(r) : 'under 0.01'
}

/** Less than this for a whole day isn't worth a headline. */
export const WORTH_SAYING_SOL = 0.01

/** What the day's fees would have come to, round by round, with the settings a new listing starts from. */
export function rhythm(day: Pick<Day, 'feesSol' | 'payouts'>, hours: number): string {
  const { roundMinutes } = rulesFor(DEFAULT_SETTINGS)
  const rounds = Math.floor((hours * 60) / roundMinutes)
  if (day.payouts >= rounds) return `Enough for a pot of about ${about(day.feesSol / rounds)} SOL every ${roundMinutes} minutes.`
  return day.payouts > 0 ? `Enough to fill the pot about ${day.payouts === 1 ? 'once' : `${day.payouts} times`}.` : 'Not enough to fill the pot once.'
}

export const lastHours = (hours: number) => (hours === 1 ? 'last hour' : `last ${hours} hours`)

export const aboutUsd = (sol: number, solUsd: number) => (sol * solUsd >= 1 ? `$${about(sol * solUsd < 10 ? Math.round(sol * solUsd) : sol * solUsd)}` : 'under $1')

/** What a holder posts after signing for a pot. */
export const wantPost = (ticker: string, n: number) =>
  `${n > 1 ? `${n.toLocaleString('en-US')} $${ticker} holders have` : `I hold $${ticker} and I’ve`} signed for a Wicked pot: SOL for holders who are down and never sold, out of the coin’s own creator fees. Hold it too? Take a tab.`

export const lookBackPost = (ticker: string, holdersSol: number, hours: number) =>
  `If $${ticker} was on Wicked, the ${lastHours(hours)} of trading would have put about ${about(holdersSol)} SOL aside for holders who are down and never sold.`
