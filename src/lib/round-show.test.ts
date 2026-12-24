import { describe, expect, it } from 'vitest'
import { DEFAULT_RULES } from '@/engine/rules'
import type { RoundResult } from '@/data/view'
import { FINISH_MS, FULL_MS, newMemory, NOBODY_MS, roundView, STRIP_MS, viewKey, type RoundMemory } from './round-show'

const MIN = 60_000
const LENGTH = DEFAULT_RULES.roundMinutes * MIN

const ended = (round: number, over: Partial<RoundResult> = {}): RoundResult =>
  ({ round, at: round * LENGTH, potBefore: 1, split: { winners: [], burn: 0.08, platform: 0.04, carry: 0 }, winners: [], status: 'rollover', ...over }) as RoundResult
const paid = (round: number, wallet = 'A') => ended(round, { status: 'paid', winners: [{ wallet, place: 1, sol: 0.5, drawdownPct: -40 }] as RoundResult['winners'] })

/** The market at a time, with these results in. Round 1 starts at 0. */
const at = (now: number, results: RoundResult[], more: object = {}) => ({
  now,
  round: Math.floor(now / LENGTH) + 1,
  msLeft: LENGTH - (now % LENGTH),
  rules: DEFAULT_RULES,
  pot: 1.2,
  results,
  counts: { qualify: 0, holding: 0, profit: 0 },
  ranked: () => [],
  ...more,
})

/** Open on round 5 with four rounds behind it. */
const open = (): RoundMemory => {
  const memory = newMemory()
  expect(roundView(at(4 * LENGTH + MIN, [ended(4), ended(3)]), memory, false, null)).toBeNull()
  return memory
}
const END = 5 * LENGTH

describe('the end of a round, over the page', () => {
  it('shows nothing until the last minute, then counts down', () => {
    const memory = open()
    expect(roundView(at(END - MIN - 1, [ended(4)]), memory, false, null)).toBeNull()
    expect(roundView(at(END - MIN + 1, [ended(4)]), memory, false, null)).toMatchObject({ kind: 'last', round: 5, secs: 60, pot: 1.2 })
    expect(roundView(at(END - 400, [ended(4)]), memory, false, null)).toMatchObject({ kind: 'last', secs: 1, needs: null })
    // Paused until a new high, a full pot doesn't count down to a payout that won't come. One still filling rolls over as always.
    expect(roundView(at(END - 400, [ended(4)], { holdsBack: 'high' }), memory, false, null)).toBeNull()
    expect(roundView(at(END - 400, [ended(4)], { holdsBack: 'high', pot: 0.1, minPot: 0.25, rules: { ...DEFAULT_RULES, minPotSol: 0.25 } }), memory, false, null)).toMatchObject({ kind: 'last', needs: 0.25 })
  })

  it('says in the last minute when the pot isn’t full enough to pay', () => {
    const rules = { ...DEFAULT_RULES, minPotSol: 0.25 }
    expect(roundView(at(END - 400, [ended(4)], { rules, pot: 0.1 }), open(), false, null)).toMatchObject({ kind: 'last', needs: 0.25 })
    expect(roundView(at(END - 400, [ended(4)], { rules, pot: 0.25 }), open(), false, null)).toMatchObject({ kind: 'last', needs: null })
  })

  it('never plays a round that ended before the page was opened', () => {
    const memory = newMemory()
    expect(roundView(at(END + 5_000, [paid(5), ended(4)]), memory, false, null)).toBeNull()
  })

  it('says it is checking until the result is in, with the payment once it is sent', () => {
    const memory = open()
    expect(roundView(at(END + 2_000, [ended(4)]), memory, false, null)).toEqual({ kind: 'check', round: 5, sig: null })
    expect(roundView(at(END + 9_000, [ended(4)], { stage: { sig: 'abc' } }), memory, false, null)).toEqual({ kind: 'check', round: 5, sig: 'abc' })
    // One that hangs doesn't stay on the screen for the whole next round.
    expect(roundView(at(END + 7 * MIN, [ended(4)]), memory, false, null)).toBeNull()
  })

  it('fills the screen for a round that paid, then folds into a strip, then goes', () => {
    const memory = open()
    const [t, results] = [END + 25_000, [paid(5), ended(4)]]
    expect(roundView(at(t, results), memory, false, null)).toMatchObject({ kind: 'paid', full: true })
    expect(roundView(at(t + FULL_MS, results), memory, false, null)).toMatchObject({ kind: 'paid', full: false })
    expect(roundView(at(t + STRIP_MS, results), memory, false, null)).toBeNull()
  })

  it('never covers the page while somebody types, or for a payout found late', () => {
    const results = [paid(5), ended(4)]
    expect(roundView(at(END + 25_000, results), open(), true, null)).toMatchObject({ kind: 'paid', full: false })
    expect(roundView(at(END + 2 * MIN, results), open(), false, null)).toMatchObject({ kind: 'paid', full: false })
    expect(roundView(at(END + 4 * MIN, results), open(), false, null)).toBeNull()
  })

  it('leaves the news up for whoever was paid until they close it or the next round is about to end', () => {
    const memory = open()
    const results = [paid(5, 'me'), ended(4)]
    roundView(at(END + 25_000, results), memory, false, 'me')
    expect(roundView(at(END + 6 * MIN, results), memory, false, 'me')).toMatchObject({ kind: 'paid', full: false })
    expect(roundView(at(END + 6 * MIN, results), memory, false, 'somebody else')).toBeNull()
    expect(roundView(at(END + LENGTH - 30_000, results), memory, false, 'me')).toMatchObject({ kind: 'last', round: 6 })
    memory.closed.add('strip:5')
    expect(roundView(at(END + 6 * MIN, results), memory, false, 'me')).toBeNull()
  })

  it('says when nobody was paid, with the pot before it, and leaves by itself', () => {
    const memory = open()
    const results = [ended(5, { potBefore: 1.3 }), ended(4)]
    expect(roundView(at(END + 25_000, results), memory, false, null)).toMatchObject({ kind: 'nobody', before: 1, result: { round: 5 } })
    expect(roundView(at(END + 25_000 + NOBODY_MS, results), memory, false, null)).toBeNull()
  })

  it('leaves a practice finish up for longer: there is a line to read', () => {
    const memory = open()
    const results = [ended(5, { small: { inLine: 4, min: 0.25 }, receipt: 'f' }), ended(4)]
    roundView(at(END + 25_000, results), memory, false, null)
    expect(roundView(at(END + 25_000 + NOBODY_MS, results), memory, false, null)).toMatchObject({ kind: 'nobody', result: { round: 5 } })
    expect(roundView(at(END + 25_000 + FINISH_MS, results), memory, false, null)).toBeNull()
  })

  it('stays closed for the rest of the round once closed, but still tells of a payout quietly', () => {
    const memory = open()
    memory.closed.add('band:5')
    expect(roundView(at(END - 20_000, [ended(4)]), memory, false, null)).toBeNull()
    expect(roundView(at(END + 2_000, [ended(4)]), memory, false, null)).toBeNull()
    expect(roundView(at(END + 25_000, [paid(5), ended(4)]), memory, false, null)).toMatchObject({ kind: 'paid', full: false })
    // The next round's last minute shows again.
    expect(roundView(at(END + LENGTH - 20_000, [paid(5), ended(4)]), memory, false, null)).toMatchObject({ kind: 'last', round: 6 })
  })

  it('shows nothing while payouts are off', () => {
    expect(roundView(at(END - 20_000, [ended(4)], { holdsBack: 'off' }), newMemory(), false, null)).toBeNull()
  })

  it('is only redrawn when something on it changed', () => {
    const memory = open()
    const key = (t: number) => viewKey(roundView(at(t, [ended(4)]), memory, false, null))
    expect(key(END - 20_100)).toBe(key(END - 20_900))
    expect(key(END - 20_100)).not.toBe(key(END - 19_900))
  })
})
