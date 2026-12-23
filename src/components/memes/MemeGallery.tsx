'use client'

import Image from 'next/image'
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { memeFileName, memeFull, memeSmall, type Meme } from '@/data/memes'
import { canCopyImages, copyMeme, loadMeme, shareMeme, thisDevice, type Device } from './actions'

const never = () => () => {}

/** How many memes show at first, and how many each tap on the button adds. */
const STEP = 40

/** Every meme with its own copy, save and share buttons, and one spoken-aloud line of feedback for them all. */
export function MemeGallery({ memes, parts, postUrl }: { memes: Meme[]; parts: Meme[]; postUrl: string }) {
  // Phones lead with the share sheet, computers with copying. The server can't tell, so it draws the computer's.
  const device = useSyncExternalStore<Device>(never, thisDevice, () => 'computer')
  const [note, setNote] = useState('')
  const [shown, setShown] = useState(STEP)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  function say(text: string) {
    clearTimeout(timer.current)
    setNote(text)
    timer.current = setTimeout(() => setNote(''), 5000)
  }

  const card = (m: Meme, i: number) => <Card key={m.slug} meme={m} device={device} postUrl={postUrl} say={say} eager={i < 2} />

  return (
    <>
      <ul className="mt-10 grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-5 sm:gap-y-8 lg:grid-cols-4">{memes.slice(0, shown).map(card)}</ul>
      {shown < memes.length && (
        <div className="mt-10 flex justify-center">
          <button type="button" onClick={() => setShown(shown + STEP)} className={`${BUTTON} min-h-12 border border-line-strong px-6 text-ink hover:border-ink-3`}>
            Show {Math.min(STEP, memes.length - shown)} more
          </button>
        </div>
      )}

      <section aria-labelledby="own-heading" className="mt-20">
        <h2 id="own-heading" className="display text-3xl font-semibold sm:text-4xl">Make your own</h2>
        <p className="mt-3 max-w-xl text-ink-2">The candle has a clear background, so you can drop it on any upper lip. The logo is here too.</p>
        <ul className="mt-6 grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-5 lg:grid-cols-4">{parts.map(m => card(m, 99))}</ul>
      </section>

      <p role="status" className="pointer-events-none fixed inset-x-4 bottom-5 z-50 flex justify-center">
        {note && <span className="rise-in max-w-md rounded-lg border border-line-strong bg-haze px-4 py-3 text-center text-sm font-semibold text-ink">{note}</span>}
      </p>
    </>
  )
}

const BUTTON = 'inline-flex min-h-11 items-center justify-center rounded-lg text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text'
const MAIN = `${BUTTON} min-w-0 flex-1 bg-accent px-2 text-white hover:bg-accent-2`
const SIDE = `${BUTTON} w-11 shrink-0 border border-line-strong text-ink-2 hover:border-ink-3 hover:text-ink`

function Card({ meme, device, postUrl, say, eager }: { meme: Meme; device: Device; postUrl: string; say: (text: string) => void; eager: boolean }) {
  const [done, setDone] = useState<'copy' | 'share' | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  function finish(what: 'copy' | 'share', text: string) {
    clearTimeout(timer.current)
    setDone(what)
    timer.current = setTimeout(() => setDone(null), 2000)
    say(text)
  }

  const instead = device === 'computer' ? 'Use the save button instead.' : 'Tap the picture, then press and hold it to save.'

  async function copy() {
    if (!canCopyImages()) return say(`This browser can’t copy pictures. ${instead}`)
    try {
      await copyMeme(meme)
      finish('copy', 'Copied. Paste it anywhere.')
    } catch {
      say(`That didn’t copy. ${instead}`)
    }
  }

  async function share() {
    const result = await shareMeme(meme)
    if (result === 'shared') finish('share', 'Shared.')
    if (result === 'again') say('Ready now. Tap Share once more.')
    if (result === 'failed') say(`That didn’t share. ${instead}`)
  }

  /** X has no way to hand its composer a picture, so copy it first and open the composer to paste into. */
  async function post() {
    if (!canCopyImages()) return say(`This browser can’t copy pictures. ${instead}`)
    try {
      await copyMeme(meme)
    } catch {
      return say(`That didn’t copy. ${instead}`)
    }
    const opened = window.open(postUrl, '_blank')
    if (opened) opened.opener = null
    finish('share', opened ? 'Copied. Paste it into your post on X.' : 'Copied. Open X and paste it into a post.')
  }

  // Starts the download as the finger lands, so the picture is ready while the tap still counts.
  const ready = () => void loadMeme(meme).catch(() => {})
  const flat = meme.width !== 1080

  return (
    <li className="flex min-w-0 flex-col">
      <a
        href={memeFull(meme)}
        target="_blank"
        rel="noopener"
        aria-label={`Open ${meme.title} full size`}
        className={`block overflow-hidden rounded-lg border border-line ${flat ? 'flex aspect-square items-center bg-ink' : ''}`}
      >
        <Image
          src={memeSmall(meme)}
          alt={meme.alt}
          width={meme.width}
          height={meme.height}
          unoptimized
          loading={eager ? 'eager' : 'lazy'}
          className="h-auto w-full"
        />
      </a>
      <h3 className="mt-2.5 truncate text-sm font-semibold" title={meme.title}>{meme.title}</h3>
      <div className="mt-2 flex gap-1.5">
        {device === 'share' ? (
          <>
            <button type="button" onPointerDown={ready} onClick={share} aria-label={`Share ${meme.title}`} className={MAIN}>
              {done === 'share' ? 'Shared' : 'Share'}
            </button>
            <button type="button" onPointerDown={ready} onClick={copy} aria-label={`Copy ${meme.title}`} className={SIDE}>
              {done === 'copy' ? <Tick /> : <CopyIcon />}
            </button>
          </>
        ) : (
          <>
            <button type="button" onPointerDown={ready} onClick={copy} aria-label={`Copy ${meme.title}`} className={MAIN}>
              {done === 'copy' ? 'Copied' : 'Copy'}
            </button>
            <button type="button" onPointerDown={ready} onClick={post} aria-label={`Post ${meme.title} on X`} title="Post on X" className={SIDE}>
              {done === 'share' ? <Tick /> : <XIcon />}
            </button>
          </>
        )}
        <a href={memeFull(meme)} download={memeFileName(meme)} onClick={() => say(device === 'computer' ? 'Saving the picture.' : 'Saving. If nothing happens, tap the picture, then press and hold it.')} aria-label={`Save ${meme.title}`} title="Save" className={SIDE}>
          <SaveIcon />
        </a>
      </div>
    </li>
  )
}

const Icon = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
)
const CopyIcon = () => <Icon><rect x="7" y="7" width="10" height="10" rx="2" /><path d="M13 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2" /></Icon>
const SaveIcon = () => <Icon><path d="M10 3v9.5M6 9l4 4 4-4M3.5 16.5h13" /></Icon>
const Tick = () => <Icon><path d="M4 10.5l4 4 8-9" /></Icon>
const XIcon = () => (
  <svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden="true">
    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
  </svg>
)
