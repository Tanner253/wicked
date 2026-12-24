'use client'

import { useEffect } from 'react'

const AGAIN_MS = 20_000

/** Something broke in the middle of somebody's stream. Their video shows through, and the overlay tries again by itself. */
export default function OverlayError({ reset }: { error: Error; reset: () => void }) {
  useEffect(() => {
    const timer = setTimeout(reset, AGAIN_MS)
    return () => clearTimeout(timer)
  }, [reset])
  return null
}
