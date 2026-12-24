'use client'

import { useEffect, useState } from 'react'
import type { Receipt } from '@/engine/receipt'
import { practiceFinish, type PracticeFinish } from '@/lib/practice-finish'

/** After this the band stops waiting and says what it can without it. */
const WAIT_MS = 4_000

/** A round's practice finish, from its receipt. Undefined while that is being read, null where there is none. */
export function usePracticeFinish(receipt: string | null): PracticeFinish | null | undefined {
  const [got, setGot] = useState<{ from: string; finish: PracticeFinish | null } | null>(null)
  useEffect(() => {
    if (!receipt) return
    let gone = false
    const stop = new AbortController()
    const late = setTimeout(() => stop.abort(), WAIT_MS)
    const say = (finish: PracticeFinish | null) => {
      clearTimeout(late)
      if (!gone) setGot({ from: receipt, finish })
    }
    fetch(receipt, { signal: stop.signal })
      .then(async res => say(res.ok ? practiceFinish((await res.json()) as Receipt) : null))
      .catch(() => say(null))
    return () => {
      gone = true
      clearTimeout(late)
      stop.abort()
    }
  }, [receipt])
  if (!receipt) return null
  return got?.from === receipt ? got.finish : undefined
}
