'use client'

import { usePathname } from 'next/navigation'
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { useListing } from '@/data/hooks'
import { FEATURED_SLUG } from '@/data/tokens'
import { save } from '@/game/memory'
import { BACK } from './JohnCorner'
import { Life } from './life'
import type Window from './GameWindow'
import './john.css'

const fetchWindow = () => import('./GameWindow')
const soon = () => void fetchWindow().catch(() => {})
const CALM = '(prefers-reduced-motion: reduce)'

/** What the last minute of a round does to him, and how it ends. */
function Round({ life }: { life: RefObject<Life | null> }) {
  const m = useListing(FEATURED_SLUG)?.market
  const left = m ? m.displayMsLeft : Infinity
  const round = m?.results[0]?.round ?? null
  const paid = (m?.results[0]?.winners.length ?? 0) > 0
  useEffect(() => {
    life.current?.round(left > 0 && left <= 60_000 ? 1 - left / 60_000 : 0)
  }, [life, left])
  // Those that were over when the page opened are none of his business.
  const seen = useRef<number | null>(null)
  useEffect(() => {
    if (round === null) return
    if (seen.current !== null && round > seen.current) life.current?.ended(paid)
    seen.current = round
  }, [life, round, paid])
  return null
}

/** How long there is to think again about having put him away. */
const UNDO_MS = 7000

export default function John({ onGone }: { onGone: () => void }): ReactNode {
  const air = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const nook = useRef<HTMLDivElement>(null)
  const bubble = useRef<HTMLButtonElement>(null)
  const undo = useRef<HTMLButtonElement>(null)
  const life = useRef<Life | null>(null)
  /** The game has its own page. There he is on the cover, and in the game. */
  const page = usePathname().split('/')[1] === 'run'
  const [open, setOpen] = useState(false)
  /** Fetched when it is first opened. From then on it stays where it is, and a run in it waits. */
  const [GameWindow, setGameWindow] = useState<typeof Window | null>(null)
  /** It couldn't be fetched. */
  const [lost, setLost] = useState(false)
  const [waits, setWaits] = useState(false)
  const [full, setFull] = useState(false)
  const [covered, setCovered] = useState(false)
  const [leaving, setLeaving] = useState(false)
  /** The time to think again is over. */
  const [gone, setGone] = useState(false)
  /** Somebody asked for less motion, maybe just now. */
  const [calm, setCalm] = useState(() => matchMedia(CALM).matches)
  // The window stays behind when its visitor goes to the game's own page.
  if (page && open) setOpen(false)

  useEffect(() => {
    const asked = matchMedia(CALM)
    const heard = () => setCalm(asked.matches)
    asked.addEventListener('change', heard)
    return () => asked.removeEventListener('change', heard)
  }, [])

  const corner = !page && !leaving
  useEffect(() => {
    if (!corner) return
    const made = new Life({ air: air.current!, canvas: canvas.current!, nook: nook.current!, bubble: bubble.current! }, { covered: setCovered }, calm)
    life.current = made
    return () => {
      made.destroy()
      life.current = null
    }
  }, [corner, calm])
  // The game has the whole screen: nobody sees him.
  useEffect(() => life.current?.behind(full), [full, corner, calm])

  useEffect(() => {
    if (!leaving) return
    // The keyboard was on something that has just gone.
    const on = document.activeElement
    if (!on || on === document.body || on.closest('[hidden]')) undo.current?.focus({ preventScroll: true })
    const over = setTimeout(() => setGone(true), UNDO_MS)
    const back = () => {
      setLeaving(false)
      setGone(false)
    }
    addEventListener(BACK, back)
    return () => {
      clearTimeout(over)
      removeEventListener(BACK, back)
    }
  }, [leaving])
  // He takes the window with him, but never a run: that one is played to its end first, on the game's own page.
  const playing = waits || full
  useEffect(() => {
    if (gone && !playing) onGone()
  }, [gone, playing, onGone])

  const close = useCallback((back: boolean) => {
    setOpen(false)
    if (back) requestAnimationFrame(() => bubble.current?.focus({ preventScroll: true }))
  }, [])

  const show = async () => {
    setOpen(true)
    if (GameWindow) return
    try {
      const { default: made } = await fetchWindow()
      setGameWindow(() => made)
      setLost(false)
    } catch {
      setOpen(false)
      // Twice, and the site is there: then this page is older than what is on the server. The game's own page brings the new one.
      if (lost && (await fetch('/run', { method: 'HEAD' }).then(r => r.ok, () => false))) location.assign(new URL('/run', location.href))
      else setLost(true)
    }
  }

  const putAway = () => {
    save({ away: true })
    setOpen(false)
    setLeaving(true)
  }
  const stay = () => {
    save({ away: false })
    setLeaving(false)
    requestAnimationFrame(() => bubble.current?.focus({ preventScroll: true }))
  }

  return (
    <>
      {corner && (
        <>
          <div ref={air} className="john-air" data-open={open || undefined} hidden={full} aria-hidden>
            <canvas ref={canvas} />
          </div>
          <div ref={nook} className="john-nook" data-shut={(open && !!GameWindow) || undefined} inert={open && !!GameWindow}>
            <button
              ref={bubble}
              type="button"
              className="john-bubble"
              aria-label={waits ? 'Back to your run. It is paused.' : 'Play John Wicked, the game'}
              aria-expanded={open}
              onPointerEnter={soon}
              onFocus={soon}
              onTouchStart={soon}
              onClick={show}
            >
              <Moon />
            </button>
            {(waits || (open && !GameWindow)) && (
              <span className="john-waits" role={waits ? undefined : 'status'} aria-hidden={waits || undefined}>
                {waits ? 'Paused' : 'Loading'}
              </span>
            )}
            <span className="john-tag" data-lost={lost || undefined} role={lost ? 'status' : undefined} aria-hidden={!lost || undefined}>
              {lost ? 'That didn’t load. Press again.' : waits ? 'Your run is waiting' : 'Play John Wicked'}
            </span>
            <button type="button" className="john-away" aria-label="Put John away" title="Put John away" onClick={putAway}>
              <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="3">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
          <Round life={life} />
        </>
      )}
      {leaving && !gone && (
        <div role="status" className="john-gone">
          <span>John’s gone. The Game page has him.</span>
          <button ref={undo} type="button" onClick={stay}>
            Bring him back
          </button>
        </div>
      )}
      {GameWindow && <GameWindow open={open && !leaving} page={page} covered={covered} life={life} onClose={close} onWaits={setWaits} onFull={setFull} onAway={putAway} />}
    </>
  )
}

/** Where he lives: the poster's moon, printed small, over a strip of the chart. */
function Moon() {
  return (
    <svg viewBox="0 0 78 78" aria-hidden className="john-moon">
      <circle cx="39" cy="39" r="39" className="edge" />
      <circle cx="39" cy="39" r="37" className="rim" />
      <circle cx="39" cy="39" r="34.5" className="ink" />
      <g className="tone">
        {TONE.map(([x, y, r], i) => (
          <circle key={i} cx={x} cy={y} r={r} />
        ))}
      </g>
      <clipPath id="john-moon">
        <circle cx="39" cy="39" r="34.5" />
      </clipPath>
      <g clipPath="url(#john-moon)">
        <path className="road" d="M0 47H9V43H13V47H16V56H20V67.5H58V60H62V52H65V48H69V52H78V78H0Z" />
        <path className="top" d="M20 67H58V70H20Z" />
      </g>
    </svg>
  )
}
/** Dots that swell towards the lower right, as on the big one. */
const TONE = Array.from({ length: 169 }, (_, i) => {
  const [row, col] = [Math.floor(i / 13), i % 13]
  const [x, y] = [3 + col * 6 + (row % 2) * 3, 3 + row * 6]
  const k = (x - 39 + (y - 39) * 0.8) / 50
  return [x, y, Math.round(Math.sqrt(Math.max(0, k)) * 32) / 10] as const
}).filter(([x, y, r]) => r > 0.6 && Math.hypot(x - 39, y - 39) < 34 - r * 0.6)
