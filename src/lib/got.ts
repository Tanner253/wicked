import { PRACTICE_RUN } from '@/live/public'
import { sol } from './format'

/**
 * How a payout is written. Green with a plus means SOL reached a wallet (or
 * does so in the demo). In a practice run nobody gets anything, so an amount
 * is plain amber and every sentence says "would have".
 */
export const GOT = PRACTICE_RUN ? 'text-amber' : 'text-mint'
export const PLUS = PRACTICE_RUN ? '' : '+'
export const got = (n: number, digits?: number) => `${PLUS}${sol(n, digits)} SOL`
