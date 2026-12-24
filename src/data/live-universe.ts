import { twap } from '@/engine/price'
import { judgeAtZero, rankAtZero, type Ranked } from '@/engine/ranking'
import type { Verdict } from '@/engine/rules'
import type { Holder, RoundContext } from '@/engine/types'
import { ServerClock } from '@/lib/server-clock'
import type { Blocked } from '@/lib/why'
import { roundAt, roundEnd, roundMs } from '@/live/clock'
import type { ListedToken } from '@/live/listing-public'
import { LAUNCHED, LIVE_TOKEN } from '@/live/public'
import type { LiveResult, LiveSnapshot } from '@/live/snapshot'
import type { DemoToken } from '@/demo/tokens'
import type { Listing } from './demo-universe'
import type { MarketView } from './view'

/**
 * The live token, from /api/live/state. Keeps its clock in step with the
 * server's and ticks the countdown locally, so it only needs to ask the server
 * for new trades and payouts:
 * - every 15 seconds while someone is using the page, every minute once idle;
 * - every 5 seconds while someone is using a page with the live chart (`follow`) and the coin is trading;
 * - as if somebody was using it, for as long as it is on a stream (`broadcast`);
 * - never while the tab is hidden, but for two looks a round if its visitor turned alerts on (`refresh`);
 * - right after each 0:00, then every 1.5 seconds until that round's payout
 *   shows (for at most a minute).
 * Every request costs hosting money, so this is the one place to tune it.
 *
 * Other projects' listings join once $WICK is live. One that is being looked at
 * (`watch`) gets a feed of its own that works the same way; the lists
 * (`watchAll`) get a short version of all of them in one request.
 */

const FRAME_MS = 250
const POLL_MS = 15_000
const IDLE_POLL_MS = 60_000
const CHART_POLL_MS = 5_000
/** A coin with a trade this recent counts as trading. */
const TRADING_MS = 3 * 60_000
const IDLE_AFTER_MS = 3 * 60_000
const PAYOUT_POLL_MS = 1_500
const PAYOUT_WATCH_MS = 60_000
/** First look after 0:00: long enough for the first trigger to start the payout. */
const AFTER_ZERO_MS = 1_500
/** The lists: all listings at a glance. */
const CATALOG_MS = 30_000
/** While there are none. Every page's header asks. */
const NO_LISTINGS_MS = 5 * 60_000
const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/
const RETRY_MS = [2_000, 5_000, 10_000, 30_000, 60_000]
const INPUT_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'scroll', 'touchstart'] as const

export class LiveMarket implements MarketView {
  readonly pot
  readonly price
  readonly startPrice
  readonly supply
  readonly prices
  readonly results: readonly LiveResult[]
  readonly lastPaid?: LiveResult | null
  readonly feed = []
  readonly trades
  readonly volumeSol
  readonly paidOutSol
  readonly paidWallets
  readonly topPaid
  readonly burnedTokens
  readonly feesSol
  readonly giftsSol
  readonly burnSpentSol
  readonly burnOwedSol
  readonly youAddress = null
  readonly holderCount: number
  readonly neverSold?: number
  readonly counts: { qualify: number; holding: number; profit: number }
  readonly blocked?: Blocked
  private rankedAt = -1
  private rankedRows: Ranked[] = []

  constructor(
    readonly snap: LiveSnapshot,
    /** Server clock minus this browser's clock. */
    private readonly offset: number,
    private readonly api = '/api/live',
  ) {
    this.pot = snap.pot
    this.price = snap.price
    this.startPrice = snap.startPrice
    this.supply = snap.supply
    this.prices = snap.prices
    this.results = snap.results
    this.lastPaid = snap.lastPaid
    this.trades = snap.trades
    this.volumeSol = snap.volumeSol
    this.paidOutSol = snap.paidOutSol
    this.paidWallets = snap.paidWallets
    this.topPaid = snap.topPaid
    this.burnedTokens = snap.burnedTokens
    this.feesSol = snap.feesSol
    this.giftsSol = snap.giftsSol ?? 0
    this.burnSpentSol = snap.burnSpentSol
    this.burnOwedSol = snap.burnOwedSol
    this.holderCount = snap.holderCount
    this.neverSold = snap.neverSold
    this.counts = snap.counts
    this.blocked = snap.blocked
  }

  get now(): number {
    return Date.now() + this.offset
  }
  /** What the round under way runs under: a vote's change starts at 0:00, not with the next answer from the server. */
  private get clock() {
    const { next } = this.snap
    return next && this.now >= next.at ? next : this.snap
  }
  get rules() {
    return this.clock.rules
  }
  get round(): number {
    const { start, rules } = this.clock
    return roundAt(this.now, start, rules.roundMinutes)
  }
  get msLeft(): number {
    const now = this.now
    const { start, rules } = this.clock
    return Math.max(0, roundEnd(roundAt(now, start, rules.roundMinutes), start, rules.roundMinutes) - now)
  }
  /** Why a round that ended now would pay nobody, whoever is in line. */
  get holdsBack() {
    return this.snap.payouts === 'on' ? null : this.snap.until != null ? ('high' as const) : ('off' as const)
  }
  get until() {
    return this.snap.until
  }
  get openedAt() {
    return this.snap.openedAt
  }
  get coming() {
    return this.snap.comingSol ?? 0
  }
  get minPot() {
    return this.clock === this.snap.next ? this.snap.next.rules.minPotSol : this.snap.minPot
  }
  get minBurnSol() {
    return this.snap.minBurnSol
  }
  get burning() {
    return this.snap.burning ?? false
  }
  get displayMsLeft(): number {
    return this.msLeft
  }

  private get context(): RoundContext {
    const { start, rules, serverNow, zeroPrice, closePrice } = this.snap
    // Past 0:00 the last answer's closing price belongs to the round before: this one is all still to come.
    const price = this.round === roundAt(serverNow, start, rules.roundMinutes) ? (zeroPrice ?? closePrice) : this.price
    return { price, pot: this.pot, now: this.now, round: this.round, twap: (from, to) => twap(this.prices, from, to) }
  }

  /** The line 0:00 finds if the price stays. Re-ranked at most once a second, with this browser's clock, so hold timers count down between polls. */
  ranked(): Ranked[] {
    const second = Math.floor(this.now / 1000)
    if (second !== this.rankedAt) {
      this.rankedAt = second
      this.rankedRows = rankAtZero(this.snap.holders, this.context, this.now + this.msLeft, this.rules)
    }
    return this.rankedRows
  }
  lineAt(price: number): Ranked[] {
    return rankAtZero(this.snap.holders, { ...this.context, price }, this.now + this.msLeft, this.rules)
  }
  judge(holder: Holder): Verdict {
    return judgeAtZero(holder, this.context, this.now + this.msLeft, this.rules)
  }

  buysOf(wallet: string) {
    return this.snap.buys[wallet] ?? []
  }

  wallet() {
    return undefined
  }

  /** Where to ask about a wallet that isn't on the board. */
  walletUrl(address: string) {
    return `${this.api}/wallet/${address}`
  }

  /** A payout going out right now. */
  get stage() {
    return this.snap.stage
  }
}

/** Where a coin's data comes from: the site's own, or another project's listing. */
export const apiOf = (slug: string) => (slug === LIVE_TOKEN?.slug ? '/api/live' : `/api/live/coin/${slug}`)

export type LiveState = 'connecting' | 'live' | 'reconnecting'

export class LiveUniverse {
  version = 0
  state: LiveState = 'connecting'
  market: LiveMarket | null = null
  private readonly listeners = new Set<() => void>()
  private ticker: ReturnType<typeof setInterval> | null = null
  private poller: ReturnType<typeof setTimeout> | null = null
  private inFlight = false
  private readonly serverClock = new ServerClock()
  private failures = 0
  /** The round and second last drawn. */
  private shown = ''
  private lastPollAt = 0
  private lastInputAt = Date.now()
  /** How many live charts are on screen. */
  private followers = 0
  /** How many stream overlays are. Nobody touches those, but people watch them. */
  private onAir = 0
  /** Listings' own feeds, by address. */
  private readonly others = new Map<string, LiveUniverse>()
  /** Every listing at a glance, for the lists. */
  private glances: Listing[] = []
  private glancing = 0
  private glancer: ReturnType<typeof setTimeout> | null = null

  constructor(
    private token: DemoToken | null = LIVE_TOKEN,
    private readonly api = '/api/live',
    /** The site's own feed, on a listing's. */
    private readonly root: LiveUniverse | null = null,
  ) {}

  listing(slug: string): Listing | null {
    if (slug !== this.token?.slug) return this.others.get(slug)?.listing(slug) ?? null
    return this.market ? { token: this.token, market: this.market } : null
  }

  listings(): Listing[] {
    const one = this.token ? this.listing(this.token.slug) : null
    return [...(one ? [one] : []), ...this.glances.map(l => this.listing(l.token.slug) ?? l)]
  }

  /** Keeps a listing's own feed running. Returns the release. Does nothing for the site's own coin, which always has one. */
  watch = (slug: string): (() => void) | undefined => {
    if (!LAUNCHED || slug === this.token?.slug || !ADDRESS.test(slug)) return
    let feed = this.others.get(slug)
    if (!feed) this.others.set(slug, (feed = new LiveUniverse(null, apiOf(slug), this)))
    return feed.subscribe(() => undefined)
  }

  /** Keeps every listing's short version coming in. Returns the release. */
  watchAll = (): (() => void) | undefined => {
    if (!LAUNCHED) return
    if (this.glancing++ === 0) void this.glance()
    return () => {
      if (--this.glancing > 0 || !this.glancer) return
      clearTimeout(this.glancer)
      this.glancer = null
    }
  }

  private glance = async () => {
    this.glancer = null
    if (!this.hidden()) {
      try {
        const sent = Date.now()
        const res = await fetch('/api/live/listings', { cache: 'no-store' })
        if (!res.ok) throw new Error(String(res.status))
        const { listings } = (await res.json()) as { listings: { token: ListedToken; snapshot: LiveSnapshot }[] }
        const received = Date.now()
        const late = (Number(res.headers.get('age')) || 0) * 1000 + (received - sent) / 2
        this.glances = listings.map(l => ({ token: l.token, market: new LiveMarket(l.snapshot, l.snapshot.serverNow + late - received, apiOf(l.token.mint)) }))
        this.bump()
      } catch {
        // The list stays as it was until the next look.
      }
    }
    if (this.glancing > 0 && !this.glancer) this.glancer = setTimeout(this.glance, this.glances.length > 0 ? CATALOG_MS : NO_LISTINGS_MS)
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    if (!this.ticker) {
      this.ticker = setInterval(this.tick, FRAME_MS)
      void this.poll()
      globalThis.document?.addEventListener('visibilitychange', this.onVisible)
      for (const e of INPUT_EVENTS) globalThis.addEventListener?.(e, this.onInput, { passive: true })
    }
    return () => {
      this.listeners.delete(listener)
      if (this.listeners.size > 0) return
      if (this.ticker) clearInterval(this.ticker)
      if (this.poller) clearTimeout(this.poller)
      this.ticker = this.poller = null
      globalThis.document?.removeEventListener('visibilitychange', this.onVisible)
      for (const e of INPUT_EVENTS) globalThis.removeEventListener?.(e, this.onInput)
    }
  }

  /** Faster updates while a live chart is on the page. Returns the release. */
  follow = (): (() => void) => {
    this.followers++
    if (this.followers === 1 && this.poller) {
      clearTimeout(this.poller)
      this.poller = setTimeout(() => void this.poll(), this.nextDelay())
    }
    return () => {
      this.followers--
    }
  }

  /** Never idle while this page is on a stream. Returns the release. */
  broadcast = (): (() => void) => {
    this.onAir++
    return () => {
      this.onAir--
    }
  }

  /** Asks now, even in a hidden tab. False if there was no fresh answer. */
  refresh = async (): Promise<boolean> => {
    await this.poll(true)
    return this.failures === 0 && this.market != null && this.market.now - this.market.snap.serverNow < 30_000
  }

  /** The feed the page is about: the listing being looked at, or else the site's own coin. */
  looking(): LiveUniverse {
    return [...this.others.values()].find(feed => feed.listeners.size > 0) ?? this
  }

  get symbol(): string | null {
    return this.token?.ticker ?? null
  }

  get slug(): string | null {
    return this.token?.slug ?? null
  }

  /** A chart on screen is the listing's while one is being watched, and the site's own coin's otherwise. */
  private charted(): boolean {
    if (this.root) return this.root.followers > 0
    return this.followers > 0 && this.looking() === this
  }

  private hidden() {
    return globalThis.document?.visibilityState === 'hidden'
  }

  private onVisible = () => {
    if (!this.hidden() && Date.now() - this.lastPollAt > 5_000) void this.poll()
  }

  /** Someone came back to an idle tab: catch up now instead of waiting up to a minute. */
  private onInput = () => {
    const now = Date.now()
    const wasIdle = now - this.lastInputAt > IDLE_AFTER_MS
    this.lastInputAt = now
    if (wasIdle && now - this.lastPollAt > CHART_POLL_MS) void this.poll()
  }

  /** Nothing on the page changes more than once a second, so nothing is drawn more often. */
  private tick = () => {
    if (this.hidden() || !this.market) return
    const shown = `${this.market.round}:${Math.ceil(this.market.msLeft / 1000)}`
    if (shown === this.shown) return
    this.shown = shown
    this.bump()
  }

  private nextDelay(): number {
    const m = this.market
    if (this.failures > 0 || !m) return RETRY_MS[Math.min(Math.max(0, this.failures - 1), RETRY_MS.length - 1)]
    const sinceEnd = roundMs(m.rules.roundMinutes) - m.msLeft
    const lastShown = m.results[0]?.round ?? 0
    const payoutOpen = m.stage != null || (m.round > 1 && lastShown < m.round - 1)
    if (payoutOpen && sinceEnd < PAYOUT_WATCH_MS) return PAYOUT_POLL_MS
    const trading = m.now - (m.trades[0]?.at ?? Number.NEGATIVE_INFINITY) < TRADING_MS
    const idle = (this.root ?? this).onAir === 0 && Date.now() - this.lastInputAt > IDLE_AFTER_MS
    const base = idle ? IDLE_POLL_MS : this.charted() && trading ? CHART_POLL_MS : POLL_MS
    // Spread viewers out a little so they don't all ask in the same instant.
    return Math.min(base, m.msLeft + AFTER_ZERO_MS) + Math.random() * 600
  }

  private poll = async (evenHidden = false) => {
    if (this.poller) clearTimeout(this.poller)
    this.poller = null
    if (this.inFlight || this.listeners.size === 0) return
    if (this.hidden() && !evenHidden) return
    this.inFlight = true
    this.lastPollAt = Date.now()
    try {
      const sent = Date.now()
      const res = await fetch(`${this.api}/state`, { cache: 'no-store' })
      if (!res.ok) throw new Error(String(res.status))
      const { token, ...snap } = (await res.json()) as LiveSnapshot & { token?: ListedToken }
      this.token ??= token ?? null
      const received = Date.now()
      // The CDN may answer with a copy up to a few seconds old: its Age says how old.
      const age = Number(res.headers.get('age')) || 0
      const serverNowAtReceipt = snap.serverNow + age * 1000 + (received - sent) / 2
      const offset = this.serverClock.hear(serverNowAtReceipt - received)
      // Only move forward: an older cached copy never replaces a newer one.
      if (!this.market || snap.serverNow >= this.market.snap.serverNow) this.market = new LiveMarket(snap, offset, this.api)
      this.state = 'live'
      this.failures = 0
    } catch {
      this.failures++
      // One miss is normal (a deploy, a cold start): only say so after two.
      if (this.failures > 1 || !this.market) this.state = 'reconnecting'
    } finally {
      this.inFlight = false
      this.bump()
      if (this.listeners.size > 0) this.poller = setTimeout(() => void this.poll(), this.nextDelay())
    }
  }

  private bump() {
    this.version++
    for (const listener of this.listeners) listener()
  }
}

let universe: LiveUniverse | null = null

export function getLiveUniverse(): LiveUniverse {
  return (universe ??= new LiveUniverse())
}
