'use client'

import { useSyncExternalStore } from 'react'
import type { SiteBand } from './site-band'
import type { Tune } from './tune'

/**
 * The switch for the site's music: off until somebody presses it, and kept in
 * this browser. Browsers allow no sound before a press, so for somebody who
 * left it on it starts with their first one.
 */

const KEY = 'wicked.music'

interface State {
  on: boolean
  /** What is playing. Null while nothing is. */
  tune: Tune | null
}
const OFF: State = { on: false, tune: null }

let state = OFF
let ear: AudioContext | null = null
let band: SiteBand | null = null
const loud = new Set<string>()
const listeners = new Set<() => void>()

function set(change: Partial<State>) {
  state = { ...state, ...change }
  for (const told of listeners) told()
}

/** Only from a press. The way to the speaker has to be opened inside it; the band may come a moment later. */
function start() {
  if (!ear) {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctx) return set({ on: false })
    ear = new Ctx()
  }
  // Refused: the next press asks again.
  ear.resume().catch(() => {})
  if (band) return band.play(true)
  import('./site-band').then(
    m => {
      band ??= new m.SiteBand(ear!, tune => set({ tune }))
      band.hush(loud.size > 0)
      band.play(state.on)
    },
    () => set({ on: false }),
  )
}

export function toggleMusic() {
  const on = !state.on
  set({ on })
  try {
    if (on) localStorage.setItem(KEY, 'on')
    else localStorage.removeItem(KEY)
  } catch {}
  if (on) start()
  else band?.play(false)
}

/** The band waits while something else on the page is making a sound. */
export function hushMusic(who: string, on: boolean) {
  if (on) loud.add(who)
  else loud.delete(who)
  band?.hush(loud.size > 0)
}

const PRESSES = ['pointerup', 'keydown'] as const
const pressed = () => {
  if (state.on && ear?.state !== 'running') return start()
  for (const what of PRESSES) removeEventListener(what, pressed, true)
}

function subscribe(told: () => void) {
  if (listeners.size === 0 && !state.on) {
    let left = false
    try {
      left = localStorage.getItem(KEY) === 'on'
    } catch {}
    if (left) {
      state = { ...state, on: true }
      for (const what of PRESSES) addEventListener(what, pressed, true)
      queueMicrotask(told)
    }
  }
  listeners.add(told)
  return () => void listeners.delete(told)
}

export const useMusic = (): State => useSyncExternalStore(subscribe, () => state, () => OFF)
