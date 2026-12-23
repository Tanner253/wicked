/**
 * Geometry for the payout chart, shared by the live hero and the share cards
 * so both tell the same story: where the deepest bag bought (green), how far
 * the price fell below its average buy (red), and the payout at 0:00 (amber).
 * The x axis is time, so markers land exactly where things happened.
 */
export interface PricePoint {
  at: number
  price: number
}

export interface ChartSpec {
  /** Price samples, oldest first. */
  prices: PricePoint[]
  /** Left edge of the chart, unix ms. */
  from: number
  /** Right edge: the payout moment (0:00), unix ms. May be after the last price. */
  to: number
  /** Average buy of the wallet in focus, or null. */
  entry: number | null
  /** Times that wallet bought. */
  buys: number[]
  /** Another price that has to be on the chart, such as the one from which down somebody is in line. */
  dip?: number | null
}

export interface ChartGeometry {
  line: string
  /** Area between the price and the average buy where the price is below it. */
  under: string | null
  entryY: number | null
  /** Where the average buy starts to exist: the first buy, or the left edge when that was before the chart begins. */
  entryX: number
  /** Where `dip` is. */
  dipY: number | null
  /** The last price point. */
  end: [number, number]
  /** X of the right edge (0:00). */
  payoutX: number
  /** Buy markers on the price line, oldest first. */
  buys: [number, number][]
  /** Index into `buys` of the highest buy, the one worth a label. */
  topBuy: number
}

const f = (n: number) => n.toFixed(1)

/** Price at time t, interpolated between samples. */
export function priceAt(prices: readonly PricePoint[], t: number): number {
  const last = prices[prices.length - 1]
  if (t <= prices[0].at) return prices[0].price
  if (t >= last.at) return last.price
  // The first sample at or after t.
  let lo = 1
  let hi = prices.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (prices[mid].at >= t) hi = mid
    else lo = mid + 1
  }
  const a = prices[lo - 1]
  const b = prices[lo]
  return a.price + ((b.price - a.price) * (t - a.at)) / Math.max(1, b.at - a.at)
}

/**
 * About `max` of the points at most, without losing a peak or a dip: the
 * first, lowest, highest and last of each stretch of time.
 */
export function thin(points: readonly PricePoint[], max: number): readonly PricePoint[] {
  if (points.length <= max) return points
  const [from, to] = [points[0].at, points[points.length - 1].at]
  const width = Math.max(1, (to - from) / Math.max(1, Math.floor(max / 4)))
  const out: PricePoint[] = []
  for (let i = 0; i < points.length; ) {
    const k = Math.floor((points[i].at - from) / width)
    let [lo, hi, last] = [i, i, i]
    for (let j = i; j < points.length && Math.floor((points[j].at - from) / width) === k; j++) {
      if (points[j].price < points[lo].price) lo = j
      if (points[j].price > points[hi].price) hi = j
      last = j
    }
    for (const j of [...new Set([i, lo, hi, last])].sort((a, b) => a - b)) out.push(points[j])
    i = last + 1
  }
  return out
}

/** Round numbers across [lo, hi] for a chart's scale, about `count` of them. */
export function niceTicks(lo: number, hi: number, count = 4): number[] {
  if (!(hi > lo)) return []
  const raw = (hi - lo) / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw) ?? 10 * mag
  const ticks: number[] = []
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) ticks.push(v)
  return ticks
}

/**
 * Moves labels apart so none sit closer than `gap`, keeping their order and
 * staying within [min, max]. Takes and returns positions in the same order.
 */
export function spread(ys: readonly number[], gap: number, min: number, max: number): number[] {
  const order = ys.map((_, i) => i).sort((a, b) => ys[a] - ys[b])
  const out = [...ys]
  let floor = min
  for (const i of order) {
    out[i] = Math.max(ys[i], floor)
    floor = out[i] + gap
  }
  let ceiling = max
  for (const i of order.reverse()) {
    out[i] = Math.min(out[i], ceiling)
    ceiling = out[i] - gap
  }
  return out
}

export function chartGeometry(spec: ChartSpec, w: number, h: number, pad = { x: 10, top: 0.16, bottom: 0.26 }): ChartGeometry {
  const prices = spec.prices.length ? spec.prices : [{ at: spec.from, price: 0 }]
  const values = prices.map(p => p.price).concat(spec.entry ? [spec.entry] : [], spec.dip ? [spec.dip] : [])
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  const span = hi - lo || hi * 0.1 || 1
  const yLo = lo - span * pad.bottom
  const yHi = hi + span * pad.top
  const y = (v: number) => h - ((v - yLo) / (yHi - yLo)) * h
  const x = (t: number) => pad.x + ((t - spec.from) / Math.max(1, spec.to - spec.from)) * (w - 2 * pad.x)

  const pts = prices.map(p => [x(p.at), y(p.price)] as const)
  const line = pts.map(([px, py], i) => `${i ? 'L' : 'M'}${f(px)} ${f(py)}`).join('')
  const last = pts[pts.length - 1]
  const buys = spec.buys
    .filter(t => t >= spec.from && t <= prices[prices.length - 1].at)
    .map(t => [x(t), y(priceAt(prices, t))] as [number, number])
  const topBuy = buys.reduce((best, b, i) => (b[1] < buys[best][1] ? i : best), 0)
  const base = { line, end: [last[0], last[1]] as [number, number], payoutX: x(spec.to), buys, topBuy, dipY: spec.dip ? y(spec.dip) : null }
  if (!spec.entry) return { ...base, under: null, entryY: null, entryX: 0 }
  const ye = y(spec.entry)
  // Before its first buy a wallet had no average buy to be under.
  const first = spec.buys.length ? Math.min(...spec.buys) : spec.from
  const since = first > spec.from ? [[x(first), y(priceAt(prices, first))] as const, ...pts.filter((_, i) => prices[i].at > first)] : pts
  const under = `M${f(since[0][0])} ${f(ye)}L${since.map(([px, py]) => `${f(px)} ${f(Math.max(py, ye))}`).join('L')}L${f(last[0])} ${f(ye)}Z`
  return { ...base, under, entryY: ye, entryX: first > spec.from ? since[0][0] : 0 }
}

/** The chart's left edge: the last hour, stretched back to show the wallet's first buy. */
export function chartFrom(to: number, buys: readonly number[], historyStart: number): number {
  const hour = to - 60 * 60_000
  const earliest = buys.length ? Math.min(...buys) - 5 * 60_000 : hour
  return Math.max(historyStart, Math.min(hour, earliest))
}

/** "−60m"-style labels for the left edge and the midpoint. */
export function axisLabels(from: number, to: number): [string, string] {
  const mins = Math.round((to - from) / 60_000)
  const fmt = (m: number) => (m >= 2880 ? `−${Math.round(m / 1440)}d` : m >= 120 ? `−${Math.round(m / 60)}h` : `−${m}m`)
  return [fmt(mins), fmt(Math.round(mins / 2))]
}
