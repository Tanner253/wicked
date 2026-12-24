import type { Ballot } from '@/engine/ballot'
import { applyReward, applyTrade, applyTransfer, matureHolder, newHolder } from '@/engine/ledger'
import { splitFees, splitPot, type PotSplit } from '@/engine/payout'
import { closeWindow, twap } from '@/engine/price'
import { rank, winners, type Ranked } from '@/engine/ranking'
import { DEFAULT_RULES, type Rules } from '@/engine/rules'
import type { Holder, RoundContext, Side } from '@/engine/types'
import { BondingCurve } from './curve'
import { Rng } from './rng'

/**
 * A simulated launch that runs the REAL rules engine. Wallets, trades and SOL
 * are made up; who qualifies, who wins and how the pot splits are computed by
 * the same code live payouts will use.
 */

export type PersonaKey =
  | 'topTicker' | 'diamond' | 'paper' | 'generous' | 'gifted' | 'shrimp' | 'newBuyer' | 'dipBuyer' | 'crowd' | 'you'

export const PERSONAS: Record<PersonaKey, { name: string; blurb: string }> = {
  topTicker: { name: 'Top Ticker', blurb: 'Buys the top of every pump, so their average is high. Paid now and then.' },
  diamond: { name: 'Diamond Hands', blurb: 'Bought at launch and never sells. Usually in profit, so not paid.' },
  paper: { name: 'Paper Hands', blurb: 'Sold on the first dip. One sale and the wallet is out for good.' },
  generous: { name: 'Generous', blurb: 'Sent tokens to a friend. Sending counts the same as leaving.' },
  gifted: { name: 'Gifted', blurb: 'Only received tokens from a friend. Gifts are not buys.' },
  shrimp: { name: 'Shrimp', blurb: 'Holds less than the minimum balance.' },
  newBuyer: { name: 'New Buyer', blurb: 'Bought this round. Has to hold 15 minutes before they can win.' },
  dipBuyer: { name: 'Dip Buyer', blurb: 'Buys every dip, which pulls their average price down.' },
  crowd: { name: 'Trader', blurb: 'Background market activity.' },
  you: { name: 'You', blurb: 'Your demo wallet. Buy in and watch your checklist.' },
}

export interface Wallet {
  address: string
  persona: PersonaKey
}

/**
 * How much burn share builds up before a buyback. Live waits for MIN_BURN_SOL
 * (0.2 SOL unless set); the demo's market is small, so it waits for less.
 */
const DEMO_MIN_BURN_SOL = 0.02

/** How many trades the chart and the trade feed can reach back. */
const TRADES_KEPT = 600

export type FeedKind = 'buy' | 'sell' | 'send' | 'payout' | 'rollover'

export interface FeedItem {
  id: number
  at: number
  kind: FeedKind
  wallet?: string
  text: string
}

export interface PaidWinner {
  wallet: string
  place: number
  sol: number
  tokens: number
  drawdownPct: number
}

export interface RoundResult {
  round: number
  at: number
  potBefore: number
  /** The closing price the round was ranked at. */
  price?: number
  split: PotSplit
  winners: PaidWinner[]
  /** Live rounds only: how the round ended, and the payout transaction. */
  status?: 'paid' | 'rollover' | 'paused' | 'missed' | 'failed'
  sig?: string | null
  /** Live rounds with payouts off: who would have been paid. Nothing was sent. */
  practice?: { winners: PaidWinner[]; split: PotSplit }
  /** Fingerprint of the round's receipt, when it has one. */
  receipt?: string | null
  /** The rules it ran under, as far as votes can change them, when it says. */
  ran?: Ballot
  /** Wallets were in line, but the pot didn't hold enough to pay: how many, and what it takes. */
  small?: { inLine: number; min: number }
  /** Wallets were in line for a full pot, but payouts were paused until a new all-time high: how many. */
  locked?: { inLine: number }
}

/** What the last settled round was worked out from, for its receipt. */
export interface SettledLine {
  round: number
  at: number
  pot: number
  price: number
  points: { at: number; price: number }[]
  ranked: Ranked[]
  paid: PaidWinner[]
  split: PotSplit
}

/** One round's pump, in market ms: it climbs from `start` to `peak` and lifts the price by `size` (log). */
interface Pump {
  start: number
  peak: number
  size: number
  /** A breakout to a new high: part of it holds, as a higher base. */
  breakout: boolean
  /** Past its peak: from here it is one of the bleeds. */
  topped: boolean
}

const SEC = 1_000
const MIN = 60 * SEC
const TICK = 5 * SEC
/** Where the market's base price starts, as a log multiple of the launch price. */
const BASE_START = Math.log(3)
/** The lowest the base ever drifts to, likewise. */
const BASE_FLOOR = Math.log(1.15)
/** How fast the base drifts down outside pumps, log per minute (about 16% an hour), slowing near the floor. */
const BASE_DRIFT = 0.003
/** How far below where it started a pump's bleed ends up, as a share of the pump. */
const OVERSHOOT = 0.25
/** Demo only: the share of each trade that lands in the pot as creator fees. */
export const DEMO_FEE_TO_POT = 0.002

export class DemoMarket {
  readonly rules: Rules
  readonly curve = new BondingCurve()
  private readonly rng: Rng

  now = 0
  private pending = 0
  round = 1
  roundEndsAt: number
  pot = 0
  volumeSol = 0
  paidOutSol = 0
  burnedTokens = 0
  feesSol = 0
  burnSpentSol = 0
  burnOwedSol = 0
  readonly startPrice: number

  /** Every wallet's ledger. Written only through setHolder, so ranked() knows when to re-rank. */
  readonly holders = new Map<string, Holder>()
  private holdersVersion = 0
  private rankCache: { now: number; price: number; round: number; version: number; rows: Ranked[] } | null = null
  readonly wallets = new Map<string, Wallet>()
  readonly prices: { at: number; price: number }[] = []
  /** Each wallet's latest market buys, oldest first, so charts can mark where it got in. */
  private readonly buyLog = new Map<string, { at: number; sol: number }[]>()
  feed: FeedItem[] = []
  /** Every buy and sell, newest first. */
  trades: { id: string; at: number; wallet: string | null; side: Side; sol: number; buyback?: true }[] = []
  private tradeSeq = 0
  results: RoundResult[] = []
  lastLine: SettledLine | null = null

  /**
   * The price path, from its own seeded stream so trades never change it. The
   * market heads for startPrice x exp(base + excess + relief + chop): a base
   * that drifts slowly down, what the pumps left on top of it, small relief
   * bounces in a bleed, and noise.
   */
  private readonly path: Rng
  private base = BASE_START
  /** The minute into its round that the last round's pump started; null if it had none (or there was no last round). */
  private lastPumpMinute: number | null = null
  /** Where pumps peaked (log, like the base). A relief pump wins back only part of the drop from the last hour's highest. */
  private peaks: { at: number; level: number }[] = []
  private pump: Pump | null = null
  /** Pumps past their peak, each bleeding its gain away (and `sink` more off the base) over its own `minutes`. */
  private bleeds: { at: number; size: number; sink: number; minutes: number }[] = []
  private relief: { at: number; up: number; down: number; size: number } | null = null
  private chop = 0
  private readonly flippers = new Set<string>()
  private readonly lastWave = { topTicker: -1, dipBuyer: -1 }
  private feedSeq = 0
  private cast = {} as Record<Exclude<PersonaKey, 'crowd' | 'newBuyer' | 'you'>, string>
  private newBuyer: string | null = null
  private you: string | null = null

  /** Scripted visitor: buys `sol` at the top of round `round`'s pump, so the demo can play out a win on its own. */

  constructor(seed = 7, rules: Rules = DEFAULT_RULES, warmupMinutes = 62) {
    this.rules = rules
    this.rng = new Rng(seed)
    this.path = new Rng(seed ^ 0x5bd1e995)
    this.roundEndsAt = rules.roundMinutes * MIN
    this.startPrice = this.curve.price
    for (const key of ['diamond', 'topTicker', 'paper', 'generous', 'gifted', 'shrimp', 'dipBuyer'] as const) {
      this.cast[key] = this.addWallet(key)
    }
    this.trade(this.cast.diamond, 'buy', 2)
    this.trade(this.cast.generous, 'buy', 1.5)
    this.trade(this.cast.shrimp, 'buy', 0.00002)
    this.samplePrice()
    this.planRound()
    this.advance(warmupMinutes * MIN)
  }

  // ---------------------------------------------------------------- reading

  /** The token's time-weighted average price over [from, to], from the 15-second samples. */
  readonly twapOf = (from: number, to: number): number | null => twap(this.prices, from, to)

  /**
   * What the round would close at if it ended now: the average over the last
   * `closeWindowMinutes`, as live settlement prices it. The line is ranked at it.
   */
  get closePrice(): number {
    const [from, to] = closeWindow(this.now, this.rules)
    return this.twapOf(from, to) ?? this.curve.price
  }

  context(): RoundContext {
    return { price: this.closePrice, pot: this.pot, now: this.now, round: this.round, twap: this.twapOf }
  }

  /**
   * The line, ranked. Several components read it on every render, so the rows
   * are kept until the clock, the closing price, the round or a holder changes.
   */
  ranked(): Ranked[] {
    const ctx = this.context()
    const c = this.rankCache
    if (c && c.now === ctx.now && c.price === ctx.price && c.round === ctx.round && c.version === this.holdersVersion) return c.rows
    const rows = rank(this.holders.values(), ctx, this.rules)
    this.rankCache = { now: ctx.now, price: ctx.price, round: ctx.round, version: this.holdersVersion, rows }
    return rows
  }

  lineAt(price: number): Ranked[] {
    return rank(this.holders.values(), { ...this.context(), price }, this.rules)
  }

  buysOf(wallet: string): readonly { at: number; sol: number }[] {
    return this.buyLog.get(wallet) ?? []
  }

  wallet(address: string): Wallet | undefined {
    return this.wallets.get(address)
  }

  get youAddress(): string | null {
    return this.you
  }

  /** Current price in SOL per token. */
  get price(): number {
    return this.curve.price
  }

  get msLeft(): number {
    return Math.max(0, this.roundEndsAt - this.now)
  }

  /** Time left as shown on screen, counting the part tick not yet simulated. */
  get displayMsLeft(): number {
    return Math.max(0, this.roundEndsAt - this.now - this.pending)
  }

  // ---------------------------------------------------------------- the visitor's wallet

  youBuy(sol: number): void {
    this.you ??= this.addWallet('you')
    this.trade(this.you, 'buy', sol)
  }

  youSell(): void {
    const h = this.you ? this.holders.get(this.you) : undefined
    if (h && h.balance > 0) this.trade(h.wallet, 'sell', h.balance)
  }

  /** Leave the current demo wallet on the board and start over with a fresh one. */
  youNewWallet(): void {
    if (this.you) this.wallets.set(this.you, { address: this.you, persona: 'crowd' })
    this.you = null
  }

  youSend(): void {
    const h = this.you ? this.holders.get(this.you) : undefined
    if (!h || h.balance <= 0) return
    const friend = this.addWallet('crowd')
    this.send(h.wallet, friend, h.balance / 2)
  }

  // ---------------------------------------------------------------- time

  /**
   * Move simulated time forward. The market steps in whole ticks; a part tick
   * is carried over, and the countdown includes it so it runs smoothly.
   */
  advance(ms: number): void {
    this.pending += Math.max(0, ms)
    while (this.pending >= TICK) {
      this.pending -= TICK
      this.now += TICK
      this.tick()
    }
  }

  skipToPayout(): void {
    this.advance(this.roundEndsAt - this.now - this.pending + TICK)
  }

  private tick(): void {
    this.moveTarget()
    this.crowd()
    this.personas()
    if (this.now % (15 * SEC) === 0) this.samplePrice()
    if (this.now % MIN === 0) {
      this.mature()
      this.buyBack()
    }
    if (this.now >= this.roundEndsAt) this.settle()
  }

  /**
   * Plans the round that is starting. About a quarter of rounds have no pump,
   * never two in a row. The rest pump once, at a random minute (at least two
   * minutes away from where the last round's pump started) and speed. The first
   * round is the launch pump. After that, most pumps are relief rallies that
   * win back 30 to 60% of the drop from the last hour's high, so the chart
   * makes lower highs; about one in sixteen breaks out to a new high instead.
   */
  private planRound(): void {
    const { path } = this
    const start = this.roundEndsAt - this.rules.roundMinutes * MIN
    const last = this.lastPumpMinute
    if (last != null && path.chance(0.3)) {
      this.pump = null
      this.lastPumpMinute = null
      return
    }
    let minute = path.between(0.5, 7)
    if (last != null && Math.abs(minute - last) < 2) minute = last + (last < 4 ? 2.5 : -2.5)
    this.lastPumpMinute = minute
    const at = start + Math.round(minute * 12) * TICK
    const climb = Math.round(path.between(1.5, 5) * 12) * TICK
    this.peaks = this.peaks.filter(x => this.now - x.at <= 60 * MIN)
    const high = this.peaks.length ? Math.max(...this.peaks.map(x => x.level)) : Number.POSITIVE_INFINITY
    const drop = Math.max(0, high - (this.base + this.excess()))
    let size: number
    let breakout = false
    if (this.round === 1) {
      size = path.between(0.5, 0.8)
    } else if (path.chance(0.06)) {
      breakout = true
      size = Math.min(drop, 0.5) + path.between(0.05, 0.25)
    } else {
      size = Math.max(0.08, Math.min(path.between(0.15, 0.5), drop * path.between(0.3, 0.6)))
    }
    this.pump = { start: at, peak: at + climb, size, breakout, topped: false }
  }

  /** True while a pump is climbing. */
  private get pumping(): boolean {
    const p = this.pump
    return p != null && !p.topped && this.now > p.start && this.now <= p.peak
  }

  /** True while some pump is still bleeding out and none is climbing. */
  private get bleeding(): boolean {
    return this.bleeds.length > 0 && !this.pumping
  }

  /**
   * Moves the price the market heads for. A pump climbs to its peak, then
   * bleeds out over 20 to 45 minutes, across round boundaries, with a few small
   * relief bounces on the way down. Now and then part of a pump holds and joins
   * the base: a new high. Outside pumps the base drifts slowly down, and never
   * below BASE_FLOOR. Real markets are not this tidy, but they do pump fast and
   * bleed slow, which is what the board needs to show: wallets that bought
   * high, held, and sank.
   */
  private moveTarget(): void {
    const { path, now } = this
    const p = this.pump
    if (p && this.pumping && now + TICK > p.peak) {
      // The top. After a new high, part of the gain holds, as a higher base.
      const kept = p.breakout ? p.size * path.between(0.15, 0.35) : 0
      this.peaks.push({ at: now, level: this.base + this.excess() })
      this.base += kept
      this.bleeds.push({ at: now, size: p.size - kept, sink: p.size * OVERSHOOT, minutes: path.between(20, 45) })
      p.topped = true
      this.relief = null
    }
    this.bleeds = this.bleeds.filter(b => now - b.at < b.minutes * MIN)
    if (this.bleeding && !this.relief && path.chance(TICK / (6 * MIN))) {
      this.relief = { at: now, up: path.between(0.5, 1.5) * MIN, down: path.between(2, 4) * MIN, size: path.between(0.03, 0.09) }
    }
    if (!this.pumping) {
      const sinking = this.bleeds.reduce((s, b) => s + b.sink / b.minutes, BASE_DRIFT)
      const room = Math.min(1, (this.base - BASE_FLOOR) / 0.3)
      this.base = Math.max(BASE_FLOOR, this.base - (sinking * room * TICK) / MIN)
    }
    this.chop = this.chop * 0.9 + (path.next() - 0.5) * 0.02
  }

  /** What the pumps add on top of the base right now (log). */
  private excess(): number {
    const { now } = this
    let e = 0
    for (const b of this.bleeds) e += b.size * Math.max(0, 1 - (now - b.at) / (b.minutes * MIN))
    const p = this.pump
    if (p && this.pumping) e += p.size * Math.min(1, (now - p.start) / (p.peak - p.start))
    return e
  }

  /** The log price, over startPrice, that the flippers chase right now. */
  private targetLog(): number {
    let relief = 0
    const r = this.relief
    if (r) {
      const t = this.now - r.at
      relief = t < r.up ? (r.size * t) / r.up : r.size * Math.max(0, 1 - (t - r.up) / r.down)
      if (t >= r.up + r.down) this.relief = null
    }
    return this.base + this.excess() + relief + this.chop
  }

  /**
   * Background traders. Flippers chase the price the market is heading for:
   * they buy the pumps and dump in the bleeds, which is what makes the chart
   * swing. Holders buy small amounts at every level and mostly never sell, so
   * the ones who bought high end up underwater. When the flippers have nothing
   * left to sell and the price still has further to fall, the rest of the
   * market sells: early holders too small or too old to show on the board
   * (outsideSell). A few holders on the board give up in each bleed. Sellers
   * sell out completely, so they drop off the board instead of cluttering it.
   */
  private crowd(): void {
    const gap = this.targetLog() - Math.log(this.curve.price / this.startPrice)
    if (gap > 0.01) {
      const sol = Math.min(4, Math.max(0.05, this.curve.virtualSol * (Math.exp(gap / 2) - 1) * this.rng.between(0.4, 1)))
      this.trade(this.flipperBuyer(), 'buy', sol)
    } else if (gap < -0.01) {
      // The SOL that would have to come out of the curve to reach the target.
      const need = this.curve.virtualSol * (1 - Math.exp(gap / 2))
      const flippers = [...this.flippers].map(a => this.holders.get(a)!).filter(h => h.balance > 0)
      if (flippers.length) {
        const closest = flippers.reduce((a, b) => (Math.abs(b.balance * this.curve.price - need) < Math.abs(a.balance * this.curve.price - need) ? b : a))
        this.trade(this.rng.chance(0.7) ? closest.wallet : this.rng.pick(flippers).wallet, 'sell', Number.POSITIVE_INFINITY)
      } else if (gap < -0.015) {
        this.outsideSell(need * this.rng.between(0.4, 1))
      }
    }
    // Holders buy at every level, and most of all into a pump: FOMO.
    if (this.rng.chance(this.pumping ? 0.08 : 0.015)) this.trade(this.holderBuyer(), 'buy', this.rng.logBetween(0.15, 1.5))
    // The rest of the market trades back and forth too, busiest in a pump. It doesn't move the price, but it pays fees.
    const churn = this.curve.virtualSol * 0.004 * this.rng.between(0.3, 1.7) * (this.pumping ? 3 : 1)
    this.earn(churn * DEMO_FEE_TO_POT)
    this.volumeSol += churn
    if (this.bleeding && this.rng.chance(0.01)) this.capitulate()
  }

  /** A creator fee arriving: on $WICK the fee burn comes off before the pot gets the rest. */
  private earn(fee: number): void {
    const { pot, burn } = splitFees(fee, this.rules)
    this.pot += pot
    this.burnOwedSol += burn
    this.feesSol += fee
  }

  /** Only $WICK's own market buys here (see buyBack). */
  get minBurnSol() {
    return this.rules.feeBurnPct ? DEMO_MIN_BURN_SOL : undefined
  }

  /** Buys $WICK with the burn share and burns it, once enough has built up. */
  private buyBack(): void {
    const sol = this.burnOwedSol
    // Only $WICK is bought. What other listings set aside is for it too, but each demo market runs on its own,
    // so theirs only adds up.
    if (!this.rules.feeBurnPct || sol < DEMO_MIN_BURN_SOL) return
    this.burnedTokens += this.curve.buy(sol)
    this.burnSpentSol += sol
    this.burnOwedSol = 0
    this.markTrade(null, 'buy', sol, true)
  }

  /**
   * A sale by the rest of the market, for `sol` SOL: holders this demo doesn't
   * show. It moves the price, pays the pot its fee and counts as volume, but no
   * wallet on the board changes.
   */
  private outsideSell(sol: number): void {
    const c = this.curve
    if (!(sol > 0) || sol >= c.virtualSol * 0.5) return
    const gross = c.sell((c.virtualSol * c.virtualTokens) / (c.virtualSol - sol) - c.virtualTokens)
    this.earn(gross * DEMO_FEE_TO_POT)
    this.volumeSol += gross
    this.markTrade(null, 'sell', gross)
  }

  /** A holder gives up and sells out: usually one still in profit, sometimes anyone. */
  private capitulate(): void {
    const holders = this.crowdHolders().map(a => this.holders.get(a)!).filter(h => h.balance > 0 && h.bought > 0)
    if (!holders.length) return
    const avg = (h: Holder) => h.spent / h.bought
    const pick = this.rng.chance(0.7) ? holders.reduce((a, b) => (avg(b) < avg(a) ? b : a)) : this.rng.pick(holders)
    this.trade(pick.wallet, 'sell', Number.POSITIVE_INFINITY)
  }

  private flipperBuyer(): string {
    const live = [...this.flippers].filter(a => (this.holders.get(a)?.balance ?? 0) > 0)
    if (live.length >= 12) return this.rng.pick(live)
    const flipper = this.addWallet('crowd')
    this.flippers.add(flipper)
    return flipper
  }

  private crowdHolders(): string[] {
    return [...this.wallets.values()]
      .filter(w => w.persona === 'crowd' && !this.flippers.has(w.address))
      .map(w => w.address)
      .filter(a => { const h = this.holders.get(a); return !h?.sold && !h?.movedOut })
  }

  private holderBuyer(): string {
    const holders = this.crowdHolders()
    return holders.length < 22 || this.rng.chance(0.25) ? this.addWallet('crowd') : this.rng.pick(holders)
  }

  private personas(): void {
    const { cast, rng } = this
    const intoRound = this.rules.roundMinutes * MIN - this.msLeft

    // At the top of a pump: the scripted visitor, Top Ticker every time, Paper Hands the first time.
    const minute = intoRound / MIN
    const top = this.pumping && this.now >= this.pump!.peak - 0.5 * MIN
    if (top && this.lastWave.topTicker !== this.round) {
      this.lastWave.topTicker = this.round
      this.trade(cast.topTicker, 'buy', rng.between(0.5, 1.2))
    }
    const paper = this.holders.get(cast.paper)
    if (top && paper && paper.bought === 0) this.trade(cast.paper, 'buy', 1.2)
    // Late in a round that is bleeding: Dip Buyer averages down.
    if (this.bleeding && this.lastWave.dipBuyer !== this.round && minute >= this.rules.roundMinutes - 4) {
      this.lastWave.dipBuyer = this.round
      this.trade(cast.dipBuyer, 'buy', rng.between(0.2, 0.5))
    }

    if (paper && !paper.sold && paper.bought > 0 && this.curve.price < (paper.spent / paper.bought) * 0.85) {
      this.trade(cast.paper, 'sell', paper.balance)
    }

    const generous = this.holders.get(cast.generous)
    if (generous && !generous.movedOut && this.now >= 9 * MIN) this.send(cast.generous, cast.gifted, generous.balance * 0.4)

    // A fresh buyer about two-thirds into every round, still waiting out the hold clock at payout.
    if (intoRound === 9 * MIN) {
      if (this.newBuyer) this.wallets.set(this.newBuyer, { address: this.newBuyer, persona: 'crowd' })
      this.newBuyer = this.addWallet('newBuyer')
      this.trade(this.newBuyer, 'buy', rng.between(0.3, 0.8))
    }
  }


  // ---------------------------------------------------------------- payouts

  /** Caps every lot whose hold window has closed, from the price samples, as live mode does from trades. */
  private mature(): void {
    for (const [wallet, h] of this.holders) {
      const next = matureHolder(h, this.now, this.twapOf, this.rules)
      if (next !== h) this.setHolder(wallet, next)
    }
  }

  private settle(): void {
    this.mature()
    const ranked = this.ranked()
    const inLine = winners(ranked, this.rules)
    const small = inLine.length > 0 && this.pot < this.rules.minPotSol ? { inLine: ranked.filter(r => r.verdict.eligible).length, min: this.rules.minPotSol } : null
    const top = small ? [] : inLine
    const potBefore = this.pot
    // Nobody is paid more than the loss the rules counted, less what it was paid before; the rest stays in the pot.
    const split = splitPot(this.pot, top.length, this.rules, top.map(r => r.verdict.lossSol))

    // Winners are paid in SOL, as they are live.
    const paid: PaidWinner[] = top.map((row, i) => {
      const sol = split.winners[i]
      this.setHolder(row.holder.wallet, applyReward(this.holders.get(row.holder.wallet)!, 0, this.round, sol))
      return { wallet: row.holder.wallet, place: i + 1, sol, tokens: 0, drawdownPct: row.verdict.drawdownPct ?? 0 }
    })
    const [from, to] = closeWindow(this.now, this.rules)
    const start = Math.max(0, this.prices.findLastIndex(p => p.at <= from))
    const points = this.prices.slice(start).filter(p => p.at < to)
    this.lastLine = { round: this.round, at: this.now, pot: potBefore, price: this.closePrice, points, ranked, paid, split }
    this.paidOutSol += paid.reduce((s, w) => s + w.sol, 0)
    this.pot = split.carry
    this.burnOwedSol += split.burn

    this.results = [{ round: this.round, at: this.now, potBefore, price: this.lastLine.price, split, winners: paid, ...(small ? { small } : {}) }, ...this.results].slice(0, 20)
    this.log(
      paid.length ? 'payout' : 'rollover',
      paid.length
        ? `Round ${this.round} paid ${paid.length} holder${paid.length > 1 ? 's' : ''} ${fmt(this.paidThisRound(paid))} SOL`
        : `Round ${this.round}: ${small ? 'the pot is still filling' : 'nobody qualified'}, so it rolls over`,
    )
    this.round += 1
    this.roundEndsAt += this.rules.roundMinutes * MIN
    this.planRound()
  }

  private paidThisRound(paid: PaidWinner[]): number {
    return paid.reduce((s, w) => s + w.sol, 0)
  }

  // ---------------------------------------------------------------- primitives

  private setHolder(wallet: string, h: Holder): void {
    this.holders.set(wallet, h)
    this.holdersVersion++
  }

  private addWallet(persona: PersonaKey): string {
    const address = this.rng.address()
    this.wallets.set(address, { address, persona })
    this.setHolder(address, newHolder(address))
    return address
  }

  private trade(wallet: string, side: Side, amount: number): void {
    const before = this.holders.get(wallet) ?? newHolder(wallet)
    let tokens: number
    let sol: number
    if (side === 'buy') {
      sol = amount
      tokens = this.curve.buy(sol * (1 - DEMO_FEE_TO_POT))
      this.earn(sol * DEMO_FEE_TO_POT)
    } else {
      tokens = Math.min(amount, before.balance)
      if (!(tokens > 0)) return
      const gross = this.curve.sell(tokens)
      this.earn(gross * DEMO_FEE_TO_POT)
      sol = gross * (1 - DEMO_FEE_TO_POT)
    }
    this.volumeSol += sol
    const id = `t${++this.feedSeq}`
    this.setHolder(wallet, applyTrade(before, { id, wallet, side, tokens, sol, at: this.now, venue: 'curve' }))
    this.markTrade(wallet, side, sol)
    if (side === 'buy') {
      const log = this.buyLog.get(wallet) ?? []
      log.push({ at: this.now, sol })
      this.buyLog.set(wallet, log.length > 8 ? log.slice(-8) : log)
    }
    const persona = this.wallets.get(wallet)?.persona
    if (persona !== 'crowd' || sol >= 1) {
      this.log(side, `${side === 'buy' ? 'bought' : 'sold'} ${fmt(sol)} SOL`, wallet)
    }
  }

  private markTrade(wallet: string | null, side: Side, sol: number, buyback = false): void {
    this.trades = [{ id: `m${++this.tradeSeq}`, at: this.now, wallet, side, sol, ...(buyback ? { buyback: true as const } : {}) }, ...this.trades].slice(0, TRADES_KEPT)
  }

  private send(from: string, to: string, tokens: number): void {
    const [a, b] = applyTransfer(this.holders.get(from)!, this.holders.get(to) ?? newHolder(to), tokens)
    this.setHolder(from, a)
    this.setHolder(to, b)
    this.log('send', `sent ${Math.round(tokens).toLocaleString('en-US')} tokens to another wallet`, from)
  }

  private samplePrice(): void {
    this.prices.push({ at: this.now, price: this.curve.price })
    // Four hours at one sample per 15 s: enough to show where today's deepest bags bought, and far
    // more than lot caps need (a lot is capped within a minute of its 15-minute window closing).
    if (this.prices.length > 960) this.prices.splice(0, this.prices.length - 960)
  }

  private log(kind: FeedKind, text: string, wallet?: string): void {
    this.feed = [{ id: ++this.feedSeq, at: this.now, kind, wallet, text }, ...this.feed].slice(0, 40)
  }
}

function fmt(sol: number): string {
  return sol >= 1 ? sol.toFixed(2) : sol.toFixed(3)
}
