'use client'

import { useEffect, useEffectEvent, useRef } from 'react'
import { useLiveUniverse } from '@/data/hooks'
import { dueLook, lineAlert, LINE_MS, paidAlert, show, useAlerts, type Told } from '@/lib/alerts'
import { useMyWallet } from '@/lib/my-wallet'
import { pushKeep, usePush } from '@/lib/push'
import { roundMs } from '@/live/clock'
import { useMoney } from './Money'

const EVERY_MS = 20_000

/**
 * Watches the round for the visitor's own wallet while the tab is in the background. Only for those who turned
 * alerts on in a browser that can't get them with the site closed: where it can, our server sends them.
 */
export function WalletAlerts() {
  const universe = useLiveUniverse()
  const wallet = useMyWallet()
  const push = usePush()
  const on = useAlerts() && !push
  const money = useMoney()
  const told = useRef<Told>({ line: 0, paid: 0 })

  const look = useEffectEvent(async () => {
    const m = universe?.market
    if (!m || !wallet) return
    const { round, msLeft } = m
    if (!document.hidden) {
      // The page itself says it to someone looking at it.
      if (msLeft <= LINE_MS) told.current.line = round
      if (m.results[0]?.round === round - 1) told.current.paid = round - 1
      return
    }
    const due = dueLook({ round, msLeft, sinceEnd: roundMs(m.rules.roundMinutes) - msLeft, told: told.current })
    if (!due || !(await universe.refresh())) return
    const now = universe.market!
    if (due === 'line') {
      if (now.round !== round) return
      told.current.line = round
      const alert = lineAlert(now, wallet, money.fmt)
      if (alert) show(alert)
    } else {
      const result = now.results.find(r => r.round === round - 1)
      // Not settled yet: the next look asks again.
      if (!result) return
      told.current.paid = round - 1
      const alert = paidAlert(result, wallet, money.fmt)
      if (alert) show(alert)
    }
  })

  useEffect(() => void (push && pushKeep(wallet)), [push, wallet])

  useEffect(() => {
    if (!on || !wallet) return
    const timer = setInterval(() => void look(), EVERY_MS)
    return () => clearInterval(timer)
  }, [on, wallet])
  return null
}
