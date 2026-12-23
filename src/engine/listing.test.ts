import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, SETTING_OPTIONS, describeRules, parseSettings, potLine, rulesFor, wickRules, type ListingSettings } from './listing'
import { smallestPot, splitPot, tooSmall } from './payout'
import { DEFAULT_RULES } from './rules'

function* everySetting(): Generator<ListingSettings> {
  const o = SETTING_OPTIONS
  for (const winners of o.winners)
    for (const split of o.split)
      for (const roundMinutes of o.roundMinutes)
        for (const holdMinutes of o.holdMinutes)
          for (const minBalance of o.minBalance) for (const minPot of o.minPot) yield { winners, split, roundMinutes, holdMinutes, minBalance, minPot }
}

describe('listing settings', () => {
  it('defaults to exactly the default rules', () => {
    expect(rulesFor()).toEqual(DEFAULT_RULES)
    expect(rulesFor(DEFAULT_SETTINGS)).toEqual(DEFAULT_RULES)
  })

  it('can never loosen a rule that stops manipulation, or change the burn and platform shares', () => {
    for (const s of everySetting()) {
      const r = rulesFor(s)
      expect(r.minHoldMinutes).toBeGreaterThanOrEqual(DEFAULT_RULES.minHoldMinutes)
      expect(r.minBalance).toBeGreaterThanOrEqual(DEFAULT_RULES.minBalance)
      expect(r.minLossSol).toBe(DEFAULT_RULES.minLossSol)
      expect(r.closeWindowMinutes).toBe(DEFAULT_RULES.closeWindowMinutes)
      expect(r.payoutPct).toBe(DEFAULT_RULES.payoutPct)
      expect(r.burnPct).toBe(DEFAULT_RULES.burnPct)
      expect(r.platformPct).toBe(DEFAULT_RULES.platformPct)
    }
  })

  it('splits add up: places sum to the whole, deeper places never get less, and the pot balances', () => {
    for (const s of everySetting()) {
      const r = rulesFor(s)
      expect(r.shares).toHaveLength(s.winners)
      expect(r.shares.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9)
      for (let i = 1; i < r.shares.length; i++) expect(r.shares[i]).toBeLessThanOrEqual(r.shares[i - 1] + 1e-12)
      for (let paid = 1; paid <= s.winners; paid++) {
        const split = splitPot(2, paid, r)
        const toWinners = split.winners.reduce((a, b) => a + b, 0)
        expect(toWinners + split.burn + split.platform).toBeCloseTo(split.payout, 9)
        expect(split.payout + split.carry).toBeCloseTo(2, 9)
      }
    }
  })

  it('reads settings from JSON and rejects anything off the menu', () => {
    expect(parseSettings(undefined)).toEqual({ settings: DEFAULT_SETTINGS, errors: [] })
    expect(parseSettings({ winners: 5, split: 'even' }).settings).toMatchObject({ winners: 5, split: 'even', roundMinutes: 15 })
    expect(parseSettings({ holdMinutes: 5 }).errors[0]).toMatch(/holdMinutes must be one of 15, 30, 60/)
    expect(parseSettings({ minBalance: 10 }).errors).toHaveLength(1)
    expect(parseSettings({ minLossSol: 0 }).errors[0]).toMatch(/Unknown listing setting "minLossSol"/)
    // Every listing burns the same share: a creator can't pick another.
    expect(parseSettings({ burnPct: 0 }).errors[0]).toMatch(/Unknown listing setting "burnPct"/)
    expect(parseSettings([1]).errors).toHaveLength(1)
    expect(parseSettings({ constructor: 1 }).errors).toHaveLength(1)
    expect(parseSettings(JSON.parse('{"toString": 1}')).errors).toHaveLength(1)
    // A rejected value keeps the default rather than half-applying.
    expect(parseSettings({ holdMinutes: 5 }).settings.holdMinutes).toBe(15)
  })

  it('describes rules in short labels', () => {
    expect(describeRules(DEFAULT_RULES)).toEqual(['3 winners, split 60/25/15', '15-min rounds', 'hold 15 min', '8% of payouts burn $WICK', 'min bag 1K tokens'])
    expect(describeRules(rulesFor({ winners: 1 }))[0]).toBe('1 winner a round')
    expect(describeRules(rulesFor({ winners: 5 }))[0]).toBe('5 winners, split 40/25/15/12/8')
    expect(describeRules(rulesFor({ winners: 10 }))[0]).toBe('10 winners, split 28/18/13…3')
    expect(describeRules(wickRules())).toContain('15% of fees burn $WICK')
  })
})

describe('what a coin’s pot does, in one sentence', () => {
  it('promises a payout every round only where a pot of any size pays', () => {
    expect(potLine(wickRules())).toBe('Once its pot holds 0.25 SOL, the next 0:00 pays the 10 holders furthest below their average buy who never sold.')
    expect(potLine({ ...rulesFor({ winners: 1 }), minPotSol: 0 })).toBe('Every 15 minutes its pot pays the holder furthest below their average buy who never sold.')
  })
})

describe('the smallest pot a round pays from', () => {
  it('is where the last place stops being too small to send, for every choice on the menu', () => {
    for (const winners of SETTING_OPTIONS.winners) {
      for (const split of SETTING_OPTIONS.split) {
        const rules = rulesFor({ ...DEFAULT_SETTINGS, winners, split })
        const from = smallestPot(rules, 0.01)
        const none = (pot: number) => tooSmall(pot, splitPot(pot, winners, rules).winners, 0.01)
        expect([none(from * 1.001), none(from * 0.999)], `${winners} ${split}`).toEqual([false, true])
      }
    }
  })
})
