'use client'

import { useEffect, useState } from 'react'
import { handsOf, type HandsBoard } from '@/lib/hands'
import { IS_LIVE } from '@/live/public'
import { supplyOf, type MarketView } from './view'

const AGAIN_MS = 45_000
const RETRY_MS = 8_000

let last: { at: number; board: HandsBoard } | null = null

/** The demo knows every wallet it made up, so it needs no server for the board. */
function demoBoard(market: MarketView): HandsBoard {
  const holders = market.ranked().map(r => r.holder)
  const hands = handsOf(holders, market.rules.minBalance)
  return {
    now: market.now,
    supply: supplyOf(market),
    minBalance: market.rules.minBalance,
    holders: holders.filter(h => h.balance > 0).length,
    count: hands.length,
    tokens: hands.reduce((s, h) => s + h.balance, 0),
    hands,
    prices: [...market.prices],
  }
}

/** The diamond hands board, looked up again while it is on screen. Null until it is here. */
export function useHands(market: MarketView | null): HandsBoard | null {
  const [got, setGot] = useState(last)
  useEffect(() => {
    if (!IS_LIVE) return
    let timer: ReturnType<typeof setTimeout>
    let on = true
    const look = async () => {
      let wait = AGAIN_MS
      if (!document.hidden) {
        try {
          const res = await fetch('/api/live/hands')
          if (!res.ok) throw new Error(String(res.status))
          last = { at: Date.now(), board: (await res.json()) as HandsBoard }
          if (on) setGot(last)
        } catch {
          wait = RETRY_MS
        }
      }
      if (on) timer = setTimeout(look, wait)
    }
    timer = setTimeout(look, last ? Math.max(0, last.at + AGAIN_MS - Date.now()) : 0)
    return () => {
      on = false
      clearTimeout(timer)
    }
  }, [])
  return IS_LIVE ? (got?.board ?? null) : market && demoBoard(market)
}
