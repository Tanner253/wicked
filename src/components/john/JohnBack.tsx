'use client'

import { useEffect, useState } from 'react'
import { save, saved } from '@/game/memory'
import { BACK } from './JohnCorner'

/** On the game's own page, for whoever put him away: the way back. Nothing for anybody else. */
export function JohnBack() {
  const [away, setAway] = useState(false)
  const [back, setBack] = useState(false)
  // This page is kept while its visitor is on another: whatever it said last time is asked again.
  useEffect(() => {
    const first = requestAnimationFrame(() => {
      setAway(saved().away)
      setBack(false)
    })
    return () => cancelAnimationFrame(first)
  }, [])
  if (!away) return null
  return (
    <p role="status">
      {back ? (
        'He’s back in the corner of every other page.'
      ) : (
        <button
          type="button"
          className="inline-flex min-h-11 items-center text-accent-text underline underline-offset-4 hover:text-ink"
          onClick={() => {
            save({ away: false })
            dispatchEvent(new Event(BACK))
            setBack(true)
          }}
        >
          Let John back into the corner of the page
        </button>
      )}
    </p>
  )
}
