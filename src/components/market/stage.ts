import type { MarketView } from '@/data/view'
import { splitPot } from '@/engine/payout'
import { winners, type Ranked } from '@/engine/ranking'
import type { CheckId } from '@/engine/rules'

/**
 * The depth stage, in percent of its box. Price history runs along the sky;
 * the waterline is break-even; every holder sits below it by how far the price
 * is under their average buy, and left to right by when they first bought.
 */
export const STAGE = {
  skyTop: 9,
  skyBottom: 20,
  surface: 33,
  floor: 90,
  left: 4,
  right: 93,
  windowMin: 60,
} as const

export type BubbleKind = 'paid' | 'eligible' | 'holding' | 'cooldown' | 'shallow' | 'out'

export interface Bubble {
  wallet: string
  /** Centre, in % of the stage. */
  x: number
  y: number
  /** Diameter in px at full size; the stage scales it down on small screens. */
  d: number
  kind: BubbleKind
  /** 1-3 when this wallet would be paid if the round ended now. */
  place: number | null
  /** SOL it would get if the round ended now. */
  payout: number | null
  /** 0-1 through the hold period, for wallets still holding. */
  holdProgress: number
  /** First bought before the window, so pinned to the left edge. */
  earlier: boolean
  row: Ranked
}

export interface StageModel {
  bubbles: Bubble[]
  /** SVG paths in a 1000×1000 box stretched over the stage. */
  pricePath: string
  priceArea: string
  payouts: { round: number; x: number; y: number; paid: boolean }[]
  ticks: { pct: number; y: number }[]
  holdFrom: number
  timeLabels: { x: number; text: string }[]
}

const KIND_BY_CHECK: Record<CheckId, BubbleKind> = {
  bought: 'out',
  neverSold: 'out',
  neverMoved: 'out',
  balance: 'shallow',
  held: 'holding',
  inLoss: 'shallow',
  lossSize: 'shallow',
  cooldown: 'cooldown',
}

const MIN = 60_000

export function stageModel(market: MarketView, ranked: Ranked[]): StageModel {
  const { rules } = market
  const windowMs = STAGE.windowMin * MIN
  const t0 = market.now - windowMs
  const span = STAGE.right - STAGE.left
  const xAt = (t: number) => STAGE.left + Math.min(1, Math.max(0, (t - t0) / windowMs)) * span

  const live = ranked.filter(r => r.holder.balance > 0)
  const deepest = Math.max(0, ...live.map(r => -(r.verdict.drawdownPct ?? 0)))
  const maxDepth = Math.min(90, Math.max(30, Math.ceil((deepest + 6) / 10) * 10))
  const afloatTop = STAGE.skyBottom + 2

  const yFor = (dd: number | null) => {
    if (dd == null) return STAGE.surface - 3
    if (dd >= 0) return STAGE.surface - 2.5 - (Math.min(dd, 40) / 40) * (STAGE.surface - 2.5 - afloatTop)
    return STAGE.surface + 3 + (Math.min(-dd, maxDepth) / maxDepth) * (STAGE.floor - STAGE.surface - 3)
  }

  const inLine = winners(ranked, rules)
  const split = splitPot(market.pot, inLine.length, rules, inLine.map(r => r.verdict.lossSol))
  const price = market.price

  const bubbles: Bubble[] = live.map(row => {
    const failed = row.verdict.checks.find(c => !c.ok)
    const place = row.place != null && row.place <= rules.shares.length ? row.place : null
    const kind: BubbleKind = failed ? KIND_BY_CHECK[failed.id] : place ? 'paid' : 'eligible'
    const firstBuy = row.holder.firstBuyAt ?? market.now
    const value = row.holder.balance * price
    // A wallet still in its hold has no counted buy yet: show how far it is from what it paid.
    const paid = row.holder.bought > 0 ? row.holder.spent / row.holder.bought : null
    const depth = kind === 'holding' && row.verdict.drawdownPct == null && paid ? (price / paid - 1) * 100 : row.verdict.drawdownPct
    return {
      wallet: row.holder.wallet,
      x: xAt(firstBuy),
      y: yFor(depth),
      // Wallets in profit float small: they are not in the running, so they shouldn't crowd the sky.
      d: (row.verdict.drawdownPct ?? 0) > 0 ? 9 : Math.min(46, Math.max(10, 10 + Math.sqrt(value) * 14)),
      kind,
      place,
      payout: place ? split.winners[place - 1] : null,
      holdProgress: kind === 'holding' ? 1 - row.verdict.holdMinutesLeft / rules.minHoldMinutes : 1,
      earlier: firstBuy < t0,
      row,
    }
  })

  // Price along the sky, in the same time window.
  const points = market.prices.filter(p => p.at >= t0)
  let pricePath = ''
  let priceArea = ''
  const payouts: StageModel['payouts'] = []
  if (points.length > 1) {
    const lo = Math.min(...points.map(p => p.price))
    const hi = Math.max(...points.map(p => p.price))
    const pad = (hi - lo) * 0.08 || hi * 0.05
    const yPrice = (p: number) => STAGE.skyBottom - ((p - lo + pad) / (hi - lo + 2 * pad)) * (STAGE.skyBottom - STAGE.skyTop)
    const coords = points.map(p => `${(xAt(p.at) * 10).toFixed(1)},${(yPrice(p.price) * 10).toFixed(1)}`)
    pricePath = `M${coords.join('L')}`
    const first = xAt(points[0].at) * 10
    const last = xAt(points[points.length - 1].at) * 10
    priceArea = `${pricePath}L${last.toFixed(1)},${STAGE.surface * 10}L${first.toFixed(1)},${STAGE.surface * 10}Z`
    for (const r of market.results) {
      if (r.at < t0) continue
      const near = points.reduce((best, p) => (Math.abs(p.at - r.at) < Math.abs(best.at - r.at) ? p : best))
      payouts.push({ round: r.round, x: xAt(r.at), y: yPrice(near.price), paid: r.winners.length > 0 })
    }
  }

  const ticks = []
  for (let pct = 10; pct <= maxDepth; pct += 10) ticks.push({ pct, y: yFor(-pct) })

  return {
    bubbles,
    pricePath,
    priceArea,
    payouts,
    ticks,
    holdFrom: xAt(market.now - rules.minHoldMinutes * MIN),
    timeLabels: [
      { x: STAGE.left, text: `${STAGE.windowMin} min ago` },
      { x: xAt(market.now - (windowMs / 2)), text: `${STAGE.windowMin / 2} min ago` },
      { x: STAGE.right, text: 'now' },
    ],
  }
}
