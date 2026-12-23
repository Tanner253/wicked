'use client'

import Link from 'next/link'
import { Fragment, useEffect, useRef, useState, type MouseEvent, type Ref } from 'react'
import type { Bar, Ending } from '@/game/game'
import { courseAhead } from '@/game/post'
import { xIntent } from '@/lib/share'
import { sharePicture } from '@/lib/share-picture'
import { SITE_URL } from '@/lib/site'
import { PutUp } from './PutUp'

/** What the game looks like around the game, on its own page and in the small window (components/john) alike. */

/** An icon button in the corner of the game. It swallows its own taps, so none of them is a jump. */
export function Corner({ label, onClick, pressed, children }: { label: string; onClick: () => void; pressed?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={pressed} onPointerDown={e => e.stopPropagation()} onClick={e => press(e, onClick)} className="run-corner">
      <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2.2">
        {children}
      </svg>
    </button>
  )
}

/** A click leaves no focus behind, or the next jump would press the button again. The keyboard's own stays where it is. */
function press(e: MouseEvent<HTMLElement>, then: () => void) {
  if (e.detail > 0) e.currentTarget.blur()
  then()
}

/** The way out of the whole screen. It says so, and it is always there. */
export function Exit({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} onPointerDown={e => e.stopPropagation()} onClick={onClick} className="run-corner run-word">
      <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2.6">
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
      Exit
    </button>
  )
}

/** Past the game's own page, in one press. It takes the place of the game's step in the browser's history. */
export function MainSite() {
  return (
    <Link href="/" replace onPointerDown={e => e.stopPropagation()} className="run-corner run-word">
      Main site
    </Link>
  )
}

/** On and off, remembered. */
export function SoundCorner({ muted, onClick }: { muted: boolean; onClick: () => void }) {
  return (
    <Corner
      label={muted ? 'Turn the sound on' : 'Turn the sound off'}
      pressed={muted}
      onClick={onClick}
    >
      <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" fill="currentColor" strokeLinejoin="round" />
      {muted ? <path d="M16 9.5l5 5M21 9.5l-5 5" /> : <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.6 7.6 0 0 1 0 11" />}
    </Corner>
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

/** The name of the game, as it is set on the cover. */
export function Name() {
  return (
    <>
      <span>
        J
        <i>
          o
          <Blindfold />
        </i>
        hn
      </span>{' '}
      <span>Wicked</span>
    </>
  )
}

/** The four moves, for keys or for fingers. */
export function HowTo() {
  return (
    <>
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
    </>
  )
}

export function PauseCard() {
  return (
    <div className="run-middle">
      <p className="run-paused">
        <span>Paused</span>
      </p>
      <p className="run-waits">
        <span className="run-keys">Any jump key goes on, Esc leaves.</span>
        <span className="run-taps">Tap to go on.</span> The fuse waits. Just this once.
      </p>
    </div>
  )
}

/** The file on him: what was found, and what to do about it. */
export function EndCard({ ending, again, font, onAgain, onBoard }: { ending: Ending; again: Ref<HTMLButtonElement>; font: () => CSSStyleDeclaration | null; onAgain: () => void; onBoard: () => void }) {
  return (
    // A finger on the card reads it, or scrolls it. Beside it, it runs again.
    <div role="dialog" aria-label="The run is over" className="run-end" onPointerDown={e => e.stopPropagation()}>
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
      <PutUp key={ending.run.keys} ending={ending} onBoard={onBoard} />
      <div className="run-acts">
        <button ref={again} type="button" onClick={onAgain} className="run-again">
          Run it back
        </button>
        <ShareRun key={ending.run.keys} ending={ending} font={font} />
      </div>
    </div>
  )
}

let code: Promise<typeof import('@/game/game')> | null = null
/** The game's code, fetched once. After a bad connection it is asked for again. */
export const load = () =>
  (code ??= import('@/game/game').catch(e => {
    code = null
    throw e
  }))
/** Somebody is about to play: it can be on its way before the button is down. */
export const soon = () => {
  void load().catch(() => {})
  courseAhead()
}
export const SOON = { onPointerEnter: soon, onPointerDown: soon, onTouchStart: soon, onFocus: soon }

export const wait = (ms: number) => new Promise(done => setTimeout(done, ms))
/** Once what is on the page now has been painted. */
export const painted = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))

/** While a run has the whole screen, the page behind it stays put, and neither the keyboard nor a screen reader gets into it. Returns the way back. */
export function holdPage(game: Element | null) {
  const { style } = document.documentElement
  const { overflow } = style
  style.overflow = 'hidden'
  const shut: HTMLElement[] = []
  for (let at = game; at && at !== document.body; at = at.parentElement)
    for (const beside of at.parentElement?.children ?? [])
      if (beside !== at && beside instanceof HTMLElement && !beside.inert) {
        beside.inert = true
        shut.push(beside)
      }
  return () => {
    style.overflow = overflow
    for (const el of shut) el.inert = false
  }
}
