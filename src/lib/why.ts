import type { CheckId, Rules, Verdict } from '@/engine/rules'

/** How many wallets each rule keeps out, each counted once, at the first rule it doesn't meet. */
export type Blocked = Partial<Record<CheckId, number>>

export function blockedBy(rows: readonly { verdict: Pick<Verdict, 'checks'> }[]): Blocked {
  const out: Blocked = {}
  for (const { verdict } of rows) {
    const id = verdict.checks.find(c => !c.ok)?.id
    if (id) out[id] = (out[id] ?? 0) + 1
  }
  return out
}

/** Those who can still get in line come first, those who are out for good last. */
const LINES: [CheckId, (r: Rules) => string][] = [
  ['inLoss', () => 'in profit, and the pot only pays wallets below their average buy'],
  ['held', r => `still in the first ${r.minHoldMinutes} minutes after buying`],
  ['lossSize', r => `down by less than the ${r.minLossSol} SOL it takes`],
  ['cooldown', () => 'paid last round, so sitting this one out'],
  ['balance', r => `with fewer than ${r.minBalance.toLocaleString('en-US')} tokens`],
  ['bought', () => 'never bought: the tokens were sent to them'],
  ['neverSold', () => 'out for good: sold'],
  ['neverMoved', () => 'out for good: sent tokens to another wallet'],
]

/** Why nobody is in line, one line per reason. */
export const whyNobody = (blocked: Blocked, rules: Rules): { id: CheckId; n: number; text: string }[] =>
  LINES.flatMap(([id, text]) => (blocked[id] ? [{ id, n: blocked[id], text: text(rules) }] : []))

/** The same in half a sentence: "38 in profit, 12 held under 15 min". Null if nobody could still get in line. */
export function whyShort(blocked: Blocked, rules: Rules): string | null {
  const parts = [
    blocked.inLoss && `${blocked.inLoss} in profit`,
    blocked.held && `${blocked.held} held under ${rules.minHoldMinutes} min`,
    blocked.lossSize && `${blocked.lossSize} down under ${rules.minLossSol} SOL`,
  ].filter(Boolean)
  return parts.length ? parts.join(', ') : null
}
