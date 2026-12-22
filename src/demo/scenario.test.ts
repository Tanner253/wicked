import { describe, expect, it } from 'vitest'
import { DEFAULT_RULES } from '@/engine/rules'
import { BUY_AT, CASES, END, PRICES, QUALIFIES_AT, countedAt, positionAt, priceAt } from './scenario'

const byId = (id: string) => CASES.find(c => c.id === id)!
const drawdown = (id: string, t: number) => {
  const pos = positionAt(byId(id), t)
  return (priceAt(t) - pos.avg) / pos.avg
}

/** The captions make claims about the chart; these hold them to it. */
describe('homepage scenario', () => {
  it('buys near the top of the pump', () => {
    const top = Math.max(...PRICES.filter(x => x.t <= 20).map(x => x.p))
    expect(priceAt(BUY_AT)).toBeGreaterThan(top * 0.97)
  })

  it('is about half down when the wallet qualifies, and still down at the first payout', () => {
    expect(drawdown('hold', QUALIFIES_AT)).toBeLessThan(-0.42)
    expect(drawdown('hold', QUALIFIES_AT)).toBeGreaterThan(-0.58)
    expect(drawdown('hold', 30)).toBeLessThan(-0.4)
  })

  it('qualifies before the round it is first paid in, not before round 1', () => {
    expect(QUALIFIES_AT).toBeGreaterThan(DEFAULT_RULES.roundMinutes)
    expect(QUALIFIES_AT).toBeLessThan(2 * DEFAULT_RULES.roundMinutes)
  })

  it('never pays a wallet two rounds running', () => {
    for (const c of CASES) {
      const rounds = c.events.filter(e => e.kind === 'payout').map(e => e.t / DEFAULT_RULES.roundMinutes)
      for (let i = 1; i < rounds.length; i++) expect(rounds[i] - rounds[i - 1]).toBeGreaterThan(1)
    }
  })

  it('stacking pulls the average buy down, so the stacked wallet ranks lower', () => {
    expect(drawdown('stack', 45)).toBeGreaterThan(drawdown('hold', 45))
    expect(positionAt(byId('stack'), 45).avg).toBeLessThan(positionAt(byId('hold'), 45).avg)
  })

  it('ends in profit for the holders, ahead for the stacker, and behind for the seller', () => {
    const [hold, stack, sell] = ['hold', 'stack', 'sell'].map(id => positionAt(byId(id), END))
    expect(hold.net).toBeGreaterThan(0)
    expect(stack.net).toBeGreaterThan(hold.net)
    expect(sell.net).toBeLessThan(hold.net)
    expect(sell.paid).toBeLessThan(hold.paid)
  })

  it('shows rows that add up to the net, in every ending', () => {
    // A stacked payout is in the bag already, as its row says.
    for (const c of CASES.filter(c => c.id !== 'stack')) {
      for (let t = 0; t <= END; t += 0.5) {
        const { bag, paid, sold, putIn, net } = positionAt(c, t)
        expect(bag + paid + sold - putIn).toBeCloseTo(net, 9)
      }
    }
    expect(positionAt(byId('sell'), END).sold).toBeGreaterThan(0)
    expect(positionAt(byId('hold'), END).sold).toBe(0)
  })

  it('only says "in profit" once the price is back over the average buy', () => {
    for (const c of CASES.filter(c => c.id === 'hold' || c.id === 'stack')) {
      const r = c.recoversAt!
      expect(priceAt(r, c.prices)).toBeGreaterThanOrEqual(positionAt(c, r).avg)
      expect(priceAt(r - 0.25, c.prices)).toBeLessThan(positionAt(c, r).avg)
      expect(r).toBeLessThan(END)
    }
  })

  it('shows the case where the price never comes back: still down, but the payouts cut the loss', () => {
    const flat = byId('flat')
    const end = positionAt(flat, END)
    expect(flat.recoversAt).toBeNull()
    expect(end.net).toBeLessThan(0)
    // Without Wicked the loss would be the bag's fall alone; the payouts take back a real share of it,
    // never more than the counted loss (see the lifetime cap below).
    const lossWithout = end.putIn - end.bag
    expect(end.paid / lossWithout).toBeGreaterThan(0.25)
    expect(end.paid / lossWithout).toBeLessThan(0.65)
    expect(end.status[0]).toBe('still down')
    // Same story as Hold up to the turn.
    for (const t of [BUY_AT, 30, 45, 60]) expect(priceAt(t, flat.prices)).toBeCloseTo(priceAt(t), 6)
  })

  it('never pays more than the wallet is still down at that moment', () => {
    for (const c of CASES) {
      for (const e of c.events.filter(e => e.kind === 'payout')) expect(e.sol).toBeLessThanOrEqual(countedAt(c, e.t).lossSol + 1e-12)
    }
  })

  it('over its life, never pays a wallet more than its counted loss at any payout', () => {
    for (const c of CASES) {
      for (const e of c.events.filter(e => e.kind === 'payout')) {
        const k = countedAt(c, e.t)
        const before = c.events.filter(x => x.kind === 'payout' && x.t < e.t).reduce((s, x) => s + x.sol, 0)
        expect(k.paidSol).toBeCloseTo(before, 12)
        expect(k.paidSol + e.sol).toBeLessThanOrEqual(k.countedLossSol + 1e-12)
      }
    }
  })

  it('works each payout out with the engine: its share of the pot, capped at what is still down', () => {
    for (const c of CASES) {
      for (const e of c.events.filter(e => e.kind === 'payout')) {
        expect(e.share).toBeGreaterThan(0)
        expect(e.sol).toBeCloseTo(Math.min(e.share!, countedAt(c, e.t).lossSol), 12)
      }
    }
    // Hold's second payout is cut to the rest of its loss, and says so.
    const hold = byId('hold')
    const [r2, r4] = hold.events.filter(e => e.kind === 'payout')
    expect(r2.sol).toBe(r2.share)
    expect(r4.sol).toBeLessThan(r4.share!)
    const at60 = positionAt(hold, 60).caption
    expect(at60).toContain(`+${r4.sol.toFixed(3)} SOL`)
    expect(at60).toContain('never paid more than it is down')
    // The stacker re-buys exactly what it was paid.
    const stack = byId('stack')
    const pays = stack.events.filter(e => e.kind === 'payout').map(e => e.sol)
    expect(stack.events.filter(e => e.kind === 'stack').map(e => e.sol)).toEqual(pays)
  })

  it('states paid totals from the payouts themselves', () => {
    for (const id of ['hold', 'flat']) {
      const c = byId(id)
      const paid = c.events.filter(e => e.kind === 'payout').reduce((s, e) => s + e.sol, 0)
      expect(positionAt(c, END).caption).toContain(`${paid.toFixed(3)} SOL you were paid`)
    }
  })

  it('counts the top buy at the average price of the 15 minutes after it', () => {
    const hold = byId('hold')
    expect(countedAt(hold, QUALIFIES_AT).avg).toBeCloseTo(0.72, 2)
    expect(countedAt(hold, QUALIFIES_AT - 0.25).avg).toBe(0)
    // Down about 30% at the first payout as counted, though half the money is gone.
    expect(countedAt(hold, 30).drawdownPct).toBeLessThan(-25)
  })

  it('shows the stacked wallet #2 only once the stacked tokens count', () => {
    const stack = byId('stack')
    expect(positionAt(stack, 46).status[0]).toBe('#1 in line')
    expect(positionAt(stack, 46.5).status[0]).toBe('#2 in line')
    // The stacked tokens are bought at 31.5 and count from 46.5, pulling the counted average down.
    expect(countedAt(stack, 46.5).avg).toBeLessThan(countedAt(stack, 46.25).avg)
    expect(countedAt(stack, 46.25).avg).toBeCloseTo(countedAt(byId('hold'), 46.25).avg, 9)
  })

  it('never claims a payout covers more than it does', () => {
    const flat = positionAt(byId('flat'), END)
    const pct = Math.round((flat.paid / (flat.putIn - flat.bag)) * 100)
    expect(flat.caption).toContain(`${pct}%`)
  })
})
