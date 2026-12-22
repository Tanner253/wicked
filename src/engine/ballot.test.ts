import { describe, expect, it } from 'vitest'
import { ballotOf, leading, parseBallot, QUESTIONS, rulesWith, tally, voteMessage, type Ballot } from './ballot'
import { rulesFor, SETTING_OPTIONS, wickRules } from './listing'
import { DEFAULT_RULES } from './rules'

const NOW: Ballot = { winners: 3, split: 'top', roundMinutes: 15 }
const vote = (over: Partial<Ballot>, weight = 1) => ({ ballot: { ...NOW, ...over }, weight })

describe('a ballot', () => {
  it('is only ever answers from the menu', () => {
    expect(parseBallot(NOW)).toEqual(NOW)
    for (const bad of [null, 'x', [], {}, { ...NOW, winners: 4 }, { ...NOW, winners: '3' }, { ...NOW, roundMinutes: 1 }, { ...NOW, holdMinutes: 15 }, { winners: 3, split: 'top' }, { ...NOW, split: 'toString' }]) {
      expect(parseBallot(bad)).toBeNull()
    }
  })

  it('changes winners, split and round length, and no rule that stops manipulation', () => {
    for (const winners of SETTING_OPTIONS.winners)
      for (const split of SETTING_OPTIONS.split)
        for (const roundMinutes of SETTING_OPTIONS.roundMinutes) {
          const rules = rulesWith(wickRules(), { winners, split, roundMinutes })
          expect({ ...rules, shares: 0, roundMinutes: 0 }).toEqual({ ...wickRules(), shares: 0, roundMinutes: 0 })
          expect(rules).toEqual({ ...wickRules({ winners, split, roundMinutes }) })
          // One winner is paid the same whichever split it says.
          expect(ballotOf(rules)).toEqual({ winners, split: winners === 1 ? 'top' : split, roundMinutes })
        }
    expect(ballotOf(rulesFor())).toEqual(NOW)
    expect(ballotOf({ ...DEFAULT_RULES, shares: [0.5, 0.3, 0.2] })).toBeNull()
    expect(ballotOf({ ...DEFAULT_RULES, roundMinutes: 7 })).toBeNull()
    expect(rulesWith(DEFAULT_RULES, null)).toBe(DEFAULT_RULES)
  })
})

describe('counting', () => {
  it('adds up what each answer weighs, and leaves out votes that weigh nothing', () => {
    const t = tally([vote({ winners: 5 }, 10), vote({ winners: 5, split: 'even' }, 5), vote({}, 7), vote({ winners: 1 }, 0), vote({ winners: 1 }, Number.NaN)])
    expect(t).toEqual({ voters: 3, weight: 22, answers: { winners: { 5: 15, 3: 7 }, split: { top: 17, even: 5 }, roundMinutes: { 15: 22 } } })
    expect(tally([{ ...vote({}, 40), voters: 40 }])).toMatchObject({ voters: 40, weight: 40 })
  })

  it('goes with the most weight on each question by itself', () => {
    const t = tally([vote({ winners: 10, roundMinutes: 60 }, 6), vote({ winners: 5, split: 'even' }, 5), vote({ winners: 5, roundMinutes: 60 }, 4)])
    expect(leading(t, NOW)).toEqual({ winners: 5, split: 'top', roundMinutes: 60 })
  })

  it('changes nothing without votes, or when what is in place ties for the lead', () => {
    expect(leading(tally([]), NOW)).toEqual(NOW)
    expect(leading(tally([vote({ winners: 5 }), vote({})]), NOW)).toEqual(NOW)
    expect(leading(tally([vote({ winners: 5 }), vote({ winners: 10 })]), NOW).winners).toBe(5)
  })
})

it('a wallet signs plain words that name every answer, the wallet, the coin and the time', () => {
  const text = voteMessage({ ballot: { winners: 10, split: 'even', roundMinutes: 60 }, wallet: 'WALLET', at: 1_800_000_000_000, mint: 'MINT', ticker: 'WICK' })
  for (const part of ['$WICK', 'round: 10', 'even', '60 minutes', 'WALLET', 'MINT', '2027-01-15T08:00:00.000Z', 'not a transaction']) expect(text).toContain(part)
  expect(QUESTIONS).toHaveLength(3)
})
