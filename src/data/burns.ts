'use client'

import { useEffect, useState } from 'react'
import { IS_LIVE } from '@/live/public'
import type { BurnDoc } from '@/live/store'

/** Every burn, newest first. The live feed only carries their total, so the page that lists them asks for them. */
export interface Burns {
  burns: readonly BurnDoc[]
  /** False if the oldest were left out. */
  all: boolean
}

const AGAIN_MS = 20_000
/** The feed rounds, and a buyback can leave a crumb. */
const CRUMB = 1

/** Is a burn missing that the feed has counted already? */
export const behind = (got: Burns, burned: number): boolean => got.all && burned - got.burns.reduce((s, b) => s + b.tokens, 0) > CRUMB

let last: Burns | null = null

/** `burned` is the feed's total: when it is ahead of the list, the list is asked for again. Null while it is on its way. */
export function useBurns(burned: number | null): Burns | null {
  const [got, setGot] = useState(last)
  const [failed, setFailed] = useState(0)
  useEffect(() => {
    if (!IS_LIVE || burned == null || (got && !behind(got, burned))) return
    const timer = setTimeout(
      async () => {
        try {
          const res = await fetch('/api/live/burns')
          if (!res.ok) throw new Error(String(res.status))
          last = (await res.json()) as Burns
          setGot(last)
        } catch {
          setFailed(n => n + 1)
        }
      },
      got || failed ? AGAIN_MS : 0,
    )
    return () => clearTimeout(timer)
  }, [got, burned, failed])
  return got
}
