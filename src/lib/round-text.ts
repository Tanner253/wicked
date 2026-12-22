import type { RoundResult } from '@/data/view'

/** Why a round paid nobody. Every one of these leaves the pot where it was. */
export const CARRIED: Record<NonNullable<RoundResult['status']>, string> = {
  paid: 'Nobody qualified. The pot rolled into the next round.',
  rollover: 'Nobody qualified. The pot rolled into the next round.',
  paused: 'Payouts were switched off. The pot carried into the next round.',
  missed: 'No payout ran for this round. The pot carried into the next one.',
  failed: 'The payout did not go through, so nothing left the pot. It carried into the next round.',
}

/** A round worked out in full while payouts are off. */
export const PRACTICED = 'Practice round: payouts are off, so nothing was sent and the pot carried over.'
