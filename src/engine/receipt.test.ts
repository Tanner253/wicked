import { describe, expect, it } from 'vitest'
import { DemoMarket } from '@/demo/market'
import { DEMO_TOKENS } from '@/demo/tokens'
import { tokenRules } from '@/data/token-rules'
import { buildReceipt, failedRule, fingerprint, recheck, type Receipt } from './receipt'

/** A few settled rounds of every demo listing: different winners, splits, hold times and burns. */
const receipts: Receipt[] = DEMO_TOKENS.flatMap(token => {
  const rules = tokenRules(token)
  return [1, 2, 4].map(round => {
    const { lastLine: l } = new DemoMarket(token.seed, rules, round * rules.roundMinutes + 0.5)
    const built = buildReceipt({ token: token.slug, round, endsAt: l!.at, rules, pot: l!.pot, minPot: 0, price: l!.price, points: l!.points, ranked: l!.ranked, winners: l!.paid, split: l!.split })
    return JSON.parse(JSON.stringify(built)) as Receipt
  })
})
const bad = (r: Receipt) => recheck(r).filter(c => !c.ok).map(c => c.id)
const edited = (r: Receipt, edit: (r: Receipt) => void) => {
  const copy = structuredClone(r)
  edit(copy)
  return bad(copy)
}
const paid = receipts.find(r => r.winners.length >= 3)!

describe('recheck', () => {
  it('works every demo round out to the same winners and amounts, from its receipt alone', () => {
    expect(receipts.length).toBeGreaterThan(5)
    for (const r of receipts) expect(bad(r), `${r.token} round ${r.round}`).toEqual([])
    expect(receipts.some(r => r.passedOver.length > 0)).toBe(true)
  })

  it('catches a receipt that was changed', () => {
    expect(edited(paid, r => (r.price *= 1.01))).toContain('price')
    expect(edited(paid, r => (r.winners[0].sol *= 1.01))).toEqual(['amounts'])
    expect(edited(paid, r => (r.pot *= 1.5))).toContain('amounts')
    expect(edited(paid, r => r.winners.reverse())).toContain('winners')
    expect(edited(paid, r => (r.winners[0].wallet = 'FRIEND'))).toContain('winners')
    expect(edited(paid, r => (r.winners = []))).toEqual(['winners'])
    expect(edited(paid, r => (r.line[0].sold = true))).toContain('line')
    expect(edited(paid, r => r.line.reverse())).toContain('order')
    // Hiding a wallet that should have won by calling it passed over: it passes every rule.
    expect(edited(paid, r => r.passedOver.push(r.line.shift()!))).toContain('line')
  })

  it('says which rule kept a passed-over wallet out', () => {
    const r = receipts.find(x => x.passedOver.length > 0)!
    for (const h of r.passedOver) expect(failedRule(r, h)?.status).toBeTruthy()
    expect(failedRule(paid, paid.line[0])).toBeNull()
  })
})

describe('fingerprint', () => {
  it('is plain sha256 of the text, so anyone can work it out with any tool', async () => {
    expect(await fingerprint('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })
})
