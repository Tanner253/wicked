'use client'

import { useEffect, useEffectEvent, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import './story.css'

export interface Slide {
  key: string
  bg: string
  fg: string
  /** What it shows, for whoever can't see it. */
  label: string
  /** How long it stays, in ms. The last one stays for good. */
  ms?: number
  body: ReactNode
}

type Way = 'on' | 'back' | 'blast'

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
/** Shorter than this is a tap, longer is a hold. */
const HOLD_MS = 220

/**
 * A story that turns its own pages: tap for the next, tap the left side for the
 * one before, hold to stop the clock. The first page waits for a match. All
 * the timing is CSS (the fuses at the top burn down and say when), so a page
 * that is held stands still as a whole.
 */
export function Story({ slides, cover, name }: { slides: readonly Slide[]; cover: (light: () => void, lit: boolean) => Slide; name: string }) {
  const [at, setAt] = useState(0)
  const [way, setWay] = useState<Way>('on')
  const [under, setUnder] = useState<string | null>(null)
  const [lit, setLit] = useState(false)
  const [held, setHeld] = useState(false)
  const [stopped, setStopped] = useState(false)
  const press = useRef({ timer: 0, long: false })

  const first = cover(() => on(), lit)
  const all = [first, ...slides]
  const now = all[at]
  const last = at === all.length - 1

  // The cover burns first. Pressed once more, it doesn't wait for that.
  function on() {
    if (at === 0 && !lit && !calm()) setLit(true)
    else go(at + 1, at === 0 ? 'blast' : 'on')
  }
  const back = () => go(at - 1, 'back')
  function go(to: number, how: Way) {
    if (to < 0 || to >= all.length || to === at) return
    setUnder(now.bg)
    setWay(how)
    setLit(false)
    setAt(to)
  }

  const key = useEffectEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || document.querySelector('dialog[open]')) return
    if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select')) return
    if (e.key === 'ArrowRight') on()
    else if (e.key === 'ArrowLeft') back()
    else return
    e.preventDefault()
  })
  useEffect(() => {
    const down = (e: KeyboardEvent) => key(e)
    addEventListener('keydown', down)
    return () => removeEventListener('keydown', down)
  }, [])
  useEffect(() => () => clearTimeout(press.current.timer), [])

  const holding = {
    onPointerDown: () => {
      press.current.long = false
      clearTimeout(press.current.timer)
      press.current.timer = window.setTimeout(() => {
        press.current.long = true
        setHeld(true)
      }, HOLD_MS)
    },
    onPointerUp: () => release(),
    onPointerCancel: () => release(),
    onPointerLeave: () => release(),
    // A long press would open a menu on phones.
    onContextMenu: (e: { preventDefault: () => void }) => e.preventDefault(),
  }
  const release = () => {
    clearTimeout(press.current.timer)
    setHeld(false)
  }
  /** Letting go after a hold isn't a tap. */
  const tap = (then: () => void) => () => {
    if (press.current.long) press.current.long = false
    else then()
  }

  return (
    <section className={`wr ${held ? 'wr-held' : ''} ${stopped ? 'wr-stopped' : ''}`} aria-roledescription="story" aria-label={name} style={{ background: under ?? first.bg }}>
      <button type="button" className="wr-tap wr-tap-back" aria-label="Back" disabled={at === 0} onClick={tap(back)} {...holding} />
      <button type="button" className="wr-tap wr-tap-on" aria-label={at === 0 ? 'Start' : 'Next'} disabled={last} onClick={tap(on)} {...holding} />
      <div
        key={`${now.key}-${at}`}
        className={`wr-slide wr-${way} ${at === 0 && lit ? 'wr-lit' : ''} ${now.bg === '#18181a' ? 'wr-dark' : ''}`}
        role="group"
        aria-roledescription="page"
        aria-label={`${at + 1} of ${all.length}: ${now.label}`}
        aria-live="polite"
        style={{ '--bg': now.bg, '--fg': now.fg, background: now.bg, color: now.fg } as CSSProperties}
        onAnimationEnd={e => {
          if (e.animationName === 'wr-cover-out') go(1, 'blast')
          // All of it is on now: nothing of the last page may show at the corners.
          else if (e.target === e.currentTarget) setUnder(now.bg)
        }}
      >
        {now.body}
      </div>
      <div className="wr-top" style={{ color: now.fg }}>
        <div className="wr-fuses" aria-hidden>
          {all.map((s, i) => (
            <span key={s.key} className={`wr-fuse ${i < at || (i === at && last) ? 'wr-done' : i === at && at > 0 ? 'wr-now' : ''}`}>
              <i style={{ animationDuration: `${s.ms ?? 6500}ms` }} />
              {i === at && at > 0 && !last && (
                <b
                  key={at}
                  style={{ animationDuration: `${s.ms ?? 6500}ms` }}
                  onAnimationEnd={e => {
                    if (e.target === e.currentTarget) on()
                  }}
                >
                  <em />
                </b>
              )}
            </span>
          ))}
        </div>
        <p className="wr-name">
          <span>{name}</span>
          {at > 0 && !last && (
            <button type="button" className="wr-stop" aria-pressed={stopped} aria-label={stopped ? 'Go on' : 'Stop'} onClick={() => setStopped(s => !s)}>
              <svg viewBox="0 0 24 24" aria-hidden>
                {stopped ? <path d="M7 4L20 12L7 20Z" /> : <path d="M6 4h4v16H6ZM14 4h4v16h-4Z" />}
              </svg>
            </button>
          )}
          {last && (
            <button type="button" className="wr-again" onClick={() => go(0, 'back')}>
              Again
            </button>
          )}
        </p>
      </div>
    </section>
  )
}
