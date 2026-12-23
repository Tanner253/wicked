'use client'

import { Component, Suspense, lazy, useEffect, useState, type ReactNode } from 'react'
import { useNoEmptyStep } from '@/components/run/wayOut'
import { saved } from '@/game/memory'

const Nobody = () => null
/** If he can't be fetched, or trips over something, the page goes on without him. */
const John = lazy(() => import('./John').catch(() => ({ default: Nobody })))
class Alone extends Component<{ children: ReactNode }> {
  state = { lost: false }
  static getDerivedStateFromError() {
    return { lost: true }
  }
  render() {
    return this.state.lost ? null : this.props.children
  }
}

/** Rings when he is asked back, from anywhere on the site (JohnBack.tsx). */
export const BACK = 'john-back'

/**
 * John Wicked, in the corner of every page. This is all of him that comes with
 * the page itself. The rest is fetched once the page has loaded, has nothing
 * better to do and its opening is over, and not at all once he was put away.
 */
export function JohnCorner() {
  const [here, setHere] = useState(false)

  useNoEmptyStep()
  useEffect(() => {
    let soon = 0
    const idle = (then: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(then, { timeout: 4000 }) : setTimeout(then, 600))
    const come = () => {
      if (document.querySelector('#intro.on')) soon = window.setTimeout(come, 500)
      else idle(() => setHere(!saved().away))
    }
    const thrifty = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
    const loaded = () => (soon = window.setTimeout(come, 700))
    if (!thrifty) {
      if (document.readyState === 'complete') loaded()
      else addEventListener('load', loaded, { once: true })
    }
    const back = () => setHere(true)
    addEventListener(BACK, back)
    return () => {
      clearTimeout(soon)
      removeEventListener('load', loaded)
      removeEventListener(BACK, back)
    }
  }, [])

  return here ? (
    <Alone>
      <Suspense fallback={null}>
        <John onGone={() => setHere(false)} />
      </Suspense>
    </Alone>
  ) : null
}
