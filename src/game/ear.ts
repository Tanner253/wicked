import { saved } from './memory'

/**
 * The way to the speaker, opened inside the press itself: browsers allow it
 * nowhere else, and an iPhone not even a moment later. The game may still be on
 * its way by then, so this waits for it. Nothing for somebody who plays muted.
 */
export function openEar(): AudioContext | undefined {
  if (saved().muted) return
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctx) return
  const ear = new Ctx()
  // Where it is refused, the game asks again with the next press.
  ear.resume().catch(() => {})
  return ear
}
