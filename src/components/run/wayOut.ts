import { useEffect, useEffectEvent, useSyncExternalStore } from 'react'

/** Marks the game's own step in the browser's history. */
const STEP = 'john'

/** How many games have the whole screen. */
let filled = 0

/** Loaded again in the middle of a run, a page is still on the game's step, with itself under it. */
export function stepOff() {
  if (history.state?.[STEP]) history.back()
}

/** For every page: nobody stays on the game's step without the game, whichever way they have come to it. */
export function useNoEmptyStep() {
  useEffect(() => {
    const landed = () => {
      if (!filled) stepOff()
    }
    landed()
    addEventListener('popstate', landed)
    return () => removeEventListener('popstate', landed)
  }, [])
}

/** Once the browser is off the game's step, which it is a moment after the game has left the screen. */
export function afterStep(then: () => void) {
  const soon = () => requestAnimationFrame(() => requestAnimationFrame(then))
  if (history.state?.[STEP]) addEventListener('popstate', soon, { once: true })
  else soon()
}

/** While the game has the whole screen, Escape leaves it, and so does the back button: it is a step of its own in the browser's history. */
export function useWayOut(full: boolean, leave: () => void) {
  const out = useEffectEvent(leave)
  useEffect(() => {
    if (!full) return
    filled++
    if (!history.state?.[STEP]) history.pushState({ [STEP]: true }, '')
    const key = (e: KeyboardEvent) => {
      if (e.code !== 'Escape' || e.repeat || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return
      e.preventDefault()
      // Out of the field first. The run still wants its name.
      if (e.target instanceof HTMLInputElement) e.target.blur()
      else out()
    }
    const back = () => out()
    addEventListener('keydown', key)
    addEventListener('popstate', back)
    return () => {
      removeEventListener('keydown', key)
      removeEventListener('popstate', back)
      filled--
      stepOff()
    }
  }, [full])
}

/** The small window's run, while it waits behind the cover of the game's own page. */
export interface Waiting {
  goOn: () => void
  drop: () => void
}
let now: Waiting | null = null
const ears = new Set<() => void>()
const listen = (f: () => void) => {
  ears.add(f)
  return () => ears.delete(f)
}
export function letWait(run: Waiting | null) {
  now = run
  for (const f of ears) f()
}
export const useWaiting = () => useSyncExternalStore(listen, () => now, () => null)
