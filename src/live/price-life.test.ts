import { describe, expect, it } from 'vitest'
import { joined, unpack } from '@/lib/price-life'
import type { LedgerEvent } from './parse'
import { outline, priceLife, stretches } from './price-life'
import { MemoryStore } from './store'

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const T0 = 1_800_000_000_000

let n = 0
const trade = (at: number, price: number, sol = 1): LedgerEvent => {
  n++
  return { id: `l${n}:0`, sig: `l${n}`, slot: n, ix: 0, at, wallet: `W${n}`, kind: 'buy', tokens: sol / price, sol, venue: 'curve', pre: null, post: null }
}
async function store(events: LedgerEvent[]) {
  const s = new MemoryStore()
  await s.meta(T0)
  await s.insertEvents(events)
  return s
}

describe('a coin’s whole price history', () => {
  it('covers every moment once, whatever its age', () => {
    for (const age of [0, 10 * MIN, 5 * HOUR, DAY, 31 * HOUR, 7 * DAY, 8 * DAY, 90 * DAY, 900 * DAY]) {
      const now = T0 + age + 12_345
      const parts = stretches(T0, now)
      expect(parts[0].from).toBe(T0)
      expect(parts[parts.length - 1].to).toBe(now)
      for (let i = 1; i < parts.length; i++) expect(parts[i].from).toBe(parts[i - 1].to + 1)
      // Newer is finer, and there are never many.
      for (let i = 1; i < parts.length; i++) expect(parts[i].step).toBeLessThan(parts[i - 1].step)
      expect(parts.reduce((s, p) => s + (p.to - p.from) / p.step, 0)).toBeLessThan(900)
    }
  })

  it('keeps the top and the bottom, in the order they came', () => {
    const p = (at: number, price: number) => ({ at, price })
    expect(outline([{ ...p(10, 5), high: p(4, 9), low: p(7, 2) }, { ...p(20, 5), high: p(12, 5.001), low: p(20, 5) }, { ...p(30, 4), high: p(28, 6), low: p(22, 1) }])).toEqual([p(4, 9), p(7, 2), p(10, 5), p(20, 5), p(22, 1), p(28, 6), p(30, 4)])
    expect(outline([])).toEqual([])
  })

  it('starts at the first trade and shows a peak from long ago that lasted seconds', async () => {
    const now = T0 + 40 * DAY
    const peak = T0 + 3 * DAY + 7 * HOUR + 20_000
    const s = await store([trade(T0 + 5 * MIN, 1e-7), trade(peak, 9e-7), trade(peak + 30_000, 2e-7), trade(now - 10 * HOUR, 1.5e-7), trade(now - HOUR, 1.2e-7)])
    const life = (await priceLife(s, now))!
    expect(life).toMatchObject({ now, since: T0 + 5 * MIN })
    const points = unpack(life)
    expect(points[0]).toEqual({ at: T0 + 5 * MIN, price: 1e-7 })
    expect(points).toContainEqual({ at: peak, price: 9e-7 })
    expect(points[points.length - 1]).toEqual({ at: now - HOUR, price: 1.2e-7 })
    expect(points.every((p, i) => i === 0 || p.at > points[i - 1].at)).toBe(true)
    expect(JSON.parse(JSON.stringify(life))).toEqual(life)
  })

  it('reads the past once for everybody who asks within a few minutes, and has none for a coin nobody traded', async () => {
    const s = await store([trade(T0, 1e-7)])
    const [a, b] = await Promise.all([priceLife(s, T0 + HOUR), priceLife(s, T0 + HOUR + MIN)])
    expect(a).toBe(b)
    expect((await priceLife(s, T0 + HOUR + 6 * MIN))!.now).toBe(T0 + HOUR + 6 * MIN)
    expect(await priceLife(await store([]), T0)).toBeNull()
  })

  it('puts the live feed behind it without a price twice', () => {
    const p = (at: number) => ({ at, price: at })
    expect(joined([p(1), p(2), p(3), p(4)], [p(3), p(5)])).toEqual([p(1), p(2), p(3), p(5)])
    const recent = [p(3)]
    for (const none of [null, undefined, []]) expect(joined(none, recent)).toBe(recent)
    expect(joined([p(1)], [])).toEqual([])
  })
})
