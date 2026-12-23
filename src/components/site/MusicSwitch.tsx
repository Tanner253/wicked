'use client'

import { usePathname } from 'next/navigation'
import { useEffect, useState } from 'react'
import { hushMusic, toggleMusic, useMusic } from '@/lib/music-switch'
import { saying } from '@/lib/tune'
import './music-switch.css'

const SLIP_MS = 6_000

const ABOUT = 'Music that follows the $WICK chart'

/**
 * Turns the site's music on and off. `bar` is the one in the header: on a phone
 * there is only room for it while the music is on, so that it can always be
 * turned off; `chart` and `foot` are where a phone turns it on.
 */
export function MusicSwitch({ place }: { place: 'bar' | 'chart' | 'foot' }) {
  const { on, tune } = useMusic()
  /** What it does, said once each time it is switched on here. */
  const [told, setTold] = useState(false)
  useEffect(() => {
    if (!told) return
    const over = setTimeout(() => setTold(false), SLIP_MS)
    return () => clearTimeout(over)
  }, [told])

  return (
    <span className={`music ${place}`} data-on={on || undefined} data-feel={tune ? feel(tune.phase, tune.near) : undefined}>
      <button
        type="button"
        aria-pressed={on}
        aria-label={ABOUT}
        title={!on ? ABOUT : tune ? `${saying(tune)}. Turn the music off` : 'Turn the music off'}
        onClick={() => {
          toggleMusic()
          setTold(!on)
        }}
      >
        <Bars />
        {place === 'chart' && <span>{on ? 'Playing' : 'Hear it'}</span>}
        {place === 'foot' && <span>{on ? 'Music is on' : ABOUT}</span>}
      </button>
      {place !== 'foot' && (
        <span className="music-slip" role="status" data-shown={(told && on) || undefined}>
          {told && on && (
            <>
              The band plays the $WICK chart.
              <b>{tune ? `${saying(tune)}.` : 'Tuning up.'}</b>
            </>
          )}
        </span>
      )}
    </span>
  )
}

const feel = (phase: string, near: number) => (near ? 'near' : phase === 'bull' || phase === 'euphoria' ? 'up' : phase === 'bear' || phase === 'crash' ? 'down' : 'flat')

/** A note while it is off, and four bars that jump to the beat while it is on. */
function Bars() {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden>
      <path className="music-note" d="M7 15.2V4.6l9-1.8v10.4M7 7.6l9-1.8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      <ellipse className="music-note" cx="4.9" cy="15.2" rx="2.5" ry="2" fill="currentColor" />
      <ellipse className="music-note" cx="13.9" cy="13.2" rx="2.5" ry="2" fill="currentColor" />
      {[1, 6, 11, 16].map(x => (
        <rect key={x} className="music-bar" x={x} y="3" width="3" height="14" fill="currentColor" />
      ))}
    </svg>
  )
}

/** The game's own page has its own music. Reads the URL, so it must sit inside <Suspense>. */
export function MusicManners() {
  const game = usePathname().split('/')[1] === 'run'
  useEffect(() => {
    hushMusic('page', game)
  }, [game])
  return null
}
