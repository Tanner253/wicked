'use client'

import { useEffect } from 'react'
import { useLiveUniverse } from '@/data/hooks'
import { tabTitle } from '@/lib/tab-title'
import { LIVE_TOKEN } from '@/live/public'

const EVERY_MS = 30_000

/** While the tab is in the background, its title says how long the round still runs. */
export function TabClock() {
  const universe = useLiveUniverse()
  useEffect(() => {
    if (!universe || !LIVE_TOKEN) return
    let own = ''
    let ours = ''
    let timer: ReturnType<typeof setInterval> | undefined
    const back = () => {
      clearInterval(timer)
      timer = undefined
      // A page that set a new title meanwhile keeps it.
      if (ours && document.title === ours) document.title = own
      ours = ''
    }
    const look = () => {
      if (!document.hidden) return back()
      const feed = universe.looking()
      const m = feed.market
      if (!m || timer) return
      const { round } = m
      const ticker = feed.symbol ?? ''
      const endsAt = Date.now() + m.msLeft
      own = document.title
      const say = () => {
        const left = endsAt - Date.now()
        document.title = ours = tabTitle(left, round, ticker)
        if (left <= 0) clearInterval(timer)
      }
      timer = setInterval(say, EVERY_MS)
      say()
    }
    document.addEventListener('visibilitychange', look)
    return () => {
      document.removeEventListener('visibilitychange', look)
      back()
    }
  }, [universe])
  return null
}
