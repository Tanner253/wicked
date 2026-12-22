import { cacheLife } from 'next/cache'
import { buildReceipt, fingerprint } from '@/engine/receipt'
import { chartFrom, type PricePoint } from '@/lib/chart'
import { DemoMarket, type RoundResult } from './market'
import { findToken, rulesOf } from './tokens'

/** Highest round a share link can name. Past this the replay gets slow, and no visitor gets that far. */
export const MAX_DEMO_ROUND = 200

export interface DemoRound {
  result: RoundResult
  /** Price from `from` to the payout, oldest first, at most ~180 samples. */
  prices: PricePoint[]
  /** Left edge of the chart: the last hour, or earlier to include the top winner's first buy. */
  from: number
  /** Price at the moment the round paid. */
  payoutPrice: number
  /** When the top winner bought, oldest first. Empty for a rollover. */
  buys: number[]
}

/**
 * A settled demo round, rebuilt on the server. The simulator runs on fixed
 * ticks from one seed per token, so replaying to the end of round N gives the
 * exact result every visitor saw, which is what makes a round linkable.
 */
function replay(slug: string, round: number) {
  const token = findToken(slug)
  if (!token || !Number.isInteger(round) || round < 1 || round > MAX_DEMO_ROUND) return null
  const rules = rulesOf(token)
  const market = new DemoMarket(token.seed, rules, round * rules.roundMinutes + 0.5)
  const result = market.results.find(r => r.round === round)
  return result ? { rules, market, result } : null
}

export async function demoRound(slug: string, round: number, place = 1): Promise<DemoRound | null> {
  'use cache'
  cacheLife('max')
  const replayed = replay(slug, round)
  if (!replayed) return null
  const { market, result } = replayed
  const top = result.winners.find(w => w.place === place) ?? result.winners[0]
  const buys = top ? market.buysOf(top.wallet).filter(b => b.at <= result.at).map(b => b.at) : []
  const history = market.prices.filter(p => p.at <= result.at)
  const from = chartFrom(result.at, buys, history[0]?.at ?? result.at)
  const window = history.filter(p => p.at >= from)
  const step = Math.max(1, Math.ceil(window.length / 180))
  const prices = window.filter((_, i) => i % step === 0 || i === window.length - 1)
  return { result, prices, from, payoutPrice: window.at(-1)?.price ?? market.price, buys: buys.filter(t => t >= from) }
}

/** A demo round's receipt, built the way live settlement builds one, and its fingerprint. */
export async function demoReceipt(slug: string, round: number): Promise<{ text: string; sha: string } | null> {
  'use cache'
  cacheLife('max')
  const replayed = replay(slug, round)
  const line = replayed?.market.lastLine
  if (!replayed || line?.round !== round) return null
  const text = JSON.stringify(
    buildReceipt({ token: `demo:${slug}`, round, endsAt: line.at, rules: replayed.rules, pot: line.pot, minPot: replayed.rules.minPotSol, price: line.price, points: line.points, ranked: line.ranked, winners: line.paid, split: line.split }),
  )
  return { text, sha: await fingerprint(text) }
}
