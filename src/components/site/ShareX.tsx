'use client'

import { useEffect, useRef, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from 'react'
import { xIntent } from '@/lib/share'
import { sharePicture, sharesPictures } from '@/lib/share-picture'
import './share-x.css'

interface Post {
  text: string
  url: string
  /** Our own address of the PNG that goes with the post. */
  picture: string
}

/** Can a picture be put on the clipboard here? */
const copiesPictures = () => typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard?.write === 'function'

/** Pictures fetched in the last minute. One of the pot is out of date after that. */
const loaded = new Map<string, { at: number; blob: Promise<Blob>; ready: Blob | null }>()

function load(picture: string) {
  const known = loaded.get(picture)
  if (known && Date.now() - known.at < 60_000) return known
  const entry = {
    at: Date.now(),
    ready: null as Blob | null,
    blob: fetch(picture).then(r => (r.ok ? r.blob() : Promise.reject(new Error(`HTTP ${r.status}`)))),
  }
  entry.blob.then(
    b => (entry.ready = b),
    () => loaded.delete(picture),
  )
  loaded.set(picture, entry)
  return entry
}

// One panel for the whole page (ShareSheet, in the layout), so it outlives the button that opened it.
let now: { post: Post; copy: Promise<boolean> | null; refused?: boolean } | null = null
const watching = new Set<() => void>()
const show = (next: typeof now) => {
  now = next
  watching.forEach(f => f())
}
const watch = (f: () => void) => {
  watching.add(f)
  return () => void watching.delete(f)
}

/**
 * A "Share on X" button that brings the picture. X's own link carries only
 * words, so a phone gets its share sheet with the picture in it. On a computer
 * the picture is copied and a panel says to paste it: said on our page, because
 * once X is open nobody can see ours. Without scripts it is a plain X link.
 */
export function ShareX({ text, url, picture, className, children }: Post & { className?: string; children: ReactNode }) {
  const early = () => void load(picture)
  const click = (e: MouseEvent) => {
    // A new tab or window, asked for with a key: the plain link.
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return
    e.preventDefault()
    const { ready, blob } = load(picture)
    if (ready && sharesPictures(ready)) {
      // A phone that won't after all gets the panel.
      void sharePicture(ready, text, url).then(how => how === 'link' && show({ post: { text, url, picture }, copy: null, refused: true }))
      return
    }
    // The copy has to start in the click; the picture may come a little later.
    const copy =
      copiesPictures() && !matchMedia('(pointer: coarse)').matches
        ? navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]).then(
            () => true,
            () => false,
          )
        : null
    show({ post: { text, url, picture }, copy })
  }
  return (
    <a href={xIntent(text, url)} target="_blank" rel="noopener noreferrer" className={className} onPointerEnter={early} onFocus={early} onTouchStart={early} onClick={click}>
      {children}
    </a>
  )
}

/** The panel. Mounted once, in the layout. */
export function ShareSheet() {
  const open = useSyncExternalStore(watch, () => now, () => null)
  return open && <Sheet key={open.post.picture + open.post.text} post={open.post} copy={open.copy} sheetRefused={open.refused} onClose={() => show(null)} />
}

const MAIN = 'inline-flex min-h-11 items-center justify-center rounded-lg bg-accent px-5 font-semibold text-white hover:bg-accent-2'
const PLAIN = 'inline-flex min-h-11 items-center justify-center rounded-lg border border-line-strong px-4 font-semibold hover:border-ink-3'

function Sheet({ post, copy, sheetRefused = false, onClose }: { post: Post; copy: Promise<boolean> | null; sheetRefused?: boolean; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null)
  const [picture, setPicture] = useState<Blob | null>(null)
  const [failed, setFailed] = useState(false)
  const [refused, setRefused] = useState(sheetRefused)
  const [copied, setCopied] = useState<boolean | null>(null)

  useEffect(() => {
    const el = box.current
    if (el && !el.open) el.showModal()
    let on = true
    load(post.picture).blob.then(
      b => on && setPicture(b),
      () => on && setFailed(true),
    )
    void copy?.then(ok => on && setCopied(ok))
    return () => void (on = false)
  }, [post, copy])

  const sheet = picture != null && !refused && sharesPictures(picture)
  const paste = typeof navigator !== 'undefined' && /mac/i.test(navigator.userAgent) ? '⌘V' : 'Ctrl+V'
  const say = failed
    ? 'The picture didn’t load. The link in the post still shows one.'
    : sheet
      ? 'Send it to X with the picture.'
      : copied
        ? `Picture copied. In the post, press ${paste} to add it.`
        : copy && copied == null
          ? 'Copying the picture…'
          : 'Save the picture, then add it to the post.'

  return (
    <dialog ref={box} className="share-sheet" aria-labelledby="share-sheet-title" onClose={onClose} onClick={e => e.target === box.current && box.current?.close()}>
      <div className="p-5 sm:p-7">
        <div className="flex items-start justify-between gap-4">
          <h2 id="share-sheet-title" className="display text-2xl font-semibold sm:text-3xl">
            Post it with the picture.
          </h2>
          <button type="button" onClick={() => box.current?.close()} aria-label="Close" className="-mt-1.5 -mr-2 grid size-11 shrink-0 place-items-center text-ink-3 hover:text-ink">
            ✕
          </button>
        </div>
        {!failed && (
          // eslint-disable-next-line @next/next/no-img-element -- the very file that is shared, made once a minute at most
          <img src={post.picture} alt="The picture that goes with the post" width={1200} height={630} className="share-print" />
        )}
        <p role="status" className={`mt-5 text-sm ${copied ? 'text-mint' : 'text-ink-2'}`}>
          {say}
        </p>
        <div className="mt-3 flex flex-wrap gap-2.5">
          {sheet ? (
            <button type="button" className={MAIN} onClick={() => void sharePicture(picture, post.text, post.url).then(how => (how === 'link' ? setRefused(true) : onClose()))}>
              Share
            </button>
          ) : (
            <a href={xIntent(post.text, post.url)} target="_blank" rel="noopener noreferrer" className={MAIN}>
              Open X ↗
            </a>
          )}
          {!failed && (
            <a href={post.picture} download="wicked.png" className={PLAIN}>
              Save picture
            </a>
          )}
        </div>
      </div>
    </dialog>
  )
}
