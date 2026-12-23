'use client'

import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { Blast, Reloading } from '@/components/run/Blast'
import { Cover } from '@/components/run/Cover'
import { SaveLater } from '@/components/run/PutUp'
import { Corner, EndCard, Exit, MainSite, Name, PauseCard, SOON, SoundCorner, holdPage, soon } from '@/components/run/screens'
import { Ticker } from '@/components/run/Ticker'
import { useRunner } from '@/components/run/useRunner'
import { afterStep, letWait, useWayOut } from '@/components/run/wayOut'
import type { Life } from './life'
import '@/components/run/run.css'

interface Props {
  open: boolean
  /** This is the game's own page. A run that waits goes on there, over the whole screen. */
  page: boolean
  /** The end of a round has the whole screen. */
  covered: boolean
  life: RefObject<Life | null>
  /** `back`: the keyboard goes back to the bubble. */
  onClose: (back: boolean) => void
  onWaits: (waits: boolean) => void
  onFull: (full: boolean) => void
  onAway: () => void
}

/**
 * The game in a small window, as if it were somebody to chat with. It runs for
 * as long as the window has the visitor's attention: a click anywhere else, a
 * closed window or another tab, and it waits. The same run can have the whole
 * screen, and come back.
 */
export default function GameWindow({ open, page, covered, life, onClose, onWaits, onFull, onAway }: Props): ReactNode {
  const router = useRouter()
  const den = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const ticker = useRef<HTMLDivElement>(null)
  const mouth = useRef<HTMLElement>(null)
  const play = useRef<HTMLButtonElement>(null)
  const seat = useRef<HTMLElement>(null)
  const { game, again, stage, ending, muted, best, shot, jammed, start, show, leave, goOn, rest, settle, silence, recall, hands, font } = useRunner({ box, canvas, ticker, mouth, den })
  const [asked, setFull] = useState(false)
  /** On the game's own page: not in front. A run that somebody left there waits behind that page's cover. */
  const [out, setOut] = useState(page)

  const live = stage === 'run' || stage === 'pause'
  const on = stage !== 'show'
  // On the game's own page a run from here has the whole screen or none at all. One that was over before stays behind.
  const [was, setWas] = useState(page)
  if (was !== page) {
    setWas(page)
    setOut(page && !live)
    setFull(false)
  }
  const full = on && (page ? !out : asked && open)
  const shown = full || (open && !page)

  // ------------------------------------------------------------------ opening and closing

  useEffect(() => {
    if (!shown) return
    recall()
    soon()
    // RUN, or the run that waits.
    const first = requestAnimationFrame(() => (play.current ?? box.current)?.focus({ preventScroll: true }))
    return () => {
      cancelAnimationFrame(first)
      rest()
    }
    // Another page behind it: the browser may have put the keyboard there.
  }, [shown, page, rest, recall])

  useEffect(() => onWaits(live && !shown), [live, shown, onWaits])
  useEffect(() => onFull(full), [full, onFull])
  useEffect(() => {
    if (!page || !out) return
    if (stage === 'over') show()
    if (!live) return
    letWait({ goOn: () => goOn(() => setOut(false)), drop: show })
    return () => letWait(null)
  }, [page, out, live, stage, goOn, show])
  useEffect(() => {
    if (jammed) play.current?.focus({ preventScroll: true })
  }, [jammed])

  /** Out of the way. A run waits in there; one that is over makes room for the cover. */
  const minimise = useCallback(() => {
    setFull(false)
    if (stage === 'over') show()
    else rest()
    onClose(true)
  }, [stage, show, rest, onClose])

  /** The whole screen, or back out of it, in the middle of a run: it waits while the page changes around it. */
  const stretch = useCallback(
    (to: boolean) => {
      if (stage === 'show') {
        onClose(false)
        router.push('/run')
        return
      }
      if (page) {
        // There is no small window here, but a cover with a button to go on.
        leave()
        setOut(true)
        requestAnimationFrame(() => document.querySelector<HTMLElement>('.run-place .run-go')?.focus({ preventScroll: true }))
        return
      }
      game.current?.pause()
      setFull(to)
      requestAnimationFrame(() => (again.current ?? box.current)?.focus({ preventScroll: true }))
    },
    [stage, page, leave, game, again, router, onClose],
  )
  useWayOut(full, () => stretch(false))

  // The strip on top is higher where a phone has a notch, and the page behind stays put.
  useEffect(() => {
    if (!on || !shown) return
    settle(full)
    if (full) return holdPage(den.current)
  }, [on, shown, full, settle])

  // -------------------------------------------------------------- whose turn it is

  // Whoever clicks on the page, or tabs out to it, isn't playing any more.
  useEffect(() => {
    if (!shown || full) return
    const root = den.current!
    let outside = false
    const press = (e: Event) => {
      outside = !(e.target instanceof Node && root.contains(e.target))
      if (outside) rest()
    }
    const left = () =>
      setTimeout(() => {
        const now = document.activeElement
        if (root.contains(now) || !document.hasFocus()) return
        // A button that has just gone away takes the keyboard with it. That is nobody leaving.
        if ((now === document.body || !now) && !outside) box.current?.focus({ preventScroll: true })
        else rest()
      })
    document.addEventListener('pointerdown', press, true)
    root.addEventListener('focusout', left)
    return () => {
      document.removeEventListener('pointerdown', press, true)
      root.removeEventListener('focusout', left)
    }
  }, [shown, full, rest])

  useEffect(() => {
    if (covered && !full) rest()
  }, [covered, full, rest])

  const keys = (e: KeyboardEvent) => {
    // Over the whole screen it only leads back to here.
    if (full || e.key !== 'Escape' || e.repeat) return
    e.stopPropagation()
    // Out of the field first, as over the whole screen.
    if (e.target instanceof HTMLInputElement) box.current?.focus({ preventScroll: true })
    else minimise()
  }

  // ------------------------------------------------------------------ John, up there

  const up = shown && !full
  useEffect(() => {
    life.current?.seat(up ? seat.current : null)
  }, [up, life])
  useEffect(() => {
    if (!up) return
    if (stage === 'run' || shot) life.current?.dive()
    else life.current?.surface()
  }, [up, stage, shot, life])
  useEffect(() => {
    const watch = new ResizeObserver(() => life.current?.moved())
    watch.observe(den.current!)
    return () => watch.disconnect()
  }, [life])

  return (
    <div ref={den} role="dialog" aria-label="John Wicked, the game" className={full ? 'jw full' : 'jw'} aria-modal={full || undefined} hidden={!shown} onKeyDown={keys} onFocus={soon} onPointerEnter={soon}>
      {!full && (
        <div className="jw-bar">
          <b>John Wicked</b>
          <i ref={seat} />
          <SoundCorner muted={muted} onClick={silence} />
          {stage === 'run' && <Pause onClick={() => game.current?.pause()} />}
          <Corner label="Full screen" onClick={() => stretch(true)}>
            <path d="M4.5 9.5v-5h5M19.5 14.5v5h-5M4.5 4.5l6 6M19.5 19.5l-6-6" />
          </Corner>
          <Corner label={live ? 'Close. Your run waits for you' : 'Close'} onClick={minimise}>
            <path d="M5 7.5l7 8 7-8" strokeWidth="3" />
          </Corner>
        </div>
      )}
      <div ref={box} tabIndex={-1} className={full ? 'run-stage full' : 'run-stage'} data-stage={stage} {...hands} onContextMenu={e => on && e.preventDefault()}>
        <canvas ref={canvas} role="img" aria-label="The bagholder running along a candlestick chart, with a spark burning up the fuse behind." />

        {stage === 'show' && (
          <div className="jw-start">
            <Cover mouth={mouth} />
            <h2 className="run-title">
              <Name />
            </h2>
            <p className="run-line-one">They rugged his dog.</p>
            <div className="jw-begin">
              <button ref={play} type="button" onClick={start} {...SOON} className="run-go">
                Run
              </button>
              {jammed ? (
                <p role="alert" className="run-jam">
                  It jammed. Press Run again.
                </p>
              ) : (
                best > 0 && (
                  <p className="jw-best">
                    Your ATH <b>{best.toLocaleString('en-US')}</b>
                  </p>
                )
              )}
              <SaveLater />
            </div>
            <p className="jw-how">
              <span className="run-keys">
                <kbd>Space</kbd> jump <kbd>Down</kbd> slide <kbd>F</kbd> fire
              </span>
              <span className="run-taps">
                <kbd>Tap</kbd> jump <kbd>Swipe down</kbd> slide
              </span>
              <button type="button" onClick={onAway}>
                Put John away
              </button>
            </p>
          </div>
        )}

        {shot && (shot === 'calm' ? <Reloading plain /> : <Blast shot={shot} />)}

        {on && <Ticker ref={ticker} />}

        {full && (
          <div className="run-corners">
            {page && stage !== 'run' && <MainSite />}
            <SoundCorner muted={muted} onClick={silence} />
            {stage === 'run' && <Pause onClick={() => game.current?.pause()} />}
            <Exit label={page ? 'Exit the game' : 'Exit to the small window'} onClick={() => stretch(false)} />
          </div>
        )}

        {stage === 'pause' && <PauseCard />}

        {stage === 'over' && ending && (
          <EndCard
            ending={ending}
            again={again}
            font={font}
            onAgain={start}
            onBoard={() => {
              afterStep(() => (page ? document.getElementById('board')?.scrollIntoView({ block: 'start' }) : router.push('/run#board')))
              setFull(false)
              show()
              onClose(false)
            }}
          />
        )}
      </div>
      <p className="sr-only" role="status">
        {ending && stage === 'over' ? `Got wicked. ${ending.words} ${ending.score} SOLAMIs, ${ending.candles} candles held.` : ''}
      </p>
    </div>
  )
}

function Pause({ onClick }: { onClick: () => void }) {
  return (
    <Corner label="Pause" onClick={onClick}>
      <path d="M8.5 5v14M15.5 5v14" strokeWidth="3.4" />
    </Corner>
  )
}
