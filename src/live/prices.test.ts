import { describe, expect, it } from 'vitest'
import { closeWindow, twap } from '@/engine/price'
import { DEFAULT_RULES } from '@/engine/rules'
import type { LedgerEvent } from './parse'
import { closingPrice, tradePoints } from './prices'
import { MemoryStore } from './store'

const MIN = 60_000
const T0 = 1_800_000_000_000
const END = T0 + 60 * MIN
const BASE = 1 / 1_000_000
const SPIKE = 3 / 1_000_000

let n = 0
const ev = (kind: 'buy' | 'sell', at: number, tokens: number, sol: number): LedgerEvent => {
  n++
  return { id: `p${n}:0`, sig: `p${n}`, slot: n, ix: 0, at, wallet: `W${n}`, kind, tokens, sol, venue: 'curve', pre: null, post: null }
}
const atPrice = (kind: 'buy' | 'sell', at: number, sol: number, price: number) => ev(kind, at, sol / price, sol)

async function store(events: LedgerEvent[]) {
  const s = new MemoryStore()
  await s.meta(T0)
  await s.insertEvents(events)
  return s
}

/** A spike four minutes before 0:00, then sold back down to the base price over 100 seconds. */
function spikeThenDump(sellSol: number, sells: number) {
  return [
    atPrice('buy', END - 50 * MIN, 1, BASE),
    atPrice('buy', END - 4 * MIN, 20, SPIKE),
    ...Array.from({ length: sells }, (_, i) => atPrice('sell', END - 4 * MIN + 5_000 + i * (100_000 / sells), sellSol, SPIKE - ((SPIKE - BASE) * (i + 1)) / sells)),
  ]
}

describe('closing price', () => {
  it('sees a dump split into dust: 100 sells of 0.0099 SOL pull the close down', async () => {
    const events = spikeThenDump(0.0099, 100)
    const close = await closingPrice(await store(events), DEFAULT_RULES, END, null)
    // One minute at the base price, about 5 s at the spike, 100 s sliding down, then the base again.
    expect(close).toBeLessThan(1.5 * BASE)
    // Counting only trades of 0.01 SOL or more, as before, the close would have stayed near the spike.
    const bigOnly = events.filter(e => e.sol >= 0.01).map(e => ({ at: e.at, price: e.sol / e.tokens }))
    expect(twap(bigOnly, ...closeWindow(END))).toBeCloseTo((BASE + 4 * SPIKE) / 5, 15)
    // The same dump in one sale gives about the same close.
    const oneSale = await closingPrice(await store(spikeThenDump(0.99, 1)), DEFAULT_RULES, END, null)
    expect(close).toBeLessThan(oneSale * 1.25)
  })

  it('never lets one dust trade set the price, even alone in the window', async () => {
    const s = await store([atPrice('buy', END - 50 * MIN, 1, BASE), atPrice('buy', END - 1_000, 0.001, 100 * BASE)])
    expect(await closingPrice(s, DEFAULT_RULES, END, null)).toBeCloseTo(BASE, 15)
  })

  it('carries in the last bucket from hours back, and falls back to the last trade of any size, then the last price', async () => {
    const old = await store([atPrice('buy', END - 5 * 60 * MIN, 1, BASE), atPrice('buy', END - 2 * MIN, 0.001, 2 * BASE)])
    expect(await closingPrice(old, DEFAULT_RULES, END, null)).toBeCloseTo(BASE, 15)
    // Older than six hours: the last single trade of at least 0.01 SOL.
    const ancient = await store([atPrice('buy', END - 30 * 60 * MIN, 1, BASE)])
    expect(await tradePoints(ancient, END - 5 * MIN, END)).toEqual([{ at: END - 30 * 60 * MIN, price: BASE }])
    expect(await closingPrice(ancient, DEFAULT_RULES, END, null)).toBeCloseTo(BASE, 15)
    const dustOnly = await store([atPrice('buy', END - 2 * MIN, 0.001, 2 * BASE)])
    expect(await closingPrice(dustOnly, DEFAULT_RULES, END, 7)).toBeCloseTo(2 * BASE, 15)
    expect(await closingPrice(await store([]), DEFAULT_RULES, END, 7)).toBe(7)
  })
})
