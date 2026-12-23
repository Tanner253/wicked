'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { courseAhead } from '@/game/post'
import { rivalIn } from '@/game/rival'
import { Blast, Reloading } from './Blast'
import { Cover } from './Cover'
import { SaveLater } from './PutUp'
import { Corner, EndCard, Exit, HowTo, MainSite, Name, PauseCard, SOON, SoundCorner, holdPage, soon } from './screens'
import { Ticker } from './Ticker'
import { useRunner } from './useRunner'
import { afterStep, useWaiting, useWayOut } from './wayOut'
import './run.css'

/**
 * The game's frame: the start and end screens, and the buttons. The game
 * itself is only fetched when somebody is about to play, so looking at the
 * cover costs no more than the cover.
 */
export function BagRunner() {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const ticker = useRef<HTMLDivElement>(null)
  const mouth = useRef<HTMLElement>(null)
  const play = useRef<HTMLButtonElement>(null)
  const { game, again, stage, ending, muted, best, shot, jammed, start, leave, goOn, settle, silence, recall, hands, font } = useRunner({ box, canvas, ticker, mouth })
  /** What the run in this page's address scored. */
  const [beat, setBeat] = useState(0)
  /** Somebody has left in the middle of a run. It waits behind the cover. */
  const [out, setOut] = useState(false)
  /** The same, for a run that was begun in the small window. */
  const other = useWaiting()
  const mine = out && stage !== 'show'
  const waits = mine || !!other

  useEffect(() => {
    const first = requestAnimationFrame(() => {
      setBeat(rivalIn(location.pathname)?.score ?? 0)
      // So that the first run of a visit can win a prize too.
      courseAhead()
    })
    return () => {
      cancelAnimationFrame(first)
      setOut(leave())
    }
  }, [leave])

  // While a run is on, the game has the whole screen and the page behind it stays put.
  const full = stage !== 'show' && !out
  useEffect(() => {
    if (!full) return
    settle(true)
    return holdPage(box.current!.parentElement)
  }, [full, settle])

  /** Out of the full screen, to the page and its menu. A run that isn't over waits there. */
  const away = useCallback(() => {
    setOut(leave())
    requestAnimationFrame(() => play.current?.focus({ preventScroll: true }))
  }, [leave])
  // From the shot on: behind it the game is on its way, and that may take a while.
  useWayOut(full || !!shot, away)

  const begin = () => {
    other?.drop()
    setOut(false)
    void start()
  }

  const toBoard = useCallback(() => {
    afterStep(() => {
      document.getElementById('board')?.scrollIntoView({ block: 'start' })
      // The keyboard goes there too, and whoever listens hears the title.
      document.getElementById('board-title')?.focus({ preventScroll: true })
    })
    setOut(leave())
  }, [leave])

  // The button that said so has lost the keyboard to the game that didn't come.
  useEffect(() => {
    if (jammed) play.current?.focus({ preventScroll: true })
  }, [jammed])

  return (
    <section aria-labelledby="run-title" className="run-place">
      <div ref={box} className={full ? 'run-stage full' : 'run-stage'} data-stage={full ? stage : 'show'} {...(full && hands)} onContextMenu={e => full && e.preventDefault()}>
        <canvas ref={canvas} role="img" aria-label="The bagholder running along a candlestick chart, with a spark burning up the fuse behind." />

        {!full && (
          <div className="run-start">
            <Cover mouth={mouth} />
            <div className="run-say">
              <h1 id="run-title" className="run-title">
                <Name />
              </h1>
              <p className="run-line-one">They rugged his dog.</p>
              <p className="run-line-two">The dog is fine. The coin is not.</p>
              <div className="run-begin">
                <button
                  ref={play}
                  type="button"
                  onClick={mine ? () => goOn(() => setOut(false)) : (other?.goOn ?? begin)}
                  {...SOON}
                  onFocus={() => {
                    soon()
                    recall()
                  }}
                  className="run-go"
                >
                  {waits ? 'Go on' : 'Run'}
                </button>
                {waits && (
                  <button type="button" onClick={begin} className="run-fresh">
                    New run
                  </button>
                )}
                {jammed && (
                  <p role="alert" className="run-jam">
                    It jammed. Press Run again.
                  </p>
                )}
                {!jammed && <SaveLater />}
                {(beat > 0 || best > 0) && (
                  <p className="run-marks">
                    {beat > 0 && (
                      <span>
                        To beat: <b>{beat.toLocaleString('en-US')}</b>
                      </span>
                    )}
                    {best > 0 && (
                      <span>
                        Your ATH: <b>{best.toLocaleString('en-US')}</b>
                      </span>
                    )}
                  </p>
                )}
              </div>
            </div>
            <HowTo />
          </div>
        )}

        {shot && (shot === 'calm' ? <Reloading plain /> : <Blast shot={shot} />)}

        {full && <Ticker ref={ticker} />}

        {full && (
          <div className="run-corners">
            {stage !== 'run' && <MainSite />}
            <SoundCorner muted={muted} onClick={silence} />
            {stage === 'run' && (
              <Corner label="Pause" onClick={() => game.current?.pause()}>
                <path d="M8.5 5v14M15.5 5v14" strokeWidth="3.4" />
              </Corner>
            )}
            <Exit label="Exit the game" onClick={away} />
          </div>
        )}

        {full && stage === 'pause' && <PauseCard />}

        {stage === 'over' && ending && <EndCard ending={ending} again={again} font={font} onAgain={begin} onBoard={toBoard} />}
      </div>
      <p className="sr-only" role="status">
        {ending && stage === 'over' ? `Got wicked. ${ending.words} ${ending.score} SOLAMIs, ${ending.candles} candles held.` : ''}
      </p>
    </section>
  )
}
