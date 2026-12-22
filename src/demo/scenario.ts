import { applyReward, applyTrade, matureHolder, newHolder } from '@/engine/ledger'
import { splitPot } from '@/engine/payout'
import { closeWindow, twap } from '@/engine/price'
import { DEFAULT_RULES, judge } from '@/engine/rules'
import type { Holder } from '@/engine/types'

/**
 * The homepage's worked example: one wallet's trip through a pump, a dump and
 * either a recovery or no recovery, played four ways. Scripted, not simulated, so every beat lands
 * where its caption says, but it follows the real rules: the hold clock runs
 * from the first buy, a newer buy counts once it is 15 minutes old, winners
 * sit out the next round, the line is ranked by drawdown, one sale is out for
 * good, and payouts come from the real split. Each payout is worked out by the
 * engine (countedAt): its share of the pot, but never more than the wallet is
 * still down after what it was paid before, so over its life it is never paid
 * more than it is down. scenario.test.ts checks every payout.
 * Time is in minutes since the coin's pump started.
 */

export type CaseId = 'hold' | 'flat' | 'stack' | 'sell'
export type EventKind = 'buy' | 'payout' | 'stack' | 'sell'
export type Tone = 'wait' | 'clock' | 'line' | 'paid' | 'out' | 'up'

export const END = 84
export const STEP = 0.25
const ROUND = DEFAULT_RULES.roundMinutes
export const ROUND_ENDS = Array.from({ length: Math.floor(END / ROUND) }, (_, i) => (i + 1) * ROUND)

/** SOL per token at chart price 1.00. */
const SOL_PER_UNIT = 3e-8
const MIN_MS = 60_000
export const SPEND = 1.5
export const BUY_AT = 12.5
export const QUALIFIES_AT = BUY_AT + DEFAULT_RULES.minHoldMinutes
const SELL_AT = 36
const POTS = { 30: 0.45, 60: 0.52 } as const

const DUMP: [number, number][] = [
  [0, 0.5], [4, 0.58], [8, 0.74], [11, 0.92], [12.5, 1], [14, 0.95], [17, 0.8], [20, 0.7], [24, 0.58], [27, 0.52], [30, 0.5],
  [33, 0.55], [36, 0.53], [40, 0.56], [43, 0.5], [45, 0.53], [49, 0.57], [53, 0.53], [57, 0.51], [60, 0.52],
]
/** After round 4: the chart turns. */
const BOUNCE: [number, number][] = [...DUMP, [63, 0.6], [66, 0.75], [69, 0.92], [71, 1.04], [74, 1.18], [76, 1.12], [79, 1.3], [84, 1.38]]
/** After round 4: it never comes back. */
const SLIDE: [number, number][] = [...DUMP, [63, 0.49], [66, 0.5], [69, 0.45], [72, 0.46], [75, 0.41], [79, 0.4], [84, 0.36]]
/** Moments the line must hit exactly, so markers sit on it. */
const PINNED = [BUY_AT, 30, 31.5, SELL_AT, 60, 61.5]

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 2 ** 32
  }
}

const ease = (a: number, b: number, k: number) => a + ((b - a) * (1 - Math.cos(Math.PI * k))) / 2

function baseAt(keys: [number, number][], t: number): number {
  const next = keys.findIndex(([m]) => m > t)
  const i = next === -1 ? keys.length - 1 : Math.max(0, next - 1)
  const [m0, p0] = keys[i]
  const [m1, p1] = keys[Math.min(i + 1, keys.length - 1)]
  return m1 === m0 ? p0 : ease(p0, p1, (t - m0) / (m1 - m0))
}

export type PricePath = { t: number; p: number }[]

/** The price every quarter minute: the script plus a little seeded chop, exact at each marked moment. Same chop on every path. */
function path(keys: [number, number][]): PricePath {
  const r = rng(7)
  let drift = 0
  const out: PricePath = []
  for (let i = 0; i * STEP <= END; i++) {
    const t = i * STEP
    drift = drift * 0.7 + (r() - 0.5) * 0.05
    const near = Math.min(1, ...PINNED.map(e => Math.abs(t - e) / 1.5))
    out.push({ t, p: baseAt(keys, t) * (1 + drift * near) })
  }
  return out
}

export const PRICES = path(BOUNCE)
const FLAT_PRICES = path(SLIDE)

/** One axis for every case, so switching tabs never rescales the chart. */
export const PRICE_RANGE = [
  Math.min(...[...PRICES, ...FLAT_PRICES].map(x => x.p)),
  Math.max(...[...PRICES, ...FLAT_PRICES].map(x => x.p)),
] as const

export function priceAt(t: number, prices: PricePath = PRICES): number {
  const f = Math.min(prices.length - 1, Math.max(0, t / STEP))
  const i = Math.floor(f)
  const a = prices[i].p
  const b = prices[Math.min(i + 1, prices.length - 1)].p
  return a + (b - a) * (f - i)
}

export interface ScenarioEvent {
  t: number
  kind: EventKind
  /** SOL out (buy, stack) or in (payout, sale). */
  sol: number
  /** A payout's full share of the pot. `sol` is less when the loss cap held some back. */
  share?: number
  place?: number
  pot?: number
  /** Chart price at the moment. */
  p: number
}

interface Book {
  t: number
  tokens: number
  spent: number
  putIn: number
  inHand: number
  /** SOL from sales. */
  sold: number
  paid: number
}

/** Runs the events in order, filling in what a sale fetches, and keeps the book after each one. */
function play(raw: Omit<ScenarioEvent, 'p'>[], prices: PricePath): { events: ScenarioEvent[]; books: Book[] } {
  const b: Book = { t: -1, tokens: 0, spent: 0, putIn: 0, inHand: 0, sold: 0, paid: 0 }
  const books: Book[] = [{ ...b }]
  const events = raw.map(e => {
    const p = priceAt(e.t, prices)
    let sol = e.sol
    if (e.kind === 'buy' || e.kind === 'stack') {
      b.tokens += e.sol / (p * SOL_PER_UNIT)
      b.spent += e.sol
      if (e.kind === 'buy') b.putIn += e.sol
      else b.inHand -= e.sol
    } else if (e.kind === 'payout') {
      b.paid += e.sol
      b.inHand += e.sol
    } else {
      // Half the bag goes; the average buy of what is left doesn't move.
      const sold = b.tokens / 2
      sol = sold * p * SOL_PER_UNIT
      b.tokens -= sold
      b.spent /= 2
      b.inHand += sol
      b.sold += sol
    }
    books.push({ ...b, t: e.t })
    return { ...e, sol, p }
  })
  return { events, books }
}

const avgOf = (b: Book) => (b.tokens > 0 ? b.spent / (b.tokens * SOL_PER_UNIT) : 0)
const bookAt = (books: Book[], t: number) => books.filter(b => b.t <= t).at(-1)!

/** When the price climbs back over the average buy after the dump. */
function recovery(books: Book[], prices: PricePath): number | null {
  for (const { t, p } of prices) if (t > 62 && p >= avgOf(bookAt(books, t))) return t
  return null
}

const payout = (pot: number, place: number) => splitPot(pot, DEFAULT_RULES.shares.length).winners[place - 1]
const s3 = (n: number) => n.toFixed(3)

/** A scripted event. A payout's `sol` is its full share of the pot; a stack's `'payout'` re-buys the payout just before it. */
type Script = Omit<ScenarioEvent, 'p' | 'sol' | 'share'> & { sol: number | 'payout' }

/**
 * Turns the script into events. A payout is its share of the pot, capped at
 * what the engine counts the wallet as still down when its round closes,
 * given everything scripted before it.
 */
function derive(script: Script[], prices: PricePath): Omit<ScenarioEvent, 'p'>[] {
  const out: Omit<ScenarioEvent, 'p'>[] = []
  let last = 0
  for (const e of script) {
    if (e.kind === 'payout') {
      const share = e.sol === 'payout' ? last : e.sol
      last = Math.min(share, engineAt(play(out, prices).events, prices, e.t).lossSol)
      out.push({ ...e, sol: last, share })
    } else {
      out.push({ ...e, sol: e.sol === 'payout' ? last : e.sol })
    }
  }
  return out
}

/** A payout as the captions tell it. */
interface Pay {
  sol: number
  /** The loss cap held part of its share back. */
  capped: boolean
}

export interface Case {
  id: CaseId
  label: string
  prices: PricePath
  events: ScenarioEvent[]
  books: Book[]
  /** When the price is back over the average buy, or null if it never is. */
  recoversAt: number | null
  /** [from, label, tone], in order. */
  status: [number, string, Tone][]
  /** [from, caption], in order. */
  captions: [number, string][]
}

function build(
  id: CaseId,
  label: string,
  script: Script[],
  rest: (r: number, pays: Pay[]) => Pick<Case, 'status' | 'captions'>,
  prices: PricePath = PRICES,
): Case {
  const { events, books } = play(derive(script, prices), prices)
  const recoversAt = recovery(books, prices)
  const pays = events.filter(e => e.kind === 'payout').map(e => ({ sol: e.sol, capped: e.sol < (e.share ?? e.sol) - 1e-12 }))
  const { status, captions } = rest(recoversAt ?? END + 1, pays)
  return { id, label, prices, events, books, recoversAt, status, captions }
}

const BUY: Script = { t: BUY_AT, kind: 'buy', sol: SPEND }
const R2: Script = { t: 30, kind: 'payout', sol: payout(POTS[30], 1), place: 1, pot: POTS[30] }
const R4: Script = { t: 60, kind: 'payout', sol: payout(POTS[60], 1), place: 1, pot: POTS[60] }
const total = (pays: Pay[]) => pays.reduce((s, x) => s + x.sol, 0)
const paidAgain = (pay: Pay) =>
  pay.capped ? `Paid again: +${s3(pay.sol)} SOL, the rest of what you were down. Over its life a wallet is never paid more than it is down.` : `Paid again: +${s3(pay.sol)} SOL.`
/** What the bag is worth at the end of the no-bounce case, and the loss without any payout. */
const FLAT_TOKENS = SPEND / (priceAt(BUY_AT, FLAT_PRICES) * SOL_PER_UNIT)
const FLAT_BAG = FLAT_TOKENS * priceAt(END, FLAT_PRICES) * SOL_PER_UNIT

const opening = (first: string): [number, string][] => [
  [0, 'A new coin pumps on pump.fun.'],
  [BUY_AT - 1, `You buy ${SPEND} SOL of it, right near the top.`],
  [15, `It dumps. Round 1 pays others: your ${DEFAULT_RULES.minHoldMinutes}-minute hold clock is still running.`],
  [QUALIFIES_AT, 'Half your money is gone on paper. You never sold, so you’re the deepest bag in line.'],
  [30, first],
]

const OPENING_STATUS: Case['status'] = [
  [0, 'not in yet', 'wait'],
  [BUY_AT, 'hold clock running', 'clock'],
  [QUALIFIES_AT, '#1 in line', 'line'],
  [30, 'paid #1', 'paid'],
  [33, 'sits out round 3', 'wait'],
]

export const CASES: Case[] = [
  build('hold', 'Hold', [BUY, R2, R4], (r, pays) => ({
    status: [...OPENING_STATUS, [45, '#1 in line', 'line'], [60, 'paid #1', 'paid'], [63, 'sits out round 5', 'wait'], [r, 'in profit', 'up']],
    captions: [
      ...opening(`0:00. Paid: +${s3(pays[0].sol)} SOL from a ${POTS[30]} SOL pot, sent to your wallet.`),
      [33, 'Winners sit the next round out. You keep holding.'],
      [45, 'Round 3 pays the next deepest bags. You’re back in line for round 4.'],
      [60, paidAgain(pays[1])],
      [63, 'Then the chart turns.'],
      [r, `Back above your average buy. The bag recovered, and the ${s3(total(pays))} SOL you were paid is still yours.`],
    ],
  })),
  build(
    'flat',
    'No bounce',
    [BUY, R2, R4],
    (_, pays) => ({
      status: [...OPENING_STATUS, [45, '#1 in line', 'line'], [60, 'paid #1', 'paid'], [63, 'sits out round 5', 'wait'], [76, 'still down', 'out']],
      captions: [
        ...opening(`0:00. Paid: +${s3(pays[0].sol)} SOL from a ${POTS[30]} SOL pot, sent to your wallet.`),
        [33, 'Winners sit the next round out. You keep holding.'],
        [45, 'Round 3 pays the next deepest bags. You’re back in line for round 4.'],
        [60, paidAgain(pays[1])],
        [63, 'This time the chart never turns.'],
        [
          76,
          `The bag is worth ${s3(FLAT_BAG)} SOL, down ${s3(SPEND - FLAT_BAG)}. The ${s3(total(pays))} SOL you were paid takes back ${Math.round((total(pays) / (SPEND - FLAT_BAG)) * 100)}% of that loss.`,
        ],
      ],
    }),
    FLAT_PRICES,
  ),
  build(
    'stack',
    'Stack it',
    [
      BUY,
      R2,
      { t: 31.5, kind: 'stack', sol: 'payout' },
      { t: 60, kind: 'payout', sol: payout(POTS[60], 2), place: 2, pot: POTS[60] },
      { t: 61.5, kind: 'stack', sol: 'payout' },
    ],
    (r, pays) => ({
      // The stacked tokens count once they are 15 minutes old, at 46.5. Until then the line sees the first buy alone.
      status: [...OPENING_STATUS, [45, '#1 in line', 'line'], [46.5, '#2 in line', 'line'], [60, 'paid #2', 'paid'], [63, 'sits out round 5', 'wait'], [r, 'in profit', 'up']],
      captions: [
        ...opening(`0:00. Paid: +${s3(pays[0].sol)} SOL. This time you buy more with it.`),
        [31.5, 'More tokens at a lower price pull your average buy down. Smaller drawdown, so next time you’re #2, not #1.'],
        [45, 'Bigger bag, still in line.'],
        [60, `#2 pays +${s3(pays[1].sol)} SOL${pays[1].capped ? ', all you were still down' : ''}. That goes back in too.`],
        [63, 'Then the chart turns.'],
        [r, 'Every payout you stacked rides the recovery. Had the chart kept falling, they would have fallen with it.'],
      ],
    }),
  ),
  build('sell', 'Sell', [BUY, R2, { t: SELL_AT, kind: 'sell', sol: 0 }], (_, pays) => ({
    status: [...OPENING_STATUS, [SELL_AT, 'out for good', 'out']],
    captions: [
      ...opening(`0:00. Paid: +${s3(pays[0].sol)} SOL.`),
      [33, 'Then the chop gets to you.'],
      [SELL_AT, 'You sell half. One sale and this wallet is out for good.'],
      [45, 'The rest of the bag is still deep underwater, and it can never be paid again.'],
      [60, 'Round 4 pays the wallets that held. Not you.'],
      [63, 'The chart comes back, on half a bag. Holding would have meant a second payout and the whole bag on the way up.'],
    ],
  })),
]

export interface Position {
  /** SOL of your own money put in. */
  putIn: number
  /** Average buy, in chart price units. */
  avg: number
  /** What the bag is worth now, in SOL. */
  bag: number
  /** SOL paid out to you, whether kept or stacked. */
  paid: number
  /** SOL from selling some of the bag. */
  sold: number
  /** Bag plus SOL in hand, minus what you put in. */
  net: number
  status: [string, Tone]
  caption: string
  /** Minutes still to hold before qualifying, while that clock runs. */
  holdLeft: number | null
}

const last = <T extends [number, ...unknown[]]>(list: T[], t: number): T => list.filter(x => x[0] <= t).at(-1) ?? list[0]

export function positionAt(c: Case, t: number): Position {
  const b = bookAt(c.books, t)
  const bag = b.tokens * priceAt(t, c.prices) * SOL_PER_UNIT
  const [, label, tone] = last(c.status, t)
  return {
    putIn: b.putIn,
    avg: avgOf(b),
    bag,
    paid: b.paid,
    sold: b.sold,
    net: bag + b.inHand - b.putIn,
    status: [label, tone],
    caption: last(c.captions, t)[1],
    holdLeft: t >= BUY_AT && t < QUALIFIES_AT ? QUALIFIES_AT - t : null,
  }
}

export interface Counted {
  /** The counted average buy, in chart price units (see engine/rules.ts countedBuys). */
  avg: number
  /** The counted loss in SOL at the closing price, before anything paid. */
  countedLossSol: number
  /** SOL paid by rounds before `t`. */
  paidSol: number
  /** What the wallet is still down: countedLossSol less paidSol. The most a payout at `t` can be. */
  lossSol: number
  drawdownPct: number | null
  /** What a round ending at `t` would close at: the average of the last closeWindowMinutes, in chart price units. */
  close: number
}

/**
 * The wallet as the real rules count it when a round closes at minute `t`
 * (before any payout at `t`), run through the engine on the case's own price
 * path: each buy counts once it is 15 minutes old, at the lower of what it paid
 * and the average price over the 15 minutes after it, and what earlier rounds
 * paid comes off the loss.
 */
export function countedAt(c: Case, t: number): Counted {
  return engineAt(c.events, c.prices, t)
}

function engineAt(events: readonly ScenarioEvent[], prices: PricePath, t: number): Counted {
  const points = prices.map(x => ({ at: x.t * MIN_MS, price: x.p * SOL_PER_UNIT }))
  const twapOf = (from: number, to: number) => twap(points, from, to)
  let h: Holder = newHolder('you')
  for (const e of events) {
    // A payout at `t` is the one this works out.
    if (e.t > t || (e.kind === 'payout' && e.t >= t)) continue
    const at = e.t * MIN_MS
    if (e.kind === 'buy' || e.kind === 'stack') {
      h = applyTrade(h, { id: `${e.t}`, wallet: 'you', side: 'buy', tokens: e.sol / (e.p * SOL_PER_UNIT), sol: e.sol, at, venue: 'curve' })
    } else if (e.kind === 'sell') {
      h = applyTrade(h, { id: `${e.t}`, wallet: 'you', side: 'sell', tokens: h.balance / 2, sol: e.sol, at, venue: 'curve' })
    } else {
      h = applyReward(h, 0, Math.round(e.t / ROUND), e.sol)
    }
  }
  const now = t * MIN_MS
  h = matureHolder(h, now, twapOf)
  const close = twap(points, ...closeWindow(now)) ?? priceAt(t, prices) * SOL_PER_UNIT
  const v = judge(h, { price: close, pot: 0, now, round: Math.round(t / ROUND) + 2, twap: twapOf })
  return {
    avg: (v.entry ?? 0) / SOL_PER_UNIT,
    countedLossSol: v.countedLossSol,
    paidSol: h.paidSol ?? 0,
    lossSol: v.lossSol,
    drawdownPct: v.drawdownPct,
    close: close / SOL_PER_UNIT,
  }
}

/** The average buy over time, as flat steps from the first buy, for the dashed line. */
export function avgSteps(c: Case, until: number): { from: number; to: number; avg: number }[] {
  const books = c.books.slice(1).filter(b => b.t <= until)
  return books
    .map((b, i) => ({ from: b.t, to: Math.min(until, books[i + 1]?.t ?? until), avg: avgOf(b) }))
    .filter(s => s.avg > 0 && s.to > s.from)
}
