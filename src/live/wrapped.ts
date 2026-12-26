import { thin, type PricePoint } from '@/lib/chart'
import { handsOf, worstDrop } from '@/lib/hands'
import { unpack } from '@/lib/price-life'
import { YEAR_END, kindOf, type CoinYear, type WalletYear, type Wrapped } from '@/lib/wrapped'
import { lastEndedRound } from './clock'
import { everyBurn } from './early-burns'
import { isWallet } from './parse'
import { paidOf } from './paid-to'
import { priceLife } from './price-life'
import { PRICE_MIN_SOL } from './prices'
import { MOST_PAID, type Standing } from './snapshot'
import type { LiveStore } from './store'

/** The numbers behind Wicked Wrapped (lib/wrapped.ts), from the coin's own books. */

/** More payouts than a picture has room for: the latest. */
const MOST_STICKS = 40
const MOST_BURNS = 500
const LINE_POINTS = 180
const MOST_MARKS = 60
/** The year hardly changes from one minute to the next. */
const REUSE_MS = 60_000

const short = (n: number, digits = 6) => (Number.isFinite(n) && n !== 0 ? Number(n.toPrecision(digits)) : 0)

interface Year {
  coin: CoinYear
  /** Every price it had, to look up what one wallet sat through. */
  prices: PricePoint[]
}
const years = new WeakMap<LiveStore, { at: number; value: Promise<Year | null> }>()

/** Null for a coin nobody has traded yet. */
function yearOf(store: LiveStore, s: Standing, ticker: string): Promise<Year | null> {
  const now = s.snapshot.serverNow
  const kept = years.get(store)
  if (kept && now >= kept.at && now - kept.at < REUSE_MS) return kept.value
  const value = read(store, s, ticker)
  years.set(store, { at: now, value })
  value.catch(() => years.delete(store))
  return value
}

async function read(store: LiveStore, s: Standing, ticker: string): Promise<Year | null> {
  const { snapshot } = s
  const until = Math.min(snapshot.serverNow, YEAR_END)
  const [life, rounds, burns] = await Promise.all([priceLife(store, snapshot.serverNow), store.paidRounds(MOST_PAID), store.burns(MOST_BURNS)])
  if (!life || life.since >= YEAR_END) return null
  const prices = unpack(life).filter(p => p.at < YEAR_END)
  const paid = rounds.filter(r => r.at < YEAR_END).sort((a, b) => a.round - b.round)
  const got = new Set(paid.flatMap(r => r.winners.map(w => w.wallet)))
  const amounts = paid.map(r => r.winners.reduce((t, w) => t + w.sol, 0))
  const burned = everyBurn(snapshot.mint, burns).filter(b => b.at < YEAR_END)
  const high = prices.reduce<PricePoint | null>((top, p) => (top && top.price >= p.price ? top : p), null)
  return {
    prices,
    coin: {
      ticker,
      since: life.since,
      until,
      rounds: lastEndedRound(until, snapshot.start, snapshot.rules.roundMinutes),
      volumeSol: short(snapshot.volumeSol),
      holders: snapshot.holderCount,
      neverSold: snapshot.neverSold ?? 0,
      pot: short(snapshot.pot),
      paused: snapshot.until != null,
      paid: { sol: short(amounts.reduce((t, a) => t + a, 0)), times: paid.length, wallets: got.size, amounts: amounts.slice(-MOST_STICKS).map(a => short(a, 4)) },
      burned: { tokens: Math.round(burned.reduce((t, b) => t + b.tokens, 0)), times: burned.length },
      high,
      line: thin(prices, LINE_POINTS).map(p => [Math.round((p.at - life.since) / 1000), short(p.price, 4)]),
    },
  }
}

/** The coin's year, and one wallet's if there is one. Null before the coin's first trade. */
export async function wrappedOf(store: LiveStore, s: Standing, ticker: string, wallet: string | null): Promise<Wrapped | null> {
  const year = await yearOf(store, s, ticker)
  if (!year) return null
  const { coin, prices } = year
  if (!wallet) return { coin, wallet: null }
  if (!isWallet(wallet)) return { coin, wallet: null, none: 'program' }
  if (s.excluded.has(wallet)) return { coin, wallet: null, none: 'team' }
  const h = s.stored.get(wallet)
  // Tokens somebody sent it are no year of its own.
  if (!h || h.firstBuyAt == null || h.firstBuyAt >= YEAR_END || !(h.bought > 0)) return { coin, wallet: null, none: 'never' }

  const { rules, start } = s.snapshot
  const [events, paid] = await Promise.all([store.eventsOf([wallet]), paidOf(store, s, wallet)])
  const mine = events.filter(e => e.at < YEAR_END).sort((a, b) => a.at - b.at)
  const buys = mine.filter(e => e.kind === 'buy')
  const sells = mine.filter(e => e.kind === 'sell')
  // Moves between accounts of its own don't make it leave, unless the rules say it did.
  const left = mine.find(e => e.kind === 'sell' || (e.kind === 'out' && h.movedOut))
  const since = h.firstBuyAt
  const holds = h.balance >= rules.minBalance
  const held = !h.sold && !h.movedOut
  const heldUntil = held ? coin.until : (left?.at ?? coin.until)
  let top: WalletYear['top'] = null
  for (const b of buys) {
    if (!(b.tokens > 0) || b.sol < PRICE_MIN_SOL || !coin.high) continue
    // The high is what fifteen seconds of trades came to: one buy among them can have paid a little more.
    const share = Math.min(1, b.sol / b.tokens / coin.high.price)
    if (!top || share > top.share) top = { share: short(share, 4), at: b.at }
  }
  const rounds = paid?.rounds.filter(r => r.at < YEAR_END) ?? []
  const hands = held ? handsOf(s.stored.values(), rules.minBalance, w => s.excluded.has(w) || !isWallet(w)) : []
  const place = hands.findIndex(x => x.wallet === wallet) + 1
  const fall = worstDrop(prices.filter(p => p.at <= heldUntil), since)
  const facts = {
    since,
    buys: Math.max(1, buys.length),
    sells: Math.max(sells.length, h.sold ? 1 : 0),
    top,
    held,
    paid: paid && rounds.length ? { sol: short(rounds.reduce((t, r) => t + r.sol, 0)), times: rounds.length, place: paid.place, wallets: paid.wallets, amounts: rounds.slice(0, MOST_STICKS).map(r => short(r.sol, 4)).reverse() } : null,
  }
  return {
    coin,
    wallet: {
      wallet,
      kind: kindOf({ ...facts, moved: h.movedOut, holds }, coin.since),
      ...facts,
      heldMs: Math.max(0, heldUntil - since),
      rounds: Math.max(0, lastEndedRound(heldUntil, start, rules.roundMinutes) - lastEndedRound(since, start, rules.roundMinutes)),
      spent: short(h.spent),
      marks: buys.slice(-MOST_MARKS).map(b => b.at),
      drop: fall && short(fall.pct, 3),
      place: place || null,
      line: s.rows.get(wallet)?.place ?? null,
    },
  }
}
