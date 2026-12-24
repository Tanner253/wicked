import type { Rules } from '@/engine/rules'
import { lastEndedRound, roundEnd } from './clock'
import type { LiveMeta, RoundDoc } from './store'

/**
 * What needs the operator's attention, worked out from the stored state alone
 * (no RPC calls), so the health check is cheap enough to poll. The minute tick
 * sends anything here as an alert; /api/live/health answers 503 for the
 * `urgent` ones, so an uptime monitor catches what the tick itself can't: the
 * tick having stopped.
 */

export interface Problem {
  /** Stable name, so one problem alerts once and not every minute. */
  id: string
  /** Money isn't moving when it should, or soon won't. */
  urgent: boolean
  text: string
}

export interface HealthInput {
  meta: LiveMeta
  /** Newest first. */
  rounds: readonly RoundDoc[]
  rules: Rules
  /** What the round under way is timed by, if a vote's change has begun that isn't stored as in place yet. */
  clock?: { start: number; rules: Rules }
  now: number
  payoutsEnabled: boolean
  /** Why payouts can't be made at all, if they can't. */
  chainError: string | null
  listingErrors: readonly string[]
  /** Transactions are read in bulk, or delivered by a webhook: a busy coin won't outrun the polls. */
  webhook: boolean
  /** TOPBLAST_EXCLUDE names at least one wallet. */
  launcherKnown: boolean
  reserveSol: number
  /** SOL a buyback waits for. */
  minBurnSol: number
}

const MIN = 60_000
const LATE_MS = 3 * MIN
const RECENT_MS = 60 * MIN
/** What a day of claims, payouts and buybacks costs in fees, roughly. */
const DAY_OF_FEES_SOL = 0.02

const sol = (n: number) => `${n.toFixed(4)} SOL`

export function findProblems(h: HealthInput): Problem[] {
  const { meta, now, rules } = h
  const out: Problem[] = []
  const add = (id: string, urgent: boolean, text: string) => out.push({ id, urgent, text })
  const clock = h.clock ?? { start: meta.start, rules }
  const due = lastEndedRound(now, clock.start, clock.rules.roundMinutes)
  const paying = h.payoutsEnabled

  for (const e of h.listingErrors) add('settings', true, `Payouts are off because a setting is wrong: ${e}`)
  if (paying && h.chainError) add('chain', true, `Payouts are on but can't run: ${h.chainError}.`)
  if (meta.roundMinutes !== undefined && Math.abs(meta.roundMinutes) !== rules.roundMinutes) {
    add('round-length', true, `Rounds started at ${Math.abs(meta.roundMinutes)} minutes but the listing says ${rules.roundMinutes}. Nothing settles until it is put back.`)
  }

  // Before the first ping there is nothing to compare with except the round clock.
  const lastTick = meta.lastTickAt || meta.start
  if (now - lastTick > 5 * MIN) {
    add('tick', true, meta.lastTickAt ? `The minute ping last arrived ${Math.round((now - lastTick) / MIN)} minutes ago. Check Settings > Cron Jobs in Vercel.` : 'The minute ping has never arrived. Check Settings > Cron Jobs in Vercel.')
  }
  const failedAt = (step: string) => meta.lastTickNotes?.find(n => n.startsWith(`${step}: `))
  const because = (step: string) => (failedAt(step) ? ` Last error: ${failedAt(step)}` : '')
  // While older trades are being imported there is a problem of its own, below.
  if (meta.historyDone && now - (meta.ingestedUntil || meta.start) > 5 * MIN) {
    add('ledger', true, `The trade ledger was last complete ${meta.ingestedUntil ? `${Math.round((now - meta.ingestedUntil) / MIN)} minutes ago` : 'never'}. Rounds wait for it. Check the RPC.${because('poll')}`)
  }
  if (meta.historyShort) {
    add('history-short', paying, "This RPC doesn't keep the coin's first transactions, so early sales could be missing and no round can be paid. Use an RPC with full history.")
  } else if (!meta.historyDone) {
    // Once rounds have settled, this only comes back when more transactions arrived than the polls could keep up with.
    const again = meta.lastSettledRound > 0
    add('history', paying && again, again ? 'The coin had more transactions than the polls could keep up with, so rounds wait while they catch up. See how they are read in /api/live/status.' : 'Older trades are still being imported. Rounds wait for them.')
  }

  // Counted every hour, except while a result waits for its round.
  if (meta.voteCountedAt && !meta.voteNext && now - meta.voteCountedAt > 2.5 * 60 * MIN) add('vote', false, `Votes were last counted ${Math.round((now - meta.voteCountedAt) / 60 / MIN)} hours ago. The rules stay as they are until they are.${because('vote')}`)

  if (paying) {
    if (meta.feeShared && !h.launcherKnown && meta.historyDone && !meta.launchers?.length) add('exclude', true, 'TOPBLAST_EXCLUDE is empty, so the wallet that launched the coin could be paid. No round is paid until it is set to that wallet.')
    if (!h.webhook) add('webhook', false, 'Transactions are read one by one and no webhook delivers them, so a busy coin, or somebody spamming it, can outrun the polls and hold payouts up. A Helius Developer plan (or higher) reads them in bulk.')
    if (meta.feeWalkAt && now - meta.feeWalkAt > 15 * MIN) add('fees-behind', false, `Creator fees other people released haven't all been added to the pot: the payout wallet has had more transactions than could be gone through in ${Math.round((now - meta.feeWalkAt) / MIN)} minutes.`)
    const endsAt = roundEnd(due, clock.start, clock.rules.roundMinutes)
    if (due > 0 && meta.lastSettledRound < due && now - endsAt > LATE_MS) {
      add(`late:${due}`, true, `Round ${due} ended ${Math.round((now - endsAt) / MIN)} minutes ago and is not settled.`)
    }
    for (const r of h.rounds) {
      if (now - r.at > RECENT_MS) continue
      if (r.status === 'failed') add(`failed:${r.round}`, true, `Round ${r.round} could not be paid: ${r.error ?? 'no reason recorded'} The pot carried over.`)
      if (r.status === 'missed') add(`missed:${r.round}`, true, `Round ${r.round} was never settled. The pot carried over.`)
    }
    if (meta.claimError) add('claim', true, `Creator fees can't be claimed, so the pot isn't filling: ${meta.claimError}`)
    else if (meta.feeRouteProblem) add('route', true, `Creator fees can't reach the payout wallet: ${meta.feeRouteProblem}.`)
    if (meta.claim && now - meta.claim.sentAt > 10 * MIN) add(`claim-stuck:${meta.claim.sig}`, true, `A fee claim has been unsettled for ${Math.round((now - meta.claim.sentAt) / MIN)} minutes: ${meta.claim.sig}`)
    if (meta.burn && now - meta.burn.sentAt > 10 * MIN) add(`burn-stuck:${meta.burn.sig}`, false, `A ${meta.burn.stage === 'buy' ? 'buyback' : 'burn'} has been unsettled for ${Math.round((now - meta.burn.sentAt) / MIN)} minutes: ${meta.burn.sig}`)
    if (meta.burnOwedSol > 1.5 * h.minBurnSol && failedAt('burn')) add('burn', false, `The buyback isn't going through, and ${sol(meta.burnOwedSol)} is waiting for it.${because('burn')}`)
    if (meta.walletSol != null && meta.walletSpareSol != null) {
      const spare = meta.walletSpareSol
      if (spare < -1e-6) add('wallet-short', true, `The payout wallet holds ${sol(meta.walletSol)}, which is ${sol(-spare)} less than it owes the pot and the buyback. Payouts are cut to what is there. Top it up from the platform wallet or the one that launched the coin: SOL from anywhere else is a gift to the pot. Then check what took the SOL.`)
      else if (meta.walletSol < h.reserveSol) add('wallet-empty', true, `The payout wallet holds ${sol(meta.walletSol)}, less than the ${sol(h.reserveSol)} kept for fees. Top it up from the platform wallet or the one that launched the coin: SOL from anywhere else is a gift to the pot.`)
      else if (spare < h.reserveSol + DAY_OF_FEES_SOL) add('wallet-low', false, `The payout wallet has ${sol(spare)} to spare for network fees. Top it up soon, or fees start coming out of the pot.`)
    }
  }
  return out
}
