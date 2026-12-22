import { DemoMarket } from '@/demo/market'
import { DEMO_TOKENS, findToken, rulesOf, type DemoToken } from '@/demo/tokens'
import type { MarketView } from './view'

/**
 * Every demo listing, advanced together on one clock so the catalog, token
 * pages and winners stay consistent as a visitor moves around. Browser only:
 * created on first use, ticks while anything is subscribed and the tab is
 * visible.
 */

/** 0 pauses the demo. */
export const SPEEDS = [0, 1, 10, 60] as const
export type Speed = (typeof SPEEDS)[number]
const DEFAULT_SPEED: Speed = 10
/** At 1× the clock only needs a frame a second; faster speeds need more to stay smooth. */
const frameMs = (speed: Speed) => (speed <= 1 ? 1000 : 250)
const MIN = 60_000
const SPEED_KEY = 'tb.speed'
/**
 * Each listing replays hours of trading before it shows. Done in one go that
 * blocked a phone's main thread for over a second, so it runs in slices of
 * simulated time with a yield between them, and a listing shows once caught up.
 */
const WARM_SLICE_MS = 8 * MIN

export interface Listing {
  token: DemoToken
  market: MarketView
}

export class DemoUniverse {
  version = 0
  speed: Speed
  private elapsed = 0
  private readonly markets = new Map<string, DemoMarket>()
  /** Simulated ms each listing has replayed so far; gone once it has caught up. */
  private readonly warming = new Map<string, number>()
  private pumping = false
  private readonly listeners = new Set<() => void>()
  private timer: ReturnType<typeof setInterval> | null = null

  constructor() {
    const saved = Number(globalThis.localStorage?.getItem(SPEED_KEY))
    const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const stored = globalThis.localStorage?.getItem(SPEED_KEY)
    this.speed = stored != null && (SPEEDS as readonly number[]).includes(saved) ? (saved as Speed) : reduced ? 0 : DEFAULT_SPEED
  }

  listing(slug: string): Listing | null {
    const token = findToken(slug)
    if (!token) return null
    const market = this.markets.get(slug)
    if (!market) {
      this.markets.set(slug, new DemoMarket(token.seed, rulesOf(token), 0))
      this.warming.set(slug, 0)
      this.warmUp()
      return null
    }
    return this.warming.has(slug) ? null : { token, market }
  }

  /** Every listing, or none until all have caught up, so lists never jump about while they fill. */
  listings(): Listing[] {
    const all = DEMO_TOKENS.map(t => this.listing(t.slug))
    return all.every(l => l !== null) ? (all as Listing[]) : []
  }

  /** Replays each new listing's history a slice at a time. A listing opened later also catches up on the time the others have run. */
  private warmUp() {
    if (this.pumping) return
    this.pumping = true
    const step = () => {
      const next = this.warming.entries().next()
      if (next.done) {
        this.pumping = false
        return
      }
      const [slug, done] = next.value
      const target = findToken(slug)!.ageMinutes * MIN + this.elapsed
      const slice = Math.min(WARM_SLICE_MS, target - done)
      this.markets.get(slug)!.advance(slice)
      if (done + slice >= target) {
        this.warming.delete(slug)
        this.bump()
      } else {
        this.warming.set(slug, done + slice)
      }
      setTimeout(step, 0)
    }
    setTimeout(step, 0)
  }

  setSpeed(speed: Speed): void {
    this.speed = speed
    globalThis.localStorage?.setItem(SPEED_KEY, String(speed))
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = setInterval(this.tick, frameMs(speed))
    }
    this.bump()
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    this.timer ??= setInterval(this.tick, frameMs(this.speed))
    return () => {
      this.listeners.delete(listener)
      if (this.listeners.size === 0 && this.timer) {
        clearInterval(this.timer)
        this.timer = null
      }
    }
  }

  private tick = () => {
    if (globalThis.document?.visibilityState === 'hidden' || this.speed === 0) return
    const ms = frameMs(this.speed) * this.speed
    this.elapsed += ms
    for (const [slug, market] of this.markets) if (!this.warming.has(slug)) market.advance(ms)
    this.bump()
  }

  private bump() {
    this.version++
    for (const listener of this.listeners) listener()
  }
}

let universe: DemoUniverse | null = null

export function getUniverse(): DemoUniverse {
  return (universe ??= new DemoUniverse())
}
