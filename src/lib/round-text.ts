import type { RoundResult } from '@/data/view'

/** Why a round paid nobody. Every one of these leaves the pot where it was. */
export const CARRIED: Record<NonNullable<RoundResult['status']>, string> = {
  paid: 'Nobody qualified. The pot rolled into the next round.',
  rollover: 'Nobody qualified. The pot rolled into the next round.',
  paused: 'Payouts were paused. The pot carried into the next round.',
  missed: 'No payout ran for this round. The pot carried into the next one.',
  failed: 'The payout did not go through, so nothing left the pot. It carried into the next round.',
}

/** The same for one round: whether nobody was in line, or the pot wasn't full yet. */
export const carried = (r: Pick<RoundResult, 'status' | 'small' | 'locked' | 'potBefore'>, fmt: (sol: number) => string): string =>
  r.small ? `${r.small.inLine} in line, but the pot held ${fmt(r.potBefore)} of the ${fmt(r.small.min)} it takes to pay. It rolled into the next round.`
  : r.locked ? `${r.locked.inLine} in line, but payouts were paused until a new all-time high. The pot carried into the next round.`
  : CARRIED[r.status ?? 'rollover']

/** A round worked out in full while payouts are off. */
export const PRACTICED = 'Practice round: payouts are off, so nothing was sent and the pot carried over.'
