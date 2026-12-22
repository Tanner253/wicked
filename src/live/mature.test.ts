import { describe, expect, it } from 'vitest'
import { applyTrade, matureHolder, newHolder } from '@/engine/ledger'
import { twap } from '@/engine/price'
import { DEFAULT_RULES } from '@/engine/rules'
import { foldWallet } from './fold'
import { INGEST_MARGIN_MS, matureLots } from './mature'
import type { LedgerEvent } from './parse'
import { MemoryStore } from './store'

const MIN = 60_000
const T0 = 1_800_000_000_000
/** The ledger is known to reach well past everything here, unless a test says otherwise. */
const INGESTED = T0 + 24 * 60 * MIN

async function stored(events: LedgerEvent[], ingestedUntil = INGESTED) {
  const store = new MemoryStore()
  await store.meta(T0)
  await store.insertEvents(events)
  await store.noteIngested(ingestedUntil)
  return store
}

/** The 15-second bucket prices, worked out by hand: total SOL over total tokens, for buckets of at least 0.01 SOL. */
function bucketPoints(events: readonly LedgerEvent[]) {
  const slots = new Map<number, { at: number; sol: number; tokens: number }>()
  for (const e of events) {
    const k = Math.floor(e.at / 15_000)
    const b = slots.get(k) ?? { at: 0, sol: 0, tokens: 0 }
    slots.set(k, { at: Math.max(b.at, e.at), sol: b.sol + e.sol, tokens: b.tokens + e.tokens })
  }
  return [...slots.entries()].sort(([a], [b]) => a - b).filter(([, b]) => b.sol >= 0.01).map(([, b]) => ({ at: b.at, price: b.sol / b.tokens }))
}

let n = 0
const ev = (wallet: string, kind: 'buy' | 'sell', at: number, tokens: number, sol: number): LedgerEvent => {
  n++
  return { id: `e${n}:0`, sig: `e${n}`, slot: n, ix: 0, at, wallet, kind, tokens, sol, venue: 'curve', pre: null, post: null }
}

/** F buys now and then (twice in one minute); T trades the price up and down around it. */
function market() {
  const minutes = [0, 5, 12, 20.2, 20.6, 33, 47, 61, 90, 95, 130, 150]
  const events: LedgerEvent[] = []
  for (const [i, m] of minutes.entries()) {
    const price = (i % 3 === 0 ? 1.4 : i % 3 === 1 ? 0.9 : 1.1) / 1_000_000
    events.push(ev('T', i % 2 ? 'sell' : 'buy', T0 + m * MIN - 7_000, 100_000, 100_000 * price))
    if (i % 2 === 0 || m === 20.2) events.push(ev('F', 'buy', T0 + m * MIN, 50_000 + i * 1_000, (50_000 + i * 1_000) * price * 1.05))
  }
  // A dust trade at a silly price: never part of a cap.
  events.push(ev('D', 'buy', T0 + 21 * MIN, 1, 0.001))
  return events
}

describe('matureLots', () => {
  it('caps lots from the stored trades exactly as the ledger caps them', async () => {
    const events = market()
    const end = T0 + 170 * MIN
    const store = await stored(events)
    await store.saveHolders(['F', 'T'].map(w => foldWallet(w, events)))
    await matureLots(store, DEFAULT_RULES, end, await store.holders())
    const live = (await store.holders()).find(h => h.wallet === 'F')!

    const points = bucketPoints(events)
    const twapOf = (from: number, to: number) => twap(points, from, to)
    let h = newHolder('F')
    for (const e of events.filter(e => e.wallet === 'F')) {
      h = matureHolder(h, e.at, twapOf)
      h = applyTrade(h, { id: e.id, wallet: 'F', side: 'buy', tokens: e.tokens, sol: e.sol, at: e.at, venue: 'curve' })
    }
    h = matureHolder(h, end, twapOf)

    expect(live.recent).toHaveLength(h.recent!.length)
    live.recent!.forEach((lot, i) => {
      expect(lot).toMatchObject({ at: h.recent![i].at, tokens: h.recent![i].tokens })
      expect(lot.sol).toBeCloseTo(h.recent![i].sol, 12)
      expect(lot.cap).toBeCloseTo(h.recent![i].cap!, 15)
    })
    expect(live.capCutSol).toBeCloseTo(h.capCutSol!, 12)
    expect(live.recent!.every(l => l.cap != null)).toBe(true)
    // Both buys in minute 20 got the same cap.
    const minute20 = (await store.eventsOf(['F'])).filter(e => Math.floor((e.at - T0) / MIN) === 20)
    expect(minute20).toHaveLength(2)
    expect(minute20[0].cap).toBe(minute20[1].cap)
  })

  it('leaves a lot alone until its whole minute has been held 15 minutes', async () => {
    const events = market()
    const store = await stored(events)
    // The minute-20 lot is timed at 20.6, so at 35.3 its first buy is due but the lot is not.
    await matureLots(store, DEFAULT_RULES, T0 + 35.3 * MIN)
    const caps = (await store.eventsOf(['F'])).filter(e => e.at >= T0 + 20 * MIN && e.at < T0 + 21 * MIN).map(e => e.cap)
    expect(caps).toEqual([undefined, undefined])
  })

  it('refolds a holder whose stored lots lag its capped events, and keeps its last win', async () => {
    const events = market()
    const store = await stored(events)
    const stale = { ...foldWallet('F', events, { lastWinRound: 3, paidSol: 0.4 }) }
    await store.saveHolders([stale])
    await matureLots(store, DEFAULT_RULES, T0 + 200 * MIN)
    // Caps are stored, but a fold that raced them saved the holder without them.
    await store.saveHolders([stale])
    const refolded = await matureLots(store, DEFAULT_RULES, T0 + 200 * MIN, [stale])
    expect(refolded).toHaveLength(1)
    expect(refolded[0].recent!.every(l => l.cap != null)).toBe(true)
    expect(refolded[0]).toMatchObject({ lastWinRound: 3, paidSol: 0.4 })
  })

  it('costs one query when nothing is due', async () => {
    const store = await stored([ev('F', 'buy', T0, 1_000, 0.01)])
    expect(await matureLots(store, DEFAULT_RULES, T0 + 10 * MIN)).toEqual([])
    expect((await store.eventsOf(['F']))[0].cap).toBeUndefined()
  })

  it('waits to cap a lot until the ledger is known to reach 20 s past its window', async () => {
    const lot = ev('F', 'buy', T0, 1_000_000, 3)
    const events = [ev('T', 'buy', T0 - 60 * MIN, 1_000_000, 1), lot, ev('T', 'sell', T0 + 30_000, 1_000_000, 1)]
    const windowEnd = T0 + 15 * MIN
    // The webhook stalled before the window closed: the stored trades stop early.
    const store = await stored(events, windowEnd + INGEST_MARGIN_MS - 1)
    const cap = async () => (await store.eventsOf(['F']))[0].cap
    await matureLots(store, DEFAULT_RULES, T0 + 40 * MIN)
    expect(await cap()).toBeUndefined()
    // Until it is capped, the lot counts at what it paid (see engine countedBuys).
    await store.noteIngested(windowEnd + INGEST_MARGIN_MS)
    await matureLots(store, DEFAULT_RULES, T0 + 40 * MIN)
    expect(await cap()).toBeCloseTo((30 * 3 + 870 * 1) / 900 / 1_000_000, 15)
    // Never before the window has closed, however far the ledger reaches.
    const early = await stored([ev('G', 'buy', T0, 1_000, 0.01)])
    await matureLots(early, DEFAULT_RULES, T0 + 15 * MIN - 1)
    expect((await early.eventsOf(['G']))[0].cap).toBeUndefined()
  })

  it('sees a dump split into dust: 100 sells of 0.0099 SOL after a spike pull the cap down', async () => {
    const base = 1 / 1_000_000
    const spike = 3 / 1_000_000
    const events = [
      ev('T', 'buy', T0 - 60 * MIN, 1_000_000, 1_000_000 * base),
      // The bundle spikes the price, the planted wallet buys the top...
      ev('W', 'buy', T0, 10_000_000, 30),
      ev('S', 'buy', T0 + 5_000, 1_000_000, 1_000_000 * spike),
      // ...and the bundle sells back down in swaps too small to count one by one.
      ...Array.from({ length: 100 }, (_, i) => {
        const price = spike - ((spike - base) * (i + 1)) / 100
        return ev('W', 'sell', T0 + 10_000 + i * 1_000, 0.0099 / price, 0.0099)
      }),
    ]
    const store = await stored(events)
    await matureLots(store, DEFAULT_RULES, T0 + 20 * MIN)
    const cap = (await store.eventsOf(['S']))[0].cap!
    // About 1.1e-6: the spike lasted seconds and the price that followed was the dumped one.
    expect(cap).toBeLessThan(1.25 * base)
    expect(cap).toBeCloseTo(twap(bucketPoints(events), T0 + 5_000, T0 + 5_000 + 15 * MIN)!, 15)
    // Counting only trades of 0.01 SOL or more, as before, the spike would have held for the whole window.
    const bigOnly = events.filter(e => e.sol >= 0.01).map(e => ({ at: e.at, price: e.sol / e.tokens }))
    expect(twap(bigOnly, T0 + 5_000, T0 + 5_000 + 15 * MIN)).toBeCloseTo(spike, 12)
  })
})
