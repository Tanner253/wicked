import type { MarketView } from '@/data/view'
import { splitPot } from '@/engine/payout'
import { winners } from '@/engine/ranking'
import { nextInLine } from './next-in-line'
import { stillNeeds } from './pot-fill'

export interface WhatIf {
  /** SOL per token, that much lower. */
  price: number
  /** The pot it is worked out for: the one there is, or the smallest that pays. */
  pot: number
  /** Whether the pot holds that already. */
  full: boolean
  /** Who 0:00 would pay, first to last. */
  pays: { wallet: string; place: number; sol: number }[]
  /** How far down the price has to be for each wallet that isn't in line yet to join it, in %, nearest first. */
  joins: number[]
}

/** Who the round would pay if the price were `down` % lower and nobody traded. Null where that can't be worked out. */
export function whatIf(market: MarketView, down: number): WhatIf | null {
  if (!market.lineAt || !(market.price > 0)) return null
  const price = market.price * (1 - down / 100)
  const line = winners(market.lineAt(price), market.rules)
  const needs = stillNeeds(market)
  const pot = needs ?? market.pot
  const amounts = splitPot(pot, line.length, market.rules, line.map(r => r.verdict.lossSol)).winners
  return {
    price,
    pot,
    full: needs == null,
    pays: line.map((r, i) => ({ wallet: r.holder.wallet, place: i + 1, sol: amounts[i] ?? 0 })),
    joins: nextInLine(market.lineAt(market.price), market.price).map(n => n.away),
  }
}
