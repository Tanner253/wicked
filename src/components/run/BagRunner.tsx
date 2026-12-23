'use client'

import Link from 'next/link'
import { Fragment, useCallback, useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react'
import { flushSync } from 'react-dom'
import type { Bar, Ending, Game, Stage } from '@/game/game'
import { openEar } from '@/game/ear'
import { saved } from '@/game/memory'
import { courseAhead } from '@/game/post'
import { rivalIn } from '@/game/rival'
import { xIntent } from '@/lib/share'
import { sharePicture } from '@/lib/share-picture'
import { SITE_URL } from '@/lib/site'
import { Blast, GROW_MS, Reloading, TEAR_MS, aim, type Shot } from './Blast'
import { Cover } from './Cover'
import { PutUp } from './PutUp'
import { Ticker } from './Ticker'
import './run.css'

/** An icon button in the corner of the game. It swallows its own taps, so none of them is a jump. */
function Corner({ label, onClick, pressed, children }: { label: string; onClick: () => void; pressed?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={pressed} onPointerDown={e => e.stopPropagation()} onClick={onClick} className="run-corner">
      <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2.2">
        {children}
      </svg>
    </button>
  )
}

/** Eleven flat spikes, for where it went off. */
const STAR = Array.from({ length: 22 }, (_, i) => {
  const a = (i / 22) * Math.PI * 2
  const far = i % 2 ? 5.4 : [12, 9.6, 11.4][(i / 2) % 3]
  return `${(Math.cos(a) * far).toFixed(1)} ${(Math.sin(a) * far).toFixed(1)}`
}).join('L')

/** The run just ended, as a chart: how much fuse was left, candle by candle. It always ends the same way. */
function FuseChart({ bars }: { bars: Bar[] }) {
  const [w, h] = [300, 64]
  const step = 288 / Math.max(18, bars.length)
  const y = (v: number) => 4 + (1 - v) * (h - 10)
  const end = bars.length - 1
  return (
    <figure className="run-fuse">
      <svg viewBox={`0 0 ${w} ${h}`} className="block h-auto w-full" role="img" aria-label="How much fuse was left during the run">
        {[0.25, 0.5, 0.75].map(v => (
          <path key={v} d={`M0 ${y(v)}H${w}`} stroke="currentColor" strokeWidth="0.8" strokeDasharray="1 4" opacity="0.5" />
        ))}
        <path d={`M0 ${h - 1}H${w}`} stroke="currentColor" strokeWidth="2" />
        <g className="run-burn">
          {bars.map((b, i) => {
            const ink = i === end ? 'var(--color-red)' : b.close >= b.open ? 'var(--color-accent)' : 'currentColor'
            const x = i * step
            const [top, tall] = [y(Math.max(b.open, b.close)), Math.max(3.4, Math.abs(y(b.open) - y(b.close)))]
            return (
              <g key={i} fill={ink}>
                <rect x={x + step / 2 - 0.8} y={y(b.high)} width="1.6" height={y(b.low) - y(b.high)} />
                <rect x={x + step * 0.13} y={top} width={step * 0.74} height={tall} />
              </g>
            )
          })}
        </g>
        {end > 0 && (
          <g transform={`translate(${(end + 0.5) * step} ${h - 10})`}>
            <g className="run-bang">
              <path d={`M${STAR}Z`} fill="currentColor" stroke="currentColor" strokeWidth="3" transform="scale(1.12)" />
              <path d={`M${STAR}Z`} fill="var(--color-red)" />
              <circle r="3" fill="var(--color-amber)" />
            </g>
          </g>
        )}
      </svg>
      <figcaption>Exhibit A. Your fuse, start to finish.</figcaption>
    </figure>
  )
}

/** His mark: a red blindfold round the O, knotted behind, its two tails flying off the page. */
function Blindfold() {
  return (
    <svg viewBox="0 0 240 70" aria-hidden className="run-blindfold">
      <path className="rim" d="M166 24C132 4 108 38 72 26S24 6 0 16l5 13c24-9 40 12 68 14s56-20 94-5zM166 28C140 38 122 64 86 58S46 42 20 60l9 10c22-14 30 0 58 0s58-18 82-30z" />
      <path d="M166 24C132 4 108 38 72 26S24 6 0 16l5 13c24-9 40 12 68 14s56-20 94-5z" />
      <path d="M166 28C140 38 122 64 86 58S46 42 20 60l9 10c22-14 30 0 58 0s58-18 82-30z" />
      <path className="rim" d="M168 17q36 5 72 0v25q-36 5-72 0z" />
      <path d="M168 17q36 5 72 0v25q-36 5-72 0z" />
      <path className="knot" d="M158 13l15 3-1 28-14 3c-6-10-6-24 0-34z" />
    </svg>
  )
}

const HOME = SITE_URL.replace(/^https?:\/\//, '')

/** Shares the run with its picture in the post: through the phone's own share sheet, or ready to paste on a computer. */
function ShareRun({ ending, font }: { ending: Ending; font: () => CSSStyleDeclaration | null }) {
  const [copied, setCopied] = useState(false)
  // Drawn as soon as the run is over: once the button is pressed it is too late to start.
  const picture = useRef<Blob | null>(null)
  const [url, setUrl] = useState(`${SITE_URL}/run`)
  useEffect(() => {
    let gone = false
    const style = font()
    void import('@/game/picture').then(async ({ drawCard, cardId }) => {
      if (gone) return
      setUrl(`${SITE_URL}/run/${cardId(ending.picture)}`)
      const made = style && (await drawCard(ending.picture, style.fontFamily, style.getPropertyValue('--font-jetbrains') || 'monospace', HOME).catch(() => null))
      if (!gone) picture.current = made
    })
    return () => {
      gone = true
    }
  }, [ending, font])

  const post = xIntent(ending.share, url)
  const share = async (e: MouseEvent) => {
    if (!picture.current) return
    e.preventDefault()
    const how = await sharePicture(picture.current, ending.share, url)
    if (how === 'sheet') return
    setCopied(how === 'copied')
    window.open(post, '_blank', 'noopener')
  }
  return (
    <a href={post} target="_blank" rel="noopener noreferrer" onClick={share} className="run-share">
      Share on X
      {copied && (
        <span role="status" className="run-copied">
          Picture copied. Paste it into the post.
        </span>
      )}
    </a>
  )
}

let code: Promise<typeof import('@/game/game')> | null = null
/** The game's code, fetched once. After a bad connection it is asked for again. */
const load = () =>
  (code ??= import('@/game/game').catch(e => {
    code = null
    throw e
  }))
/** Somebody is about to play: it can be on its way before the button is down. */
const soon = () => {
  void load().catch(() => {})
  courseAhead()
}
const SOON = { onPointerEnter: soon, onPointerDown: soon, onTouchStart: soon, onFocus: soon }

/** Marks the game's own step in the browser's history. */
const STEP = 'john'

const wait = (ms: number) => new Promise(done => setTimeout(done, ms))
/** Once what is on the page now has been painted. */
const painted = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))

/**
 * The game's frame: the start and end screens, and the buttons. The game
 * itself is only fetched when somebody is about to play, so looking at the
 * cover costs no more than the cover.
 */
export function BagRunner() {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const ticker = useRef<HTMLDivElement>(null)
  const game = useRef<Game | null>(null)
  const mouth = useRef<HTMLElement>(null)
  const firing = useRef(false)
  const again = useRef<HTMLButtonElement>(null)
  const play = useRef<HTMLButtonElement>(null)
  const [stage, setStage] = useState<Stage>('show')
  const [ending, setEnding] = useState<Ending | null>(null)
  const [muted, setMuted] = useState(false)
  const [best, setBest] = useState(0)
  /** What the run in this page's address scored. */
  const [beat, setBeat] = useState(0)
  /** The shot between the cover and the game. 'calm' is for reduced motion: it only waits. */
  const [shot, setShot] = useState<Shot | 'calm' | null>(null)
  const [jammed, setJammed] = useState(false)
  /** Somebody has left in the middle of a run. It waits behind the cover. */
  const [out, setOut] = useState(false)

  useEffect(() => {
    const first = requestAnimationFrame(() => {
      // Loaded again in the middle of a run: the browser is still on the game's step, with the page under it.
      if (history.state?.[STEP]) history.back()
      setMuted(saved().muted)
      setBest(saved().best)
      setBeat(rivalIn(location.pathname)?.score ?? 0)
      // So that the first run of a visit can win a prize too.
      courseAhead()
    })
    // Behind the cover the game keeps the size it had in the run.
    const watch = new ResizeObserver(([entry]) => {
      if (game.current && game.current.stage !== 'show' && !game.current.away) game.current.resize(entry.contentRect.width, entry.contentRect.height)
    })
    if (box.current) watch.observe(box.current)
    return () => {
      cancelAnimationFrame(first)
      watch.disconnect()
      game.current?.destroy()
      game.current = null
      // The page may be kept for when somebody comes back. The game that was on it isn't.
      setStage('show')
      setEnding(null)
      setOut(false)
    }
  }, [])

  // While a run is on, the game has the whole screen and the page behind it stays put.
  const full = stage !== 'show' && !out
  useEffect(() => {
    if (!full) return
    game.current?.headroom(ticker.current?.getBoundingClientRect().height ?? 0)
    const { overflow } = document.documentElement.style
    document.documentElement.style.overflow = 'hidden'
    return () => {
      document.documentElement.style.overflow = overflow
    }
  }, [full])

  useEffect(() => {
    if (ending) again.current?.focus({ preventScroll: true })
  }, [ending])

  /** The first press makes the game, with a way to be heard that was opened inside the press. */
  const ready = useCallback(async (ear?: AudioContext) => {
    const { Game } = await load()
    if (!canvas.current) throw new Error('left')
    const made = (game.current ??= new Game(
      canvas.current,
      {
        stage: to => {
          setStage(to)
          if (to === 'run') setEnding(null)
        },
        ending: e => {
          setEnding(e)
          setBest(e.best)
        },
      },
      null,
      ear,
    ))
    if (process.env.NODE_ENV !== 'production') Object.assign(window, { bagRunner: made })
    return made
  }, [])

  const start = useCallback(async () => {
    // The key that starts the run must not press the button again as the first jump.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    if (firing.current) return
    // One that waits makes room for the new one.
    if (game.current?.away) game.current.show()
    else if (game.current && game.current.stage !== 'show') return game.current.start()
    setOut(false)
    firing.current = true
    const ear = game.current ? undefined : openEar()
    game.current?.sound.wake()
    const calm = !mouth.current || matchMedia('(prefers-reduced-motion: reduce)').matches
    setJammed(false)
    setShot(calm ? 'calm' : aim(mouth.current!))
    const up = wait(calm ? 0 : GROW_MS)
    try {
      // Once the shot has been handed to the browser it goes on by itself, however busy the page is with making the game.
      if (!calm) await painted()
      const made = await ready(ear)
      await up
      // The stage becomes the whole screen, the game is sized for it once, and the first and heaviest frame is drawn: all behind the sheet.
      flushSync(() => made.start(true))
      const { width, height } = box.current!.getBoundingClientRect()
      made.headroom(ticker.current?.getBoundingClientRect().height ?? 0)
      made.resize(width, height)
      if (!calm) {
        await painted()
        setShot(s => (s && s !== 'calm' ? { ...s, open: true } : null))
      }
      made.go()
      if (!calm) await wait(TEAR_MS)
    } catch {
      void ear?.close()
      setJammed(true)
    }
    setShot(null)
    firing.current = false
  }, [ready])

  /** Out of the full screen, to the page and its menu. A run that isn't over waits there. */
  const leave = useCallback(() => {
    setOut(game.current?.leave() ?? false)
    setEnding(null)
    requestAnimationFrame(() => play.current?.focus({ preventScroll: true }))
  }, [])

  const goOn = () => {
    if (!game.current) return
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    flushSync(() => setOut(false))
    const { width, height } = box.current!.getBoundingClientRect()
    game.current.resize(width, height)
    game.current.resume()
  }

  // Escape leaves, and so does the back button: the game is a step of its own in the browser's history.
  useEffect(() => {
    if (!full) return
    if (!history.state?.[STEP]) history.pushState({ [STEP]: true }, '')
    const key = (e: KeyboardEvent) => {
      if (e.code !== 'Escape' || e.repeat || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return
      e.preventDefault()
      leave()
    }
    addEventListener('keydown', key)
    addEventListener('popstate', leave)
    return () => {
      removeEventListener('keydown', key)
      removeEventListener('popstate', leave)
      if (history.state?.[STEP]) history.back()
    }
  }, [full, leave])

  const toBoard = useCallback(() => {
    // Once the page can scroll again, and the browser has taken that step back.
    const look = () => requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById('board')?.scrollIntoView({ block: 'start' })))
    addEventListener('popstate', look, { once: true })
    leave()
  }, [leave])

  const down = (e: PointerEvent) => {
    if (!full) return
    if (e.button === 0 || e.button === 2) game.current?.pointerDown(e.pointerId, e.clientX, e.clientY, e.pointerType === 'mouse', e.button === 2)
  }
  const move = (e: PointerEvent) => game.current?.pointerMove(e.pointerId, e.clientX, e.clientY)
  const up = (e: PointerEvent) => game.current?.pointerUp(e.pointerId)

  return (
    <section aria-labelledby="run-title" className="run-place">
      <div ref={box} className={full ? 'run-stage full' : 'run-stage'} data-stage={full ? stage : 'show'} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onContextMenu={e => full && e.preventDefault()}>
        <canvas ref={canvas} role="img" aria-label="The bagholder running along a candlestick chart, with a spark burning up the fuse behind." />

        {!full && (
          <div className="run-start">
            <Cover mouth={mouth} />
            <div className="run-say">
              <h1 id="run-title" className="run-title">
                <span>
                  J
                  <i>
                    o
                    <Blindfold />
                  </i>
                  hn
                </span>{' '}
                <span>Wicked</span>
              </h1>
              <p className="run-line-one">They rugged his dog.</p>
              <p className="run-line-two">The dog is fine. The coin is not.</p>
              <div className="run-begin">
                <button ref={play} type="button" onClick={out ? goOn : start} {...SOON} className="run-go">
                  {out ? 'Go on' : 'Run'}
                </button>
                {out && (
                  <button type="button" onClick={start} className="run-fresh">
                    New run
                  </button>
                )}
                {jammed && (
                  <p role="alert" className="run-jam">
                    It jammed. Press Run again.
                  </p>
                )}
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
            <ul className="run-how run-keys">
              <li>
                <kbd>Space</kbd> jump, hold to go further
              </li>
              <li>
                <kbd>Down</kbd> slide
              </li>
              <li>
                <kbd>F</kbd> throw or fire
              </li>
              <li>
                <kbd>Space</kbd> again on a wall: kick off
              </li>
              <li>
                <kbd>P</kbd> pause, <kbd>Esc</kbd> leave
              </li>
            </ul>
            <ul className="run-how run-taps">
              <li>
                <kbd>Tap</kbd> jump, hold to go further
              </li>
              <li>
                <kbd>Swipe down</kbd> slide
              </li>
              <li>
                <kbd>Red button</kbd> throw or fire
              </li>
              <li>
                <kbd>Tap</kbd> again on a wall: kick off
              </li>
            </ul>
          </div>
        )}

        {shot && (shot === 'calm' ? <Reloading plain /> : <Blast shot={shot} />)}

        {full && <Ticker ref={ticker} />}

        {full && (
          <div className="run-corners">
            {stage !== 'run' && (
              <Link href="/" replace onPointerDown={e => e.stopPropagation()} className="run-corner run-word">
                Main site
              </Link>
            )}
            <Corner
              label={muted ? 'Turn the sound on' : 'Turn the sound off'}
              pressed={muted}
              onClick={() => {
                game.current?.mute(!muted)
                setMuted(!muted)
              }}
            >
              <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" fill="currentColor" strokeLinejoin="round" />
              {muted ? <path d="M16 9.5l5 5M21 9.5l-5 5" /> : <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.6 7.6 0 0 1 0 11" />}
            </Corner>
            {stage === 'run' && (
              <Corner label="Pause" onClick={() => game.current?.pause()}>
                <path d="M8.5 5v14M15.5 5v14" strokeWidth="3.4" />
              </Corner>
            )}
            <button type="button" aria-label="Exit the game" onPointerDown={e => e.stopPropagation()} onClick={leave} className="run-corner run-word">
              <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2.6">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
              Exit
            </button>
          </div>
        )}

        {full && stage === 'pause' && (
          <div className="run-middle">
            <p className="run-paused">
              <span>Paused</span>
            </p>
            <p className="run-waits">
              <span className="run-keys">Any jump key goes on, Esc leaves.</span>
              <span className="run-taps">Tap to go on.</span> The fuse waits. Just this once.
            </p>
          </div>
        )}

        {stage === 'over' && ending && (
          <div role="dialog" aria-label="The run is over" className="run-end">
            <p className="run-tab">
              Case <b>{ending.run.seed % 100_000}</b>, closed
            </p>
            <p className="run-got">got wicked?</p>
            <p className="run-words">{ending.words}</p>
            <div className="run-sum">
              <p>
                {ending.score.toLocaleString('en-US')} <small>SOLAMIs</small>
              </p>
              <p className={ending.ath ? 'run-ath' : 'run-best'}>{ending.ath ? 'New ATH' : `ATH ${ending.best.toLocaleString('en-US')}`}</p>
            </div>
            <dl className="run-facts">
              {[
                ['Candles held', ending.candles.toLocaleString('en-US')],
                ['Best streak', `×${ending.streak}`],
                ['Rank', ending.rank],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>
                    {v.split(' ').map((word, i) => (
                      <Fragment key={i}>
                        {i > 0 && ' '}
                        <span>{word}</span>
                      </Fragment>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
            <FuseChart bars={ending.chart} />
            <PutUp key={ending.run.keys} ending={ending} onBoard={toBoard} />
            <div className="run-acts" onPointerDown={e => e.stopPropagation()}>
              <button ref={again} type="button" onClick={start} className="run-again">
                Run it back
              </button>
              <ShareRun key={ending.run.keys} ending={ending} font={() => (canvas.current ? getComputedStyle(canvas.current) : null)} />
            </div>
          </div>
        )}
      </div>
      <p className="sr-only" role="status">
        {ending && stage === 'over' ? `Got wicked. ${ending.words} ${ending.score} SOLAMIs, ${ending.candles} candles held.` : ''}
      </p>
    </section>
  )
}
