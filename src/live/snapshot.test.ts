import { afterEach, describe, expect, it, vi } from 'vitest'
import { LiveMarket, LiveUniverse } from '@/data/live-universe'
import { paidRounds } from '@/data/paid-rounds'
import { lastPaidOf } from '@/data/view'
import { splitPot } from '@/engine/payout'
import { rank } from '@/engine/ranking'
import { wickRules } from '@/engine/listing'
import { potFill } from '@/lib/pot-fill'
import { firstRoundStart } from './clock'
import type { StoredHolder } from './fold'
import { buildSnapshot as buildStanding, standOf, toResult, type SnapshotInput } from './snapshot'
import { closingPrice } from './prices'
import { MemoryStore, type LiveStore, type RoundDoc } from './store'

const buildSnapshot = async (s: LiveStore, input: SnapshotInput) => (await buildStanding(s, input)).snapshot

const MIN = 60_000
const START = firstRoundStart(1_800_000_000_000, 15)

const holder = (wallet: string, spent: number): StoredHolder => ({
  wallet,
  balance: 1_000_000,
  bought: 1_000_000,
  spent,
  firstBuyAt: START - 60 * MIN,
  sold: false,
  movedOut: false,
  gotTransfer: false,
  lastWinRound: null,
  recent: [{ at: START - 60 * MIN, tokens: 1_000_000, sol: spent, cap: spent / 1_000_000 }],
  buys: [{ at: START - 60 * MIN, sol: spent }],
  slot: 1,
  n: 1,
})

async function store() {
  const s = new MemoryStore()
  await s.meta(START)
  await s.setMeta({ potSol: 1, pendingFeesSol: 0.25, lastPrice: 0.00001, firstPrice: 0.00004, volumeSol: 12 })
  await s.noteIngested(START + 24 * 60 * MIN)
  await s.saveHolders([holder('A', 30), holder('B', 20), holder('PAYER', 90)])
  await s.insertEvents([
    { id: 't1:0', sig: 't1', slot: 2, ix: 0, at: START - 30 * MIN, wallet: 'X', kind: 'buy', tokens: 1000, sol: 0.04, venue: 'curve', pre: null, post: 1000 },
    { id: 't2:0', sig: 't2', slot: 3, ix: 0, at: START + 2 * MIN, wallet: 'X', kind: 'sell', tokens: 1000, sol: 0.01, venue: 'curve', pre: null, post: 0 },
  ])
  return s
}

const RULES = wickRules()
const input = (now: number) => ({ mint: 'M', rules: RULES, now, payoutsOn: true, exclude: ['PAYER'] })

describe('buildSnapshot', () => {
  it('shows the pot with unclaimed fees, the board without the payout wallet, and the price history', async () => {
    const snap = await buildSnapshot(await store(), input(START + 5 * MIN))
    // 0.25 SOL of fees is still unclaimed: 15% of it is for the burn, the rest is on its way to the pot.
    expect(snap.pot).toBeCloseTo(1 + 0.25 * 0.85)
    expect(snap).toMatchObject({ feesSol: 0.25, burnOwedSol: 0.0375, burnSpentSol: 0 })
    expect(snap.holders.map(h => h.wallet)).toEqual(['A', 'B'])
    expect(snap.buys.A).toHaveLength(1)
    expect(snap.prices.map(p => p.price)).toEqual([0.00004, 0.00001])
    expect(snap.stage).toBeNull()
    expect(JSON.parse(JSON.stringify(snap))).toEqual(snap)
  })

  it('shows fees that are still too little to claim beside the pot, never in it', async () => {
    const s = await store()
    const before = await buildSnapshot(s, input(START + 5 * MIN))
    expect(before).not.toHaveProperty('comingSol')
    await s.setMeta({ smallFeesSol: 0.008 })
    const snap = await buildSnapshot(s, input(START + 5 * MIN))
    expect(snap.comingSol).toBeCloseTo(0.008 * 0.85)
    expect(snap).toMatchObject({ pot: before.pot, feesSol: before.feesSol, burnOwedSol: before.burnOwedSol })
  })

  it('adds up who was paid over every round, not only the ones it sends', async () => {
    const s = await store()
    await s.recordWins([{ wallet: 'B', sol: 0.5 }], 1)
    await s.recordWins([{ wallet: 'PAYER', sol: 9 }], 2)
    await s.recordWins([{ wallet: 'A', sol: 0.2 }], 3)
    const snap = await buildSnapshot(s, input(START + 5 * MIN))
    expect(snap.paidWallets).toBe(2)
    expect(snap.topPaid).toEqual([{ wallet: 'B', sol: 0.5, round: 1 }, { wallet: 'A', sol: 0.2, round: 3 }])
  })

  it('ranks the board at what the round will close at if the price stays, not at the average of the minutes just gone', async () => {
    const snap = await buildSnapshot(await store(), input(START + 5 * MIN))
    // 4e-5 carried in for 2 minutes, then the 1e-5 sale for 3.
    expect(snap.closePrice).toBeCloseTo((2 * 0.00004 + 3 * 0.00001) / 5, 12)
    // The closing window is all still to come, at the last price.
    expect(snap.zeroPrice).toBeCloseTo(0.00001, 12)
    // B bought at 2e-5: not under water by that average, but it is by 0:00.
    expect(snap.counts.qualify).toBe(2)
  })

  it('keeps the part of the closing window that has passed at its real prices, and ends where settlement does', async () => {
    const s = await store()
    await s.insertEvents([{ id: 't3:0', sig: 't3', slot: 4, ix: 0, at: START + 12 * MIN, wallet: 'X', kind: 'buy', tokens: 1000, sol: 0.03, venue: 'curve', pre: null, post: 1000 }])
    // 14:00: 2 of the 5 minutes went by at 1e-5 and 2 at 3e-5, and the last one is taken to stay at 3e-5.
    const at14 = await buildSnapshot(s, input(START + 14 * MIN))
    expect(at14.zeroPrice).toBeCloseTo((2 * 0.00001 + 3 * 0.00003) / 5, 12)
    const last = await buildSnapshot(s, input(START + 15 * MIN - 1))
    expect(last.zeroPrice).toBeCloseTo(last.closePrice, 9)
    expect(last.closePrice).toBeCloseTo(await closingPrice(s, RULES, START + 15 * MIN, null), 9)
  })

  it('shows the browser the same line: places, and a hold that runs out before 0:00', async () => {
    const s = await store()
    const fresh = (wallet: string, minutesIn: number) => ({ ...holder(wallet, 40), firstBuyAt: START + minutesIn * MIN, recent: [{ at: START + minutesIn * MIN, tokens: 1_000_000, sol: 40 }] })
    // Bought just before this round, so old enough by its 0:00; the other bought in it, so not.
    await s.saveHolders([fresh('SOON', -1), fresh('LATE', 1)])
    const now = START + 5 * MIN
    vi.useFakeTimers()
    vi.setSystemTime(now)
    const snap = await buildSnapshot(s, input(now))
    const line = new LiveMarket(snap, 0).ranked()
    expect(line.filter(r => r.place != null)).toHaveLength(snap.counts.qualify)
    expect(line.slice(0, 3).map(r => [r.holder.wallet, r.place])).toEqual([['A', 1], ['B', 2], ['SOON', 3]])
    // It counts at the average price over its first 15 minutes, as settlement would have it, not at the 4e-5 it paid.
    expect(line[2].verdict.entry).toBeCloseTo((3 * 0.00004 + 12 * 0.00001) / 15, 9)
    const late = line.find(r => r.holder.wallet === 'LATE')!
    expect(late).toMatchObject({ place: null, verdict: { eligible: false, blocker: '11 min to go' } })
  })

  it('flags a payout as under way once a round ends, until it settles', async () => {
    const s = await store()
    expect((await buildSnapshot(s, input(START + 15 * MIN + 3_000))).stage).toEqual({ round: 1, status: 'settling', sig: null })
    await s.setMeta({ lastSettledRound: 1 })
    expect((await buildSnapshot(s, input(START + 15 * MIN + 9_000))).stage).toBeNull()
  })
})

describe('looking a wallet up', () => {
  it('gives any holder’s place, even below the board, and says who is never paid', async () => {
    const s = await store()
    const deep = Array.from({ length: 130 }, (_, i) => holder(`D${i}`, 100 + i))
    await s.saveHolders(deep)
    const standing = await buildStanding(s, input(START + 5 * MIN))
    expect(standing.snapshot.holders.some(h => h.wallet === 'A')).toBe(false)
    expect(standOf(standing, 'A')).toMatchObject({ wallet: 'A', place: 131, excluded: false, holder: { balance: 1_000_000, spent: 30 } })
    expect(standOf(standing, 'D129').place).toBe(1)
    expect(standOf(standing, 'PAYER')).toMatchObject({ place: null, excluded: true })
    expect(standOf(standing, 'STRANGER')).toMatchObject({ holder: null, place: null, excluded: false })
  })
})

describe('the last payout in the snapshot', () => {
  const settled = (round: number, status: 'paid' | 'rollover'): RoundDoc => ({
    round, status, endsAt: START + round * 15 * MIN, at: START + round * 15 * MIN + 1, lockId: 'x', lockedAt: 0, attempts: 1, potBefore: 1, price: 0.00001,
    split: splitPot(1, status === 'paid' ? 1 : 0), winners: status === 'paid' ? [{ wallet: 'A', place: 1, sol: 0.4, tokens: 0, drawdownPct: -50 }] : [], receipt: null, tx: null, error: null,
  })
  const after = async (...statuses: ('paid' | 'rollover')[]) => {
    const s = await store()
    for (const [i, status] of statuses.entries()) await s.insertRound(settled(i + 1, status))
    const paid = statuses.filter(x => x === 'paid').length
    await s.setMeta({ paidOutSol: paid * 0.4, lastSettledRound: statuses.length })
    return buildSnapshot(s, input(START + (statuses.length * 15 + 2) * MIN))
  }
  const rolled = (n: number) => Array(n).fill('rollover') as 'rollover'[]

  it('stays when every round since rolled over and it is off the list', async () => {
    const snap = await after('rollover', 'paid', ...rolled(20))
    expect(snap.results.some(r => r.winners.length > 0)).toBe(false)
    expect(snap.lastPaid).toMatchObject({ round: 2, winners: [{ wallet: 'A', sol: 0.4 }] })
    const m = new LiveMarket(snap, 0)
    expect(lastPaidOf(m)?.round).toBe(2)
    expect(potFill(m)).toMatchObject({ rolled: 20, orMore: false })
    // The older payouts, asked for apart, and the feed's own make one list without doubles.
    expect(paidRounds(m, { rounds: [toResult(settled(2, 'paid')), toResult(settled(1, 'paid'))], all: true }).map(r => r.round)).toEqual([2, 1])
    expect(paidRounds(m, null).map(r => r.round)).toEqual([2])
  })

  it('is not sent twice, and is null before the first one', async () => {
    const recent = await after('paid', ...rolled(3))
    expect(recent).not.toHaveProperty('lastPaid')
    expect(lastPaidOf(recent)?.round).toBe(1)
    const never = await after(...rolled(20))
    expect(never.lastPaid).toBeNull()
    expect(potFill(new LiveMarket(never, 0))).toMatchObject({ rolled: 20, orMore: false })
  })
})

describe('practice rounds in the snapshot', () => {
  it('shows who would have been paid, and never as winners', async () => {
    const s = await store()
    const winner = { wallet: 'A', place: 1, sol: 0.4, tokens: 0, drawdownPct: -50 }
    await s.insertRound({
      round: 1, status: 'paused', endsAt: START + 15 * MIN, at: START + 16 * MIN, lockId: 'x', lockedAt: 0, attempts: 1, potBefore: 1, price: 0.00001,
      split: splitPot(1, 0), winners: [], practice: { winners: [winner], split: splitPot(1, 1) }, receipt: 'sha', tx: null, error: null,
    })
    const [r] = (await buildSnapshot(s, input(START + 17 * MIN))).results
    expect(r).toMatchObject({ status: 'paused', winners: [], sig: null, practice: { winners: [winner] }, receipt: 'sha' })
    expect(r.split.carry).toBe(1)
    const failed = toResult({ ...(await s.round(1))!, status: 'failed', practice: null, winners: [winner], split: splitPot(1, 1) })
    expect(failed).toMatchObject({ winners: [], split: { carry: 1 } })
    expect(failed).not.toHaveProperty('practice')
  })
})

describe('fresh buys in the snapshot', () => {
  // F bought 1M tokens at 5e-6 (half the price) an hour ago, then 2M more at 1.5e-4 (15x the price) a minute before the snapshot.
  const fresh: StoredHolder = {
    ...holder('F', 5.123456789),
    balance: 3_000_000,
    bought: 3_000_000,
    spent: 305.123456789,
    recent: [
      { at: START - 60 * MIN, tokens: 1_000_000, sol: 5.123456789, cap: 5.123456789 / 1_000_000 },
      { at: START + 4 * MIN, tokens: 2_000_000, sol: 300 },
    ],
  }

  it('sends only buys still too new to count, and only for holders that have them', async () => {
    const s = await store()
    await s.saveHolders([fresh])
    const snap = await buildSnapshot(s, input(START + 5 * MIN))
    const f = snap.holders.find(h => h.wallet === 'F')!
    expect(f.recent).toEqual([{ at: START + 4 * MIN, tokens: 2_000_000, sol: 300 }])
    expect(f.spent).toBe(305.123456789)
    expect(snap.holders.find(h => h.wallet === 'A')).not.toHaveProperty('recent')
  })

  it('sends what each wallet was paid, so the browser judges the loss left as the server does', async () => {
    const s = await store()
    await s.recordWins([{ wallet: 'A', sol: 0.123456789 }], 1)
    const now = START + 40 * MIN
    const snap = await buildSnapshot(s, input(now))
    const a = snap.holders.find(h => h.wallet === 'A')!
    expect(a.paidSol).toBe(0.123456789)
    expect(snap.holders.find(h => h.wallet === 'B')).not.toHaveProperty('paidSol')
    const ctx = { price: snap.closePrice, pot: snap.pot, now, round: 3 }
    const server = rank((await s.holders()).filter(h => h.wallet !== 'PAYER'), ctx, RULES).find(r => r.holder.wallet === 'A')!.verdict
    const browser = rank(snap.holders, ctx, RULES).find(r => r.holder.wallet === 'A')!.verdict
    expect(browser.lossSol).toBeCloseTo(server.lossSol, 12)
    expect(browser.countedLossSol - browser.lossSol).toBeCloseTo(Math.min(0.123456789, browser.countedLossSol), 12)
  })

  it('folds the cut of matured lots into capCutSol for the browser', async () => {
    const s = await store()
    // G paid 3e-5 for its lot, capped at 2e-5: 10 SOL of the 30 doesn't count.
    await s.saveHolders([{ ...holder('G', 30), recent: [{ at: START - 60 * MIN, tokens: 1_000_000, sol: 30, cap: 0.00002 }], capCutSol: 1 }])
    const snap = await buildSnapshot(s, input(START + 5 * MIN))
    const g = snap.holders.find(h => h.wallet === 'G')!
    expect(g).not.toHaveProperty('recent')
    expect(g.capCutSol).toBeCloseTo(11, 9)
    expect(g.spent).toBe(30)
  })

  it('gives the browser the same verdicts as the server, before and after the fresh buy matures', async () => {
    const s = await store()
    await s.saveHolders([fresh])
    const seen: { entry: number | null; blocker: string | null }[] = []
    for (const now of [START + 5 * MIN, START + 19 * MIN + 30_000]) {
      const snap = await buildSnapshot(s, input(now))
      const ctx = { price: snap.closePrice, pot: snap.pot, now, round: new LiveMarket(snap, now - Date.now()).round }
      const server = rank((await s.holders()).filter(h => h.wallet !== 'PAYER'), ctx, RULES)
      const f = (rows: typeof server) => rows.find(r => r.holder.wallet === 'F')!.verdict
      // What the browser has: the snapshot's holders, ranked at the snapshot's close price.
      const browser = f(rank(snap.holders, ctx, RULES))
      expect(browser.entry).toBeCloseTo(f(server).entry!, 12)
      expect(browser.lossSol).toBeCloseTo(f(server).lossSol, 6)
      expect(browser.eligible).toBe(f(server).eligible)
      seen.push({ entry: browser.entry, blocker: browser.blocker })
    }
    // While the 2M are fresh, F's average is its first buy, so it is in profit; once they count, it qualifies.
    expect(seen[0].entry).toBeCloseTo(5.123456789 / 1_000_000, 12)
    expect(seen[0].blocker).toBe('In profit')
    expect(seen[1].entry).toBeCloseTo(305.123456789 / 3_000_000, 12)
    expect(seen[1].blocker).toBeNull()
  })
})

describe('LiveMarket', () => {
  it('runs the countdown on the server clock and ranks with the shared engine', async () => {
    const snap = await buildSnapshot(await store(), input(START + 5 * MIN))
    // This browser's clock is 40 seconds behind the server's.
    const offset = START + 5 * MIN - Date.now()
    const m = new LiveMarket(snap, offset)
    expect(m.round).toBe(1)
    expect(Math.round(m.msLeft / 1000)).toBe(10 * 60)
    expect(m.ranked().map(r => r.holder.wallet)).toEqual(['A', 'B'])
    // The payout wallet holds tokens but is not counted as a holder.
    expect(m.holderCount).toBe(2)
  })
})

describe('LiveUniverse polling', () => {
  afterEach(() => vi.useRealTimers())

  /** The wait before the next request, with the browser at `at` on the server's clock. */
  async function delayAt(at: number, opts: { settled?: boolean; idleFor?: number } = {}) {
    vi.useFakeTimers()
    vi.setSystemTime(at - (opts.idleFor ?? 0))
    const u = new LiveUniverse() as unknown as { market: LiveMarket; nextDelay(): number }
    vi.setSystemTime(at)
    const s = await store()
    if (opts.settled) await s.setMeta({ lastSettledRound: 1 })
    const snap = await buildSnapshot(s, input(at))
    if (opts.settled) snap.results = [{ round: 1, at, potBefore: 0, split: snap.results[0]?.split ?? { payout: 0, burn: 0, platform: 0, winners: [], carry: 0 }, winners: [], status: 'rollover', sig: null }]
    u.market = new LiveMarket(snap, 0)
    return u.nextDelay()
  }

  it('asks every 15 seconds mid-round, and once a minute when nobody is using the page', async () => {
    const mid = START + 5 * MIN
    expect(await delayAt(mid)).toBeGreaterThanOrEqual(15_000)
    expect(await delayAt(mid)).toBeLessThan(15_700)
    expect(await delayAt(mid, { idleFor: 4 * MIN })).toBeGreaterThanOrEqual(60_000)
  })

  it('draws once a second, however often it looks at the clock', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(START + 5 * MIN)
    vi.stubGlobal('fetch', () => new Promise(() => {}))
    const u = new LiveUniverse() as unknown as { market: LiveMarket; subscribe(l: () => void): () => void }
    u.market = new LiveMarket(await buildSnapshot(await store(), input(START + 5 * MIN)), 0)
    let drawn = 0
    const stop = u.subscribe(() => drawn++)
    vi.advanceTimersByTime(250)
    drawn = 0
    vi.advanceTimersByTime(3_000)
    stop()
    vi.unstubAllGlobals()
    expect(drawn).toBe(3)
  })

  it('wakes just after 0:00 and watches closely only until the payout shows', async () => {
    expect(Math.round((await delayAt(START + 15 * MIN - 5_000)) / 1000)).toBe(7)
    expect(await delayAt(START + 15 * MIN + 3_000)).toBe(1_500)
    expect(await delayAt(START + 15 * MIN + 3_000, { settled: true })).toBeGreaterThanOrEqual(15_000)
    expect(await delayAt(START + 15 * MIN + 2 * MIN)).toBeGreaterThanOrEqual(15_000)
  })
})
