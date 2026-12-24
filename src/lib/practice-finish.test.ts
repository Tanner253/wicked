import { describe, expect, it } from 'vitest'
import { splitPot } from '@/engine/payout'
import { rank } from '@/engine/ranking'
import { buildReceipt, type ReceiptInput } from '@/engine/receipt'
import { DEFAULT_RULES, type Rules } from '@/engine/rules'
import type { Holder } from '@/engine/types'
import type { RoundResult } from '@/data/view'
import { isPractice, practiceFinish } from './practice-finish'

const MIN = 60_000
const END = 100 * MIN
const PRICE = 1
const RULES: Rules = { ...DEFAULT_RULES, minPotSol: 0.25 }

/** Bought `tokens` at `paid` SOL each, an hour before 0:00, and held them. */
const holder = (wallet: string, paid: number, tokens = 1_000, more: Partial<Holder> = {}): Holder => ({
  wallet, balance: tokens, bought: tokens, spent: paid * tokens, firstBuyAt: END - 60 * MIN, sold: false, movedOut: false, gotTransfer: false, lastWinRound: null, recent: [], ...more,
}) as Holder

const receipt = (holders: Holder[], over: Partial<ReceiptInput> = {}) => {
  const [pot, rules] = [over.pot ?? 0.1, over.rules ?? RULES]
  const ranked = rank(holders, { price: PRICE, pot, now: END, round: 7 }, rules)
  return buildReceipt({ token: 'T', round: 7, endsAt: END, rules, pot, minPot: 0.25, price: PRICE, points: [], ranked, winners: [], split: splitPot(pot, 0), ...over })
}
const four = [holder('B', 1.5), holder('D', 1.1), holder('A', 2), holder('C', 1.2)]

describe('how a round would have ended with a full pot', () => {
  it('pays the places in line from the smallest pot that pays, and nobody past the last one', () => {
    const f = practiceFinish(receipt(four))!
    expect(f).toMatchObject({ round: 7, pot: 0.1, needs: 0.25, behind: 1 })
    expect(f.places.map(p => [p.wallet, p.place])).toEqual([['A', 1], ['B', 2], ['C', 3]])
    // The same sums as a real payout of that pot.
    expect(f.places.map(p => p.sol)).toEqual(splitPot(0.25, 3, RULES).winners)
    expect(f.places[0].drawdownPct).toBeCloseTo(-50)
  })

  it('never says a wallet would get more than it is down', () => {
    // Down 0.06 SOL, and first place is worth 0.13.
    const f = practiceFinish(receipt([holder('A', 1.00006, 1_000)]))!
    expect(f.places[0].sol).toBeCloseTo(0.06, 6)
  })

  it('counts what a wallet was already paid', () => {
    const f = practiceFinish(receipt([holder('A', 1.0002, 1_000, { paidSol: 0.14 })]))!
    expect(f.places[0].sol).toBeCloseTo(0.06, 6)
  })

  it('gives a place away and keeps one back as settlement does', () => {
    const f = practiceFinish(receipt(four, { dropped: [{ wallet: 'A', why: 'blocked' }, { wallet: 'C', why: 'unchecked' }] }))!
    expect(f.places.map(p => [p.wallet, p.place])).toEqual([['B', 1], ['D', 3]])
    expect(f.behind).toBe(0)
  })

  it('names who was as far down but missed by one rule, and which', () => {
    const f = practiceFinish(receipt([...four, holder('S', 3, 1_000, { sold: true }), holder('X', 4, 1_000, { sold: true, movedOut: true }), holder('W', 2.5, 1_000, { lastWinRound: 6 }), holder('up', 0.5)]))!
    expect(f.missed.map(m => m.wallet)).toEqual(['S', 'W'])
    expect(f.missed[1].why).toMatch(/Won round 6/)
  })

  it('is nothing where a pot was full, nobody was in line, or payouts were off', () => {
    expect(practiceFinish(receipt(four, { pot: 0.25 }))).toBeNull()
    expect(practiceFinish(receipt([holder('up', 0.5)]))).toBeNull()
    expect(practiceFinish(receipt(four, { practice: true }))).toBeNull()
  })

  it('is nothing when the receipt doesn’t add up', () => {
    const r = receipt(four)
    expect(practiceFinish({ ...r, line: [...r.line].reverse() })).toBeNull()
  })

  it('is only for rounds that rolled over with wallets in line', () => {
    const r = { small: { inLine: 4, min: 0.25 }, winners: [], receipt: 'f', status: 'rollover' } as unknown as RoundResult
    expect(isPractice(r)).toBe(true)
    expect(isPractice({ ...r, small: undefined })).toBe(false)
    expect(isPractice({ ...r, receipt: null })).toBe(false)
    expect(isPractice({ ...r, status: 'paused', practice: { winners: [], split: splitPot(1, 0) } })).toBe(false)
  })
})
