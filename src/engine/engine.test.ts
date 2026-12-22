import { describe, expect, it } from 'vitest'
import { foldWallet } from '@/live/fold'
import type { LedgerEvent } from '@/live/parse'
import { LOT_MS, RECENT_WINDOW_MS, applyReward, applyTrade, applyTransfer, matureHolder, newHolder } from './ledger'
import { DEFAULT_RULES, PERMANENT_FAILS, judge } from './rules'
import { rank, winners } from './ranking'
import { sharesFor, wickRules } from './listing'
import { splitFees, splitPot } from './payout'
import { closeWindow, twap, type PricePoint } from './price'
import type { Holder, RoundContext, Trade } from './types'

const MIN = 60_000
const T0 = 1_800_000_000_000
const buy = (wallet: string, tokens: number, sol: number, at = T0): Trade => ({ id: `${wallet}-${at}`, wallet, side: 'buy', tokens, sol, at, venue: 'curve' })
const ctx = (over: Partial<RoundContext> = {}): RoundContext => ({ price: 0.0000005, pot: 1, now: T0 + 30 * MIN, round: 5, ...over })
const holder = (wallet: string, tokens: number, sol: number, over: Partial<Holder> = {}) =>
  ({ ...applyTrade(newHolder(wallet), buy(wallet, tokens, sol)), ...over })

describe('ledger', () => {
  it('averages buys into an entry price and keeps the first buy time', () => {
    let h = applyTrade(newHolder('a'), buy('a', 1_000_000, 1, T0))
    h = applyTrade(h, buy('a', 1_000_000, 0.5, T0 + MIN))
    expect(h.spent / h.bought).toBeCloseTo(0.75 / 1_000_000)
    expect(h.firstBuyAt).toBe(T0)
  })

  it('marks any sale, however small', () => {
    const h = applyTrade(holder('a', 1_000_000, 1), { ...buy('a', 1, 0), side: 'sell' })
    expect(h.sold).toBe(true)
    expect(h.balance).toBe(999_999)
  })

  it('a transfer puts the sender out and gives the receiver no cost basis', () => {
    const [from, to] = applyTransfer(holder('a', 1_000_000, 1), newHolder('b'), 400_000)
    expect(from).toMatchObject({ movedOut: true, balance: 600_000 })
    expect(to).toMatchObject({ gotTransfer: true, balance: 400_000, bought: 0 })
  })

  it('a payout raises the balance without touching cost basis', () => {
    const h = applyReward(holder('a', 1_000_000, 1), 50_000, 4)
    expect(h).toMatchObject({ balance: 1_050_000, bought: 1_000_000, spent: 1, lastWinRound: 4, paidSol: 0 })
  })

  it('adds up the SOL a wallet is paid over its life', () => {
    const h = applyReward(applyReward(holder('a', 1_000_000, 1), 0, 4, 0.2), 0, 6, 0.15)
    expect(h).toMatchObject({ lastWinRound: 6, balance: 1_000_000, spent: 1 })
    expect(h.paidSol).toBeCloseTo(0.35)
    // Holders stored before paidSol existed count as never paid.
    const { paidSol, ...old } = holder('b', 1_000_000, 1)
    void paidSol
    expect(applyReward(old, 0, 2, 0.1).paidSol).toBeCloseTo(0.1)
  })
})

describe('rules', () => {
  // Entry 1e-6 SOL/token, price 5e-7: down 50%, losing 0.5 SOL on 1M tokens.
  const underwater = holder('a', 1_000_000, 1)

  it('pays an underwater holder who meets every rule', () => {
    const v = judge(underwater, ctx())
    expect(v.eligible).toBe(true)
    expect(v.drawdownPct).toBeCloseTo(-50)
    expect(v.lossSol).toBeCloseTo(0.5)
    expect(v.checks.every(c => c.ok)).toBe(true)
  })

  it('counts only bought tokens toward the loss, so tokens sent in cannot inflate it', () => {
    // Bought 1M tokens for 1 SOL, then was sent 9M more: the loss stays 0.5 SOL, not 5.
    const padded = { ...underwater, balance: 10_000_000, gotTransfer: true }
    expect(judge(padded, ctx()).lossSol).toBeCloseTo(0.5)
    // 4% down is 0.04 SOL on the 1M it bought: too small, though the padded balance would make it 0.4.
    expect(judge(padded, ctx({ price: 0.00000096 })).blocker).toBe('Loss too small')
  })

  it('treats only a sale or a send as permanent', () => {
    expect([...PERMANENT_FAILS].sort()).toEqual(['neverMoved', 'neverSold'])
    const noBuys = judge({ ...newHolder('b'), balance: 50_000, gotTransfer: true }, ctx())
    expect(noBuys.checks.find(c => c.id === 'bought')?.ok).toBe(false)
  })

  it('names the first rule that fails, in fixing order', () => {
    expect(judge({ ...underwater, sold: true }, ctx()).blocker).toBe('Sold')
    expect(judge({ ...underwater, movedOut: true }, ctx()).blocker).toBe('Moved tokens out')
    expect(judge(underwater, ctx({ now: T0 + 4 * MIN })).blocker).toBe('11 min to go')
    expect(judge(underwater, ctx({ price: 0.000002 })).blocker).toBe('In profit')
    expect(judge(underwater, ctx({ price: 0.00000096 })).blocker).toBe('Loss too small')
    expect(judge({ ...underwater, lastWinRound: 4 }, ctx()).blocker).toBe('Won last round')
  })

  it('needs a loss of 0.05 SOL whatever the pot, and says so', () => {
    const v = judge(underwater, ctx({ pot: 1_000 }))
    expect(v.eligible).toBe(true)
    expect(v.checks.find(c => c.id === 'lossSize')).toMatchObject({
      rule: 'Down at least 0.05 SOL, after what it was already paid',
      status: 'Down 0.500 SOL, needs 0.050 SOL',
    })
    expect(v.checks.find(c => c.id === 'inLoss')).toMatchObject({ rule: 'Price is below your counted average buy', status: 'Down 50.0%' })
    expect(v.checks.map(c => c.id)).toEqual(['bought', 'neverSold', 'neverMoved', 'balance', 'held', 'inLoss', 'lossSize', 'cooldown'])
  })

  it('lets last round’s winner back in the round after', () => {
    expect(judge({ ...underwater, lastWinRound: 3 }, ctx()).eligible).toBe(true)
  })

  it('does not count gifted tokens as a buy', () => {
    const [, gifted] = applyTransfer(holder('a', 1_000_000, 1), newHolder('b'), 500_000)
    expect(judge(gifted, ctx()).blocker).toBe('No market buy')
  })
})

describe('lifetime loss cap', () => {
  // Down 0.5 SOL on 1M tokens bought at 1e-6, at 5e-7.
  const underwater = holder('a', 1_000_000, 1)

  it('counts only the loss not yet paid, and says what was paid', () => {
    const v = judge({ ...underwater, paidSol: 0.2 }, ctx())
    expect(v.countedLossSol).toBeCloseTo(0.5)
    expect(v.lossSol).toBeCloseTo(0.3)
    expect(v.eligible).toBe(true)
    expect(v.checks.find(c => c.id === 'lossSize')?.status).toBe('Down 0.500 SOL (0.200 already paid), needs 0.050 SOL')
    expect(judge(underwater, ctx()).lossSol).toBeCloseTo(0.5)
  })

  it('stops paying a wallet once it has been paid what it is down', () => {
    const v = judge({ ...underwater, paidSol: 0.47 }, ctx())
    expect(v.lossSol).toBeCloseTo(0.03)
    expect(v.eligible).toBe(false)
    expect(v.blocker).toBe('Loss already paid')
    expect(judge({ ...underwater, paidSol: 0.9 }, ctx()).lossSol).toBe(0)
    // In profit, with payouts behind it: it has to fall past them before it counts again.
    const up = judge({ ...underwater, paidSol: 0.2 }, ctx({ price: 0.0000011 }))
    expect(up.blocker).toBe('In profit')
    expect(up.checks.find(c => c.id === 'lossSize')?.status).toBe('Needs to be down 0.250 SOL (0.200 already paid)')
    // A small loss with nothing paid is still just too small.
    expect(judge(underwater, ctx({ price: 0.00000096 })).blocker).toBe('Loss too small')
  })

  it('caps the payout at the remaining loss, so rotating wins can\'t drain the pot', () => {
    // A deep wallet wins every second round from a pot that refills to 5 SOL. Without the lifetime
    // cap it would take up to its 0.5 SOL loss each time; with it, 0.5 SOL in all.
    let h: Holder = underwater
    let total = 0
    for (let round = 2; round <= 20; round += 2) {
      const row = rank([h], ctx({ round, pot: 5 }))[0]
      if (!row.verdict.eligible) break
      const pay = splitPot(5, 1, DEFAULT_RULES, [row.verdict.lossSol]).winners[0]
      h = applyReward(h, 0, round, pay)
      total += pay
    }
    expect(total).toBeCloseTo(0.5)
    expect(h.paidSol).toBeCloseTo(0.5)
    expect(judge(h, ctx({ round: 30 })).eligible).toBe(false)
  })

  it('still ranks by drawdown, a paid wallet included, and breaks ties on the loss left', () => {
    const paid = { ...holder('paid', 1_000_000, 2), paidSol: 1 }
    const fresh = holder('fresh', 1_000_000, 1)
    const twin = holder('twin', 2_000_000, 2)
    const rows = rank([fresh, paid, twin], ctx())
    // paid: -75% with 0.5 SOL left; twin and fresh: -50%, twin with 1 SOL left and fresh with 0.5.
    expect(rows.map(r => r.holder.wallet)).toEqual(['paid', 'twin', 'fresh'])
    expect(rows[0].verdict.lossSol).toBeCloseTo(0.5)
  })
})

describe('matured buys', () => {
  // Prices here are SOL per token, so 1,000 tokens at 1.0 cost 1,000 SOL.
  const NOW = T0 + 30 * MIN
  const dust = applyTrade(newHolder('s'), buy('s', 1_000, 1_000, T0))
  const sniped = applyTrade(dust, buy('s', 1_000_000, 2_000_000, NOW - MIN))
  const at = (now: number) => ctx({ price: 1.5, pot: 1, now })

  it('ignores a big buy made just before 0:00 until it has been held 15 minutes', () => {
    // The whole bag averages ~2.0 and would be down 25%. Only the 1,000 matured tokens count: bought at 1.0, now up 50%.
    const v = judge(sniped, at(NOW))
    expect(v.checks.find(c => c.id === 'held')?.ok).toBe(true)
    expect(v.entry).toBeCloseTo(1)
    expect(v.drawdownPct).toBeCloseTo(50)
    expect(v.lossSol).toBe(0)
    expect(v.eligible).toBe(false)
    expect(v.blocker).toBe('In profit')

    // Exactly 15 minutes after the big buy, both lots count.
    const later = judge(sniped, at(NOW - MIN + 15 * MIN))
    expect(later.entry).toBeCloseTo(2_001_000 / 1_001_000)
    expect(later.lossSol).toBeCloseTo(2_001_000 - 1.5 * 1_001_000)
    expect(later.eligible).toBe(true)
  })

  it('names the newer-buy rule on the hold check', () => {
    expect(judge(sniped, at(NOW)).checks.find(c => c.id === 'held')?.rule).toBe('Held 15 min since first buy (newer buys count after 15 min)')
  })

  it('has no average buy when every buy is fresh, without dividing by zero', () => {
    // Can't happen with pruning, but an old first-buy time with only fresh lots must still be safe.
    const v = judge({ ...sniped, bought: 1_000_000, spent: 2_000_000, firstBuyAt: T0, recent: sniped.recent!.slice(1) }, at(NOW))
    expect(v.entry).toBeNull()
    expect(v.drawdownPct).toBeNull()
    expect(v.lossSol).toBe(0)
    expect(v.checks.find(c => c.id === 'inLoss')).toMatchObject({ ok: false, status: 'No average buy yet' })
  })

  it('a buy after 0:00 does not change the verdict at 0:00', () => {
    const underwater = holder('u', 1_000_000, 1)
    // Five seconds after 0:00, at 20x the price: the whole-bag average would jump tenfold.
    const late = applyTrade(underwater, buy('u', 50_000_000, 500, ctx().now + 5_000))
    const pick = (h: Holder) => {
      const v = judge(h, ctx())
      return { eligible: v.eligible, blocker: v.blocker, entry: v.entry, drawdownPct: v.drawdownPct, lossSol: v.lossSol }
    }
    expect(pick(late)).toEqual(pick(underwater))
    expect(pick(late).eligible).toBe(true)
  })

  it('treats a holder stored without `recent` as fully matured', () => {
    const { recent, ...old } = sniped
    void recent
    expect(judge(old, at(NOW)).entry).toBeCloseTo(2_001_000 / 1_001_000)
  })

  it('drops only lots the rules would count anyway, even when a round settles late', () => {
    expect(RECENT_WINDOW_MS).toBeGreaterThan((DEFAULT_RULES.minHoldMinutes + 10) * MIN)
  })

  it('leaves recent buys alone on a sale, a send or a payout', () => {
    const r = sniped.recent
    expect(applyTrade(sniped, { ...buy('s', 1, 0), side: 'sell' }).recent).toEqual(r)
    expect(applyTransfer(sniped, newHolder('t'), 10)[0].recent).toEqual(r)
    expect(applyReward(sniped, 10, 3).recent).toEqual(r)
  })
})

describe('TWAP', () => {
  const P = (m: number, price: number): PricePoint => ({ at: T0 + m * MIN, price })

  it('weighs each price by how long it lasted, carrying in the price from before the window', () => {
    const points = [P(-5, 1), P(2, 3), P(3, 2)]
    // [0, 10]: 1 for 2 min, 3 for 1 min, 2 for 7 min.
    expect(twap(points, T0, T0 + 10 * MIN)).toBeCloseTo((2 + 3 + 14) / 10)
    // No price before the window: only the part after the first trade counts.
    expect(twap([P(2, 3), P(3, 2)], T0, T0 + 10 * MIN)).toBeCloseTo((3 + 14) / 8)
    expect(twap([], T0, T0 + MIN)).toBeNull()
    expect(twap([P(20, 1)], T0, T0 + MIN)).toBeNull()
  })

  it('closes a round at the average of its last 5 minutes: a final-second dump barely moves it, a sustained one does', () => {
    const endsAt = T0 + 15 * MIN
    const steady = [P(-60, 1)]
    const lastSecond = [...steady, { at: endsAt - 1_000, price: 0.5 }]
    const lastFive = [...steady, { at: endsAt - 5 * MIN, price: 0.5 }]
    expect(closeWindow(endsAt)).toEqual([endsAt - 5 * MIN, endsAt])
    expect(twap(lastSecond, ...closeWindow(endsAt))).toBeGreaterThan(0.998)
    expect(twap(lastFive, ...closeWindow(endsAt))).toBeCloseTo(0.5)
  })
})

describe('counted price', () => {
  // Prices in SOL per token. A sacrifice wallet buys 1M tokens at a 3x spike its own bundle made.
  const honest = applyTrade(newHolder('honest'), buy('honest', 1_000_000, 1, T0))
  const sacrifice = applyTrade(newHolder('sacrifice'), buy('sacrifice', 1_000_000, 3, T0 + 20 * MIN))
  const P = (m: number, price: number): PricePoint => ({ at: T0 + m * MIN, price: price / 1_000_000 })
  /** Judged at `now` after the lots are matured from `points`, at the TWAP close. */
  const line = (points: PricePoint[], now: number, holders: Holder[]) => {
    const twapOf = (from: number, to: number) => twap(points, from, to)
    const matured = holders.map(h => matureHolder(h, now, twapOf))
    return rank(matured, { price: twap(points, ...closeWindow(now))!, pot: 5, now, round: 9, twap: twapOf })
  }

  it('counts a spike that was dumped within a minute at about the price that lasted', () => {
    // 1.0 for an hour (the honest wallet bought there), the spike at minute 20, dumped to 0.8 thirty seconds later.
    const dumped = [P(-60, 1), P(20, 3), P(20.5, 0.8)]
    const rows = line(dumped, T0 + 40 * MIN, [honest, sacrifice])
    const s = rows.find(r => r.holder.wallet === 'sacrifice')!
    // Counted at (0.5 min x 3 + 14.5 min x 0.8) / 15, not the 3 it paid: down 8%, not 73%.
    expect(s.verdict.entry! * 1e6).toBeCloseTo((0.5 * 3 + 14.5 * 0.8) / 15)
    expect(s.verdict.entry! * 1e6).toBeLessThan(0.8 * 1.1)
    expect(s.verdict.paidEntry! * 1e6).toBeCloseTo(3)
    expect(s.verdict.drawdownPct).toBeGreaterThan(-10)
    expect(s.verdict.checks.find(c => c.id === 'inLoss')?.status).toBe('Down 8.4% · counted avg 71% under paid')
    expect(rows.map(r => r.holder.wallet)).toEqual(['honest', 'sacrifice'])
    expect(rows[0].verdict.drawdownPct).toBeCloseTo(-20)

    // Before this rule the spike counted at what it paid, and took first place.
    const old = rank([honest, sacrifice], { price: 0.8e-6, pot: 5, now: T0 + 40 * MIN, round: 9 })
    expect(old[0].holder.wallet).toBe('sacrifice')
    expect(old[0].verdict.drawdownPct).toBeCloseTo(-73.3, 1)
  })

  it('a pump held for the full 15 minutes still counts, but is paid no more than its counted loss', () => {
    const small = applyTrade(newHolder('sacrifice'), buy('sacrifice', 100_000, 0.3, T0 + 20 * MIN))
    const held = [P(-60, 1), P(20, 3), P(35, 0.8)]
    const rows = line(held, T0 + 45 * MIN, [honest, small])
    expect(rows[0].holder.wallet).toBe('sacrifice')
    expect(rows[0].verdict.eligible).toBe(true)
    expect(rows[0].verdict.lossSol).toBeCloseTo(0.22)
    const top = winners(rows)
    const split = splitPot(5, top.length, DEFAULT_RULES, top.map(r => r.verdict.lossSol))
    expect(split.winners[0]).toBeCloseTo(0.22)
    expect(split.winners[1]).toBeCloseTo(0.2)
  })

  it('counts an uncapped matured lot from ctx.twap, or at its price without one', () => {
    const dumped = [P(-60, 1), P(20, 3), P(20.5, 0.8)]
    const now = T0 + 40 * MIN
    const twapOf = (from: number, to: number) => twap(dumped, from, to)
    expect(judge(sacrifice, { price: 0.8e-6, pot: 5, now, round: 9, twap: twapOf }).entry! * 1e6).toBeCloseTo((0.5 * 3 + 14.5 * 0.8) / 15)
    expect(judge(sacrifice, { price: 0.8e-6, pot: 5, now, round: 9 }).entry! * 1e6).toBeCloseTo(3)
  })

  it('never caps a lot above what it paid', () => {
    const pumped = [P(-60, 1), P(0.5, 2)]
    const h = matureHolder(honest, T0 + 20 * MIN, (f, t) => twap(pumped, f, t))
    expect(h.recent![0].cap! * 1e6).toBeGreaterThan(1.9)
    expect(judge(h, ctx({ price: 0.5e-6, now: T0 + 20 * MIN })).entry! * 1e6).toBeCloseTo(1)
  })
})

describe('lots', () => {
  /** Every window averages 1e-6, half of what these lots paid. */
  const steady = () => 0.000001

  it('never drops an uncapped lot, and drops capped ones an hour behind the newest into capCutSol', () => {
    let h = newHolder('p')
    for (let i = 0; i <= 120; i++) h = applyTrade(h, buy('p', 1_000, 0.002, T0 + i * 5 * MIN))
    // No caps yet: every lot stays, and every one counts at what it paid.
    expect(h.recent).toHaveLength(121)
    const now = T0 + 620 * MIN
    expect(judge(h, ctx({ now })).entry).toBeCloseTo(0.000002)
    // Capped at half what they paid: an hour of lots stays, the rest is folded into capCutSol.
    h = matureHolder(h, now, steady)
    expect(h.recent!.length).toBeLessThanOrEqual(13)
    expect(h.recent!.every(l => l.cap != null)).toBe(true)
    expect(h.capCutSol).toBeCloseTo((121 - h.recent!.length) * 0.001)
    const v = judge(h, ctx({ now }))
    expect(v.entry).toBeCloseTo(0.000001)
    expect(v.paidEntry).toBeCloseTo(0.000002)
  })

  it('keeps a wallet that buys 300 times an hour to one lot a minute', () => {
    let h = newHolder('bot')
    for (let i = 0; i < 900; i++) {
      const at = T0 + i * 12_000
      if (at % MIN === 0) h = matureHolder(h, at, steady)
      h = applyTrade(h, buy('bot', 1_000, 0.001, at))
    }
    // Three hours of buys: at most an hour of lots, one per minute.
    expect(h.recent!.length).toBeLessThanOrEqual(61)
    expect(new Set(h.recent!.map(l => Math.floor(l.at / LOT_MS))).size).toBe(h.recent!.length)
    expect(h.bought).toBe(900_000)
  })

  it('foldWallet (with caps on its events) and applyTrade plus maturation agree', () => {
    const points: PricePoint[] = [0, 10, 25, 40, 70, 100, 130, 150].map((m, i) => ({ at: T0 + m * MIN, price: (i % 2 ? 0.8 : 1.3) / 1_000_000 }))
    const twapOf = (from: number, to: number) => twap(points, from, to)
    const hold = DEFAULT_RULES.minHoldMinutes * MIN
    // Two buys share minute 20; the newest buy is at 140, so lots at or before 80 can go.
    const times = [0, 20.1, 20.7, 50, 61, 80, 81, 130, 140].map(m => T0 + m * MIN)
    const end = T0 + 160 * MIN

    let h = newHolder('f')
    for (const [i, at] of times.entries()) {
      h = matureHolder(h, at, twapOf)
      h = applyTrade(h, buy('f', 1_000 * (i + 1), 0.001 * (i + 1), at))
    }
    h = matureHolder(h, end, twapOf)

    // Live: each buy event carries its lot's cap, as live/mature.ts stores it.
    const lotAt = new Map<number, number>()
    for (const at of times) lotAt.set(Math.floor(at / LOT_MS), Math.max(lotAt.get(Math.floor(at / LOT_MS)) ?? 0, at))
    const events: LedgerEvent[] = times.map((at, i) => {
      const last = lotAt.get(Math.floor(at / LOT_MS))!
      const cap = last + hold <= end ? twapOf(last, last + hold)! : undefined
      return { id: `f${i}:0`, sig: `f${i}`, slot: i + 1, ix: 0, at, wallet: 'f', kind: 'buy', tokens: 1_000 * (i + 1), sol: 0.001 * (i + 1), venue: 'curve', pre: null, post: null, ...(cap != null ? { cap } : {}) }
    })
    const folded = foldWallet('f', [...events].reverse())

    expect(folded.recent).toEqual(h.recent)
    expect(folded.recent!.map(l => (l.at - T0) / MIN)).toEqual([81, 130, 140])
    expect(folded.capCutSol).toBeCloseTo(h.capCutSol!, 12)
    expect(folded).toMatchObject({ bought: h.bought, firstBuyAt: h.firstBuyAt })
    const c = ctx({ now: end, price: 0.5e-6 })
    expect(judge(folded, c).entry).toBeCloseTo(judge(h, c).entry!, 15)
  })
})

describe('ranking', () => {
  it('puts the deepest eligible drawdown first, then the ineligible', () => {
    const rows = rank(
      [
        holder('shallow', 1_000_000, 0.7),
        holder('deep', 1_000_000, 2),
        holder('deepest-but-sold', 1_000_000, 5, { sold: true }),
        holder('mid', 1_000_000, 1),
      ],
      ctx(),
    )
    expect(rows.map(r => r.holder.wallet)).toEqual(['deep', 'mid', 'shallow', 'deepest-but-sold'])
    expect(rows.map(r => r.place)).toEqual([1, 2, 3, null])
    expect(winners(rows).map(r => r.holder.wallet)).toEqual(['deep', 'mid', 'shallow'])
  })
})

describe('pot split capped at counted losses', () => {
  it('pays a winner no more than its counted loss, keeps the rest in the pot, and scales the burn and platform shares', () => {
    const s = splitPot(5, 1, DEFAULT_RULES, [0.3])
    expect(s.winners).toEqual([0.3])
    expect(s.burn).toBeCloseTo((0.3 * 8) / 88)
    expect(s.platform).toBeCloseTo((0.3 * 4) / 88)
    expect(s.payout).toBeCloseTo(0.3 / 0.88)
    expect(s.carry).toBeCloseTo(5 - 0.3 / 0.88)
    expect(s.payout + s.carry).toBeCloseTo(5)

    // Only the place whose loss binds is cut.
    const three = splitPot(5, 3, DEFAULT_RULES, [0.3, 100, 100])
    const full = splitPot(5, 3)
    expect(three.winners).toEqual([0.3, full.winners[1], full.winners[2]])
    expect(three.burn + three.platform + three.winners.reduce((a, b) => a + b) + three.carry).toBeCloseTo(5)
  })

  it('is exactly today\'s split when no cap binds', () => {
    expect(splitPot(5, 3, DEFAULT_RULES, [100, 100, 100])).toEqual(splitPot(5, 3))
    expect(splitPot(0.45, 2, DEFAULT_RULES, [Number.POSITIVE_INFINITY, 1])).toEqual(splitPot(0.45, 2))
    expect(splitPot(5, 0, DEFAULT_RULES, [])).toEqual(splitPot(5, 0))
  })
})

describe('pot split', () => {
  it('pays 60/25/15 of the winners’ cut and keeps the reserve', () => {
    const s = splitPot(10, 3)
    const gross = 10 * 0.99
    expect(s.winners[0]).toBeCloseTo(gross * 0.88 * 0.6)
    expect(s.winners[1]).toBeCloseTo(gross * 0.88 * 0.25)
    expect(s.winners[2]).toBeCloseTo(gross * 0.88 * 0.15)
    expect(s.burn + s.platform + s.winners.reduce((a, b) => a + b) + s.carry).toBeCloseTo(10)
    expect(s.carry).toBeCloseTo(0.1)
  })

  it('leaves unclaimed places in the pot', () => {
    const s = splitPot(10, 1)
    expect(s.winners).toHaveLength(1)
    expect(s.carry).toBeCloseTo(10 - 9.9 * 0.6)
  })

  it('pays nothing with no winners', () => {
    expect(splitPot(10, 0)).toMatchObject({ payout: 0, carry: 10 })
  })

  it('takes $WICK’s fee burn off every fee before the pot gets it, and nothing on other listings', () => {
    const wick = wickRules()
    expect(splitFees(2, wick)).toEqual({ pot: 1.7, burn: 0.3 })
    expect(splitFees(2, DEFAULT_RULES)).toEqual({ pot: 2, burn: 0 })
    expect(splitFees(0, wick)).toEqual({ pot: 0, burn: 0 })
    // A misread balance can't take SOL back out of the pot.
    expect(splitFees(-1, wick)).toEqual({ pot: 0, burn: 0 })
  })

  it('keeps its defaults: of every payout 8% burns $WICK and 4% is the platform’s, 15% of $WICK’s own fees burn it, and its pot pays ten from 0.25 SOL', () => {
    expect(DEFAULT_RULES).toMatchObject({ roundMinutes: 15, minHoldMinutes: 15, minLossSol: 0.05, closeWindowMinutes: 5, burnPct: 8, platformPct: 4, feeBurnPct: 0, minPotSol: 0 })
    expect(wickRules()).toEqual({ ...DEFAULT_RULES, feeBurnPct: 15, minPotSol: 0.25, shares: sharesFor(10, 'top') })
    expect(DEFAULT_RULES).not.toHaveProperty('minLossPctOfPot')
  })
})

describe('the price a wallet qualifies at', () => {
  const MINUTE = 60_000
  const then = 1_000 * MINUTE
  const base: Holder = { ...newHolder('Q'), balance: 1e6, bought: 1e6, spent: 0.2, firstBuyAt: then - 60 * MINUTE }
  const at = (h: Holder, price: number) => judge(h, { price, pot: 1, now: then, round: 5 }, DEFAULT_RULES)

  it('is the exact edge the rules judge by, whatever the wallet did', () => {
    const cases: Partial<Holder>[] = [
      {},
      { paidSol: 0.06 },
      { balance: 1.5e6 },
      { recent: [{ at: then - 5 * MINUTE, tokens: 4e5, sol: 0.09 }] },
      { recent: [{ at: then - 40 * MINUTE, tokens: 5e5, sol: 0.12, cap: 1.9e-7 }] },
    ]
    for (const over of cases) {
      const h = { ...base, ...over }
      const edge = at(h, 1e-6).qualifyAt!
      expect(edge).toBeGreaterThan(0)
      expect(at(h, 1e-9).qualifyAt).toBe(edge)
      expect(at(h, edge * 0.9999).eligible).toBe(true)
      expect(at(h, edge * 1.0001).eligible).toBe(false)
    }
  })
  it('is 0 for buys too small to ever be down enough, and unknown with none counted', () => {
    const small = { ...base, bought: 1e5, balance: 1e5, spent: 0.05 }
    expect(at(small, 1e-6).qualifyAt).toBe(0)
    expect(at(small, 1e-12).eligible).toBe(false)
    expect(at({ ...base, recent: [{ at: then - MINUTE, tokens: 1e6, sol: 0.2 }] }, 1e-6).qualifyAt).toBeNull()
  })
})
