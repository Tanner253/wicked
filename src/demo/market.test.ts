import { describe, expect, it } from 'vitest'
import { DemoMarket, type PersonaKey } from './market'
import { DEMO_TOKENS, rulesOf } from './tokens'
import type { Rules } from '@/engine/rules'

const blockerOf = (m: DemoMarket, persona: PersonaKey) => {
  const row = m.ranked().find(r => m.wallet(r.holder.wallet)?.persona === persona)
  return row ? (row.verdict.blocker ?? 'eligible') : 'missing'
}

describe('demo market', () => {
  const market = new DemoMarket(7)

  it('arrives with rounds already paid out', () => {
    expect(market.results.length).toBeGreaterThanOrEqual(3)
    expect(market.round).toBe(market.results[0].round + 1)
  })

  it('shows each cast member failing the rule it exists to explain', () => {
    expect(blockerOf(market, 'gifted')).toBe('No market buy')
    expect(blockerOf(market, 'generous')).toBe('Moved tokens out')
    expect(blockerOf(market, 'shrimp')).toBe('Holds too little')
  })

  it('never pays out more than was in the pot', () => {
    for (const r of market.results) {
      const paid = r.split.burn + r.split.platform + r.winners.reduce((s, w) => s + w.sol, 0)
      expect(paid + r.split.carry).toBeCloseTo(r.potBefore, 9)
      expect(r.winners.length).toBeLessThanOrEqual(3)
    }
  })

  it('never pays the same wallet two rounds running', () => {
    const ordered = [...market.results].reverse()
    for (let i = 1; i < ordered.length; i++) {
      const before = new Set(ordered[i - 1].winners.map(w => w.wallet))
      for (const w of ordered[i].winners) expect(before.has(w.wallet)).toBe(false)
    }
  })

  it('is deterministic for a seed', () => {
    const a = new DemoMarket(42)
    const b = new DemoMarket(42)
    expect(a.pot).toBe(b.pot)
    expect(a.results.map(r => r.winners.map(w => w.wallet))).toEqual(b.results.map(r => r.winners.map(w => w.wallet)))
  })

  it('walks a visitor from a fresh buy to the hold clock, and out on a sale', () => {
    const m = new DemoMarket(42)
    m.youBuy(1)
    const you = () => m.ranked().find(r => r.holder.wallet === m.youAddress)!
    expect(you().verdict.checks.find(c => c.id === 'held')?.status).toBe('15 min to go')
    m.youSell()
    expect(you().verdict.blocker).toBe('Sold')
  })

  it('logs a readable story', () => {
    const summary = market.results.map(r => `R${r.round}: pot ${r.potBefore.toFixed(3)} → ${r.winners.map(w => `#${w.place} ${market.wallet(w.wallet)?.persona} ${w.drawdownPct.toFixed(0)}% ${w.sol.toFixed(3)}`).join(', ') || 'rollover'}`)
    console.log(summary.join('\n'), `\nprice x${(market.curve.price / market.startPrice).toFixed(2)}, volume ${market.volumeSol.toFixed(1)} SOL`)
    expect(summary.length).toBeGreaterThan(0)
  })
})

describe('demo market bookkeeping', () => {
  it('ranks once per tick: the same rows until the clock, the price or a holder changes', () => {
    const m = new DemoMarket(11)
    const a = m.ranked()
    expect(m.ranked()).toBe(a)
    // Part of a tick: nothing is simulated yet.
    m.advance(1_000)
    expect(m.ranked()).toBe(a)
    m.youBuy(0.5)
    const b = m.ranked()
    expect(b).not.toBe(a)
    expect(b.some(r => r.holder.wallet === m.youAddress)).toBe(true)
    m.advance(5_000)
    expect(m.ranked()).not.toBe(b)
  })

  it('records what each winner was paid on the wallet itself', () => {
    const m = new DemoMarket(7, undefined, 120)
    const paid = new Map<string, number>()
    for (const r of m.results) for (const w of r.winners) paid.set(w.wallet, (paid.get(w.wallet) ?? 0) + w.sol)
    expect(paid.size).toBeGreaterThan(0)
    for (const [wallet, sol] of paid) expect(m.holders.get(wallet)?.paidSol).toBeCloseTo(sol, 12)
  })
})

const MIN = 60_000

/**
 * Two hours of one listing, from the moment a visitor arrives, sampled once a
 * minute: how many wallets are down more than 10%, how many qualify in each
 * round's last three minutes, which rounds paid, and each round's price path.
 */
function watch(seed: number, ageMinutes: number, rules: Rules) {
  const m = new DemoMarket(seed, rules, ageMinutes)
  const first = m.round
  const deep: number[] = []
  const late = new Map<number, number[]>()
  const paths = new Map<number, number[]>()
  for (let i = 0; i < 120; i++) {
    paths.set(m.round, [...(paths.get(m.round) ?? []), m.price])
    m.advance(MIN)
    const rows = m.ranked()
    deep.push(rows.filter(r => r.holder.balance > 0 && (r.verdict.drawdownPct ?? 0) < -10).length)
    if (m.msLeft <= 3 * MIN) late.set(m.round, [...(late.get(m.round) ?? []), rows.filter(r => r.verdict.eligible).length])
  }
  const rounds = [...late].filter(([round, counts]) => round >= first && counts.length === 3).map(([, counts]) => counts)
  const settled = m.results.filter(r => r.round >= first)
  return {
    medianDeep: [...deep].sort((a, b) => a - b)[Math.floor(deep.length / 2)],
    /** Share of rounds with at least two qualifying wallets all through the last three minutes. */
    qualified: rounds.filter(counts => Math.min(...counts) >= 2).length / rounds.length,
    paid: settled.filter(r => r.winners.length > 0).length / settled.length,
    paths: [...paths.values()].filter(p => p.length === rules.roundMinutes),
  }
}

/**
 * How alike two rounds' price paths are. Each path is taken relative to its
 * first minute and scaled to its own low-high range, so only the shape counts.
 * Near-identical: the shapes differ by under 12% on average and the ranges are
 * within 40% of each other. The old wave fails this on five of these six seeds.
 */
function nearIdentical(a: number[], b: number[]): boolean {
  const scaled = (p: number[]) => {
    const logs = p.map(x => Math.log(x / p[0]))
    const lo = Math.min(...logs)
    const range = Math.max(...logs) - lo
    return { range, shape: logs.map(x => (x - lo) / (range || 1)) }
  }
  const x = scaled(a)
  const y = scaled(b)
  const diff = x.shape.reduce((s, v, i) => s + Math.abs(v - y.shape[i]), 0) / x.shape.length
  return diff < 0.12 && Math.max(x.range, y.range) / Math.min(x.range, y.range) < 1.4
}

// Each listing runs under its own reward settings (1 to 5 winners, 15- or 30-minute rounds, longer holds).
describe.each(DEMO_TOKENS.map(t => [t.ticker, t] as const))('the %s market, two hours after a visitor arrives', (_, token) => {
  const rules = rulesOf(token)
  const run = watch(token.seed, token.ageMinutes, rules)

  it('keeps plenty of wallets underwater: a median of 8+ down more than 10%', () => {
    expect(run.medianDeep).toBeGreaterThanOrEqual(8)
  })

  it('has at least two qualifying wallets through the last 3 minutes of 70%+ of rounds', () => {
    expect(run.qualified).toBeGreaterThanOrEqual(0.7)
  })

  it('pays someone in 60%+ of rounds', () => {
    expect(run.paid).toBeGreaterThanOrEqual(0.6)
  })

  it('never plays the same round twice in a row', () => {
    expect(run.paths.length).toBeGreaterThanOrEqual(Math.floor(120 / rules.roundMinutes) - 1)
    for (let i = 1; i < run.paths.length; i++) expect(nearIdentical(run.paths[i - 1], run.paths[i])).toBe(false)
  })
})
