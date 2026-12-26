import type { PricePoint } from './chart'
import { sol } from './format'
import { times } from './paid-wallet'

/**
 * Wicked Wrapped: a wallet's year on $WICK as a short story of pictures, and
 * the coin's own year for whoever has no wallet in it. Every number is worked
 * out from the coin's trades and payouts (live/wrapped.ts).
 */

export const YEAR = 2026
/** Nothing after this counts. */
export const YEAR_END = Date.UTC(YEAR + 1, 0, 1)

export interface CoinYear {
  ticker: string
  /** Its first trade, unix ms. */
  since: number
  /** Now, or the end of the year once that has passed. */
  until: number
  /** Rounds that have ended. */
  rounds: number
  volumeSol: number
  holders: number
  neverSold: number
  /** SOL in the pot now, and whether its payouts are paused until a new all-time high. */
  pot: number
  paused: boolean
  /** What the pot paid: in all, in how many payouts, to how many wallets. `amounts` is what each payout came to, oldest first. */
  paid: { sol: number; times: number; wallets: number; amounts: number[] }
  /** What Wicked bought back and burned. */
  burned: { tokens: number; times: number }
  /** The highest price so far. */
  high: PricePoint | null
  /** Seconds after `since`, and SOL per token. Oldest first. */
  line: [number, number][]
}

/** How a wallet's year is remembered. */
export type Kind = 'top' | 'regular' | 'comeback' | 'dayone' | 'stacker' | 'statue' | 'believer' | 'juggler' | 'balloon' | 'traveler'

export interface WalletYear {
  wallet: string
  kind: Kind
  /** Its first buy, unix ms. */
  since: number
  /** How long it held before it first sold or sent any away. Up to now if it never did. */
  heldMs: number
  /** Rounds that ended in that time. */
  rounds: number
  buys: number
  sells: number
  /** SOL it paid for all of them. */
  spent: number
  /** When it bought, oldest first. */
  marks: number[]
  /** Its highest buy as a part of the all-time high, 0 to 1, and when that was. Null if its buys were too small to tell. */
  top: { share: number; at: number } | null
  /** The deepest fall it sat through, in %. */
  drop: number | null
  /** Never sold or sent any away. */
  held: boolean
  /** Its place among the wallets that never sold, by how long they have held. Null if it sold, or its bag is too small to be paid. */
  place: number | null
  /** Its place in line right now. */
  line: number | null
  paid: { sol: number; times: number; place: number; wallets: number; amounts: number[] } | null
}

export interface Wrapped {
  coin: CoinYear
  /** Null without a wallet, or with one that has no year here: `none` says why. */
  wallet: WalletYear | null
  none?: 'never' | 'team' | 'program'
}

const DAY = 24 * 60 * 60_000
/** From here up a buy was made close to the top. */
export const NEAR_TOP = 0.9
/** From here up it is a pile. */
const PILE = 5

/** What a wallet did, before it has a name. */
export type Facts = Pick<WalletYear, 'since' | 'buys' | 'sells' | 'top' | 'paid' | 'held'> & {
  /** It sent some to another wallet. */
  moved: boolean
  /** It still holds a bag big enough to be paid. */
  holds: boolean
}

export function kindOf(f: Facts, coinSince: number): Kind {
  if (f.held) {
    if ((f.top?.share ?? 0) >= NEAR_TOP) return 'top'
    if (f.paid) return f.paid.times >= 3 ? 'regular' : 'comeback'
    if (f.buys >= PILE) return 'stacker'
    if (f.since - coinSince < DAY) return 'dayone'
    return f.buys === 1 ? 'statue' : 'believer'
  }
  if (f.moved && f.sells === 0) return 'traveler'
  return f.holds ? 'juggler' : 'balloon'
}

const many = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : more}`

export const NAMES: Record<Kind, string> = {
  top: 'The Top Buyer',
  regular: 'The Regular',
  comeback: 'The Comeback',
  dayone: 'The Day One',
  stacker: 'The Stacker',
  statue: 'The Statue',
  believer: 'The Believer',
  juggler: 'The Juggler',
  balloon: 'The One That Got Away',
  traveler: 'The Traveler',
}

/** Why it is called that, in a line that is true of this very wallet. */
export function because(w: WalletYear, ticker: string): string {
  const t = `$${ticker}`
  switch (w.kind) {
    case 'top':
      return `Bought at ${Math.floor(w.top!.share * 100)}% of the all-time high and never sold. Nobody believes harder.`
    case 'regular':
      return `The pot has paid it ${times(w.paid!.times)}. It knows the order by heart.`
    case 'comeback':
      return 'Went down, didn’t sell, and the pot paid.'
    case 'dayone':
      return `There since the first day, with not a single ${t} sold.`
    case 'stacker':
      return `${many(w.buys, 'buy')}, no sells. The pile only goes one way.`
    case 'statue':
      return 'One buy. Then nothing. Pigeons have started to land on it.'
    case 'believer':
      return 'Came back for more and never sold. The wick stays lit.'
    case 'juggler':
      return 'Some in, some out, and still a bag in the air.'
    case 'balloon':
      return 'Let go of the string this year. It was a nice balloon.'
    case 'traveler':
      return 'Never sold. The bag just went to see another wallet.'
  }
}

/** The three numbers on its card. */
export function numbers(w: WalletYear): { n: string; what: string }[] {
  return [
    { n: w.buys.toLocaleString('en-US'), what: w.buys === 1 ? 'buy' : 'buys' },
    { n: w.sells.toLocaleString('en-US'), what: w.sells === 1 ? 'sell' : 'sells' },
    w.paid ? { n: `+${sol(w.paid.sol)}`, what: 'SOL from the pot' } : { n: w.rounds.toLocaleString('en-US'), what: w.rounds === 1 ? 'round held' : 'rounds held' },
  ]
}

/** "3 days and 4 hours", "5 hours and 12 minutes": two units at most, for a sentence. */
export function spell(ms: number): string {
  const m = Math.max(1, Math.floor(ms / 60_000))
  const [d, h, min] = [Math.floor(m / 1440), Math.floor((m % 1440) / 60), m % 60]
  const parts = d > 0 ? [many(d, 'day'), h > 0 && many(h, 'hour')] : h > 0 ? [many(h, 'hour'), min > 0 && many(min, 'minute')] : [many(min, 'minute')]
  return parts.filter(Boolean).join(' and ')
}

/** What to post with the picture. `who` is null for the visitor's own wallet. */
export function wrappedPost({ coin, wallet: w }: Wrapped, who: string | null): string {
  if (!w) {
    const paid = coin.paid.times > 0 ? ` ${sol(coin.paid.sol)} SOL paid to ${many(coin.paid.wallets, 'wallet')} that were down.` : ''
    return `$${coin.ticker}’s ${YEAR}, wrapped:${paid} ${many(coin.neverSold, 'holder')} never sold. What’s yours?`
  }
  const facts = [many(w.buys, 'buy'), many(w.sells, 'sell'), ...(w.paid ? [`${sol(w.paid.sol)} SOL from the pot`] : [])].join(', ')
  return `${who ? `${who}’s` : 'My'} ${YEAR} on Wicked: ${NAMES[w.kind]}. ${facts}.`
}

/**
 * Which of `n` places in the crowd belong to those who never sold: spread out
 * as people stand, and the same at every look.
 */
export function crowd(holders: number, never: number, most: number): { size: number; standing: boolean[] } {
  // More than fit: each figure stands for as many.
  const size = Math.max(1, Math.ceil(holders / most))
  const n = Math.ceil(holders / size)
  const stand = Math.min(n, never > 0 ? Math.max(1, Math.round(never / size)) : 0)
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => mix(a) - mix(b) || a - b)
  const standing = Array.from({ length: n }, () => false)
  for (const i of order.slice(0, stand)) standing[i] = true
  return { size, standing }
}
const mix = (i: number) => {
  let x = Math.imul(i + 1, 2_654_435_761) >>> 0
  x ^= x >>> 15
  return Math.imul(x, 2_246_822_519) >>> 0
}

/** The rope of time: a spiral that takes one turn a day, from the middle out. More days, thinner rope. */
export function coil(ms: number, r = 44): { d: string; width: number; end: [number, number] } {
  const turns = Math.max(0.35, ms / DAY)
  const step = Math.min(11, (r - 7) / turns)
  const points: string[] = []
  const at = (t: number): [number, number] => {
    const a = t * Math.PI * 2 - Math.PI / 2
    const far = 7 + t * step
    return [50 + Math.cos(a) * far, 50 + Math.sin(a) * far]
  }
  const parts = Math.min(900, Math.ceil(turns * 40))
  for (let i = 0; i <= parts; i++) {
    const [x, y] = at((turns * i) / parts)
    points.push(`${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`)
  }
  return { d: points.join(''), width: Math.min(5.4, step * 0.56), end: at(turns) }
}
