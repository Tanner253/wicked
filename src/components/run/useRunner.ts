'use client'

import { useCallback, useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { openEar } from '@/game/ear'
import type { Ending, Game, Stage } from '@/game/game'
import { save, saved } from '@/game/memory'
import { runOver } from '@/game/post'
import { GROW_MS, TEAR_MS, aim, type Shot } from './Blast'
import { load, painted, wait } from './screens'

/** Long enough that a last frantic press doesn't skip the end card. */
const AGAIN_MS = 450
/** The keys are hit faster than fingers find a button: they get it a little later. */
const CARD_MS = 700

/** The parts of the page the game is played in. */
interface Parts {
  /** What the game fills, and what the fingers are on. */
  box: RefObject<HTMLElement | null>
  canvas: RefObject<HTMLCanvasElement | null>
  /** The strip along the top that the game keeps clear of. */
  ticker: RefObject<HTMLElement | null>
  /** Where the shot on the cover comes from. */
  mouth: RefObject<HTMLElement | null>
  /** The small window, if it is played in one: its keys count only in there. */
  den?: RefObject<HTMLElement | null>
}

function fit(game: Game | null, den: Parts['den'], ticker: Parts['ticker']) {
  if (!game) return
  game.den = den?.current ?? null
  game.headroom(ticker.current?.getBoundingClientRect().height ?? 0)
}

const justOver = (since: number) => performance.now() - since < AGAIN_MS
/** Whatever start is on its way: it doesn't arrive any more. */
const callOff = (turn: RefObject<number>) => void turn.current++

function hide(game: Game | null, den: Parts['den']) {
  if (!game?.leave()) return false
  // A window has a place of its own for a run that waits.
  game.behind = !den
  return true
}

/** The run that waits on a page nobody is on. There is one at the most. */
let kept: Game | null = null
function keep(game: Game | null) {
  if (kept !== game) kept?.destroy()
  kept = game
}

function resume(game: Game | null, box: Parts['box'], den: Parts['den']) {
  const place = box.current
  if (!game || !place) return
  const { width, height } = place.getBoundingClientRect()
  game.resize(width, height)
  if (den) place.focus({ preventScroll: true })
  game.resume()
}

/**
 * One game in one place on a page: from the press of RUN, through the shot
 * that hides the wait, to the file on him at the end. The game is fetched and
 * made with the first press and no sooner.
 */
export function useRunner({ box, canvas, ticker, mouth, den }: Parts) {
  const game = useRef<Game | null>(null)
  const firing = useRef(false)
  /** Counts the starts, and what called one off. One that isn't the latest any more goes no further. */
  const turn = useRef(0)
  /** When the last run ended. */
  const ended = useRef(0)
  const again = useRef<HTMLButtonElement>(null)
  const [stage, setStage] = useState<Stage>('show')
  const [ending, setEnding] = useState<Ending | null>(null)
  const [muted, setMuted] = useState(false)
  const [best, setBest] = useState(0)
  /** The shot between the cover and the game. 'calm' is for reduced motion: it only waits. */
  const [shot, setShot] = useState<Shot | 'calm' | null>(null)
  const [jammed, setJammed] = useState(false)

  /** Another tab, or the other place on this one, may have changed them. */
  const recall = useCallback(() => {
    const { muted, best } = saved()
    setMuted(muted)
    setBest(best)
    const sound = game.current?.sound
    if (sound && sound.muted !== muted) sound.mute(muted)
  }, [])

  useEffect(() => {
    // Two pages have the game (app/run). The run that waited here has made room for one that waits there.
    if (!den && game.current && game.current !== kept) game.current = null
    const first = requestAnimationFrame(() => {
      if (!game.current) setStage('show')
      recall()
    })
    // Behind the cover the game keeps the size it had in the run.
    const watch = new ResizeObserver(([entry]) => {
      if (game.current && game.current.stage !== 'show' && !game.current.behind) game.current.resize(entry.contentRect.width, entry.contentRect.height)
    })
    if (box.current) watch.observe(box.current)
    return () => {
      cancelAnimationFrame(first)
      watch.disconnect()
      callOff(turn)
      firing.current = false
      setEnding(null)
      setShot(null)
      setJammed(false)
      // The page is kept for when somebody comes back, and so is a run that isn't over.
      if (!den && hide(game.current, den)) return keep(game.current)
      game.current?.destroy()
      game.current = null
      setStage('show')
    }
  }, [box, den, recall])

  useEffect(() => {
    // Whoever is typing somewhere else on the page by now keeps the keyboard.
    if (!ending) return
    // Not at once: the last jumps of a run would press it. Nor out of the hands of somebody who is already on the card.
    const later = setTimeout(() => {
      const card = again.current?.closest('.run-end')
      if (!game.current?.away && !card?.contains(document.activeElement)) again.current?.focus({ preventScroll: true })
    }, CARD_MS)
    return () => clearTimeout(later)
  }, [ending])

  /** The first press makes the game, with a way to be heard that was opened inside the press. */
  const ready = useCallback(
    async (ear: AudioContext | undefined, off: () => boolean) => {
      const { Game } = await load()
      if (!canvas.current || off()) throw new Error('left')
      const made = (game.current ??= new Game(
        canvas.current,
        {
          stage: to => {
            setStage(to)
            if (to === 'run') setEnding(null)
          },
          ending: e => {
            ended.current = performance.now()
            runOver(e.score, e.run, e.seconds)
            setEnding(e)
            setBest(e.best)
          },
        },
        null,
        ear,
      ))
      if (process.env.NODE_ENV !== 'production') Object.assign(window, { bagRunner: made })
      return made
    },
    [canvas],
  )

  const start = async () => {
    // The key that starts the run must not press the button again as the first jump.
    if (den) box.current?.focus({ preventScroll: true })
    else if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    // Nor may the last frantic press of the run before.
    if (firing.current || justOver(ended.current)) return
    recall()
    // On its own page, a run that waits behind the cover makes room for the new one.
    if (game.current?.away && !den) game.current.show()
    if (game.current && game.current.stage !== 'show') return game.current.start()
    firing.current = true
    const mine = ++turn.current
    const off = () => turn.current !== mine
    const ear = game.current ? undefined : openEar()
    game.current?.sound.wake()
    const calm = !mouth.current || matchMedia('(prefers-reduced-motion: reduce)').matches
    setJammed(false)
    setShot(calm ? 'calm' : aim(mouth.current!, den ? box.current : null))
    const up = wait(calm ? 0 : GROW_MS)
    try {
      // Once the shot has been handed to the browser it goes on by itself, however busy the page is with making the game.
      if (!calm) await painted()
      if (off()) return void ear?.close()
      const made = await ready(ear, off)
      await up
      if (off()) return
      // The game is sized for its place once, and the first and heaviest frame is drawn: all behind the sheet.
      flushSync(() => made.start(true))
      const { width, height } = box.current!.getBoundingClientRect()
      settle(!den)
      made.resize(width, height)
      if (!calm) {
        await painted()
        if (off()) return
        setShot(s => (s && s !== 'calm' ? { ...s, open: true } : null))
      }
      // Gone somewhere else while it was on its way: then the run waits before it has begun.
      if (den && !den.current?.contains(document.activeElement)) made.rest()
      else {
        made.go()
        if (document.hidden || !document.hasFocus()) made.pause()
      }
      if (!calm) await wait(TEAR_MS)
    } catch {
      void ear?.close()
      if (off()) return
      setJammed(true)
    }
    if (off()) return
    setShot(null)
    firing.current = false
  }

  /** Back to the cover. */
  const show = useCallback(() => {
    game.current?.show()
    setEnding(null)
  }, [])

  /** Out of the full screen. True if there is a run that waits: it can go on. */
  const leave = useCallback(() => {
    callOff(turn)
    firing.current = false
    setShot(null)
    setEnding(null)
    return hide(game.current, den)
  }, [den])

  /** The run that waited goes on. `ready` makes its place on the page again. */
  const goOn = useCallback(
    (ready: () => void) => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      flushSync(ready)
      resume(game.current, box, den)
    },
    [box, den],
  )

  /** Somebody is busy with something else on the page. */
  const rest = useCallback(() => game.current?.rest(), [])

  /** `alone`: it has the whole screen, and every key is meant for it. */
  const settle = useCallback((alone: boolean) => fit(game.current, alone ? undefined : den, ticker), [den, ticker])

  const silence = () => {
    if (game.current) game.current.mute(!muted)
    else save({ muted: !muted })
    setMuted(!muted)
  }

  /** Where that is in the game's own picture. */
  const at = (e: PointerEvent): [number, number] => {
    const r = box.current?.getBoundingClientRect()
    return [e.clientX - (r?.left ?? 0), e.clientY - (r?.top ?? 0)]
  }
  const up = (e: PointerEvent) => game.current?.pointerUp(e.pointerId)
  const hands = {
    onPointerDown: (e: PointerEvent) => {
      if (!game.current || game.current.stage === 'show') return
      // Beside a field that is being typed in, a tap puts the keyboard away. It doesn't throw the run away.
      const typing = document.activeElement
      if (typing instanceof HTMLInputElement && e.currentTarget.contains(typing)) return typing.blur()
      // In a small window a finger or a mouse is soon let go of outside it.
      if (den) e.currentTarget.setPointerCapture(e.pointerId)
      if (e.button === 0 || e.button === 2) game.current?.pointerDown(e.pointerId, ...at(e), e.pointerType === 'mouse', e.button === 2)
    },
    onPointerMove: (e: PointerEvent) => game.current?.pointerMove(e.pointerId, ...at(e)),
    onPointerUp: up,
    onPointerCancel: up,
  }

  /** What the picture for a share is written in. */
  const font = useCallback(() => (canvas.current ? getComputedStyle(canvas.current) : null), [canvas])

  return { game, again, stage, ending, muted, best, shot, jammed, start, show, leave, goOn, rest, settle, silence, recall, hands, font }
}
