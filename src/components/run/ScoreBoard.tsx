'use client'

import { useEffect, useRef, useSyncExternalStore } from 'react'
import type { Entry } from '@/game/entries'
import { boardNow, loadBoard, watchBoard } from '@/game/post'
import { prizesAt } from '@/game/prizes'
import { PrizeClaim, useCap } from './PrizeClaim'

function Column({ title, entries, empty }: { title: string; entries: Entry[]; empty: string }) {
  return (
    <div className="border-t-2 border-accent pt-4">
      <h3 className="text-lg font-semibold">{title}</h3>
      {entries.length === 0 ? (
        <p className="mt-3 text-sm text-ink-2">{empty}</p>
      ) : (
        <ol className="mt-2 text-sm">
          {entries.map((e, i) => (
            <li key={`${e.at}${e.name}`} className="grid grid-cols-[1.6rem_1fr_auto_4.6rem] items-baseline gap-x-3 border-b border-line py-2">
              <span className="tabular font-mono text-ink-3">{i + 1}</span>
              <span className="truncate font-semibold">{e.name}</span>
              <span className="tabular font-mono text-xs text-ink-3">
                {e.candles.toLocaleString('en-US')} {e.candles === 1 ? 'candle' : 'candles'}
              </span>
              <span className="tabular text-right font-semibold">{e.score.toLocaleString('en-US')}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

/** Whether the week's best can win anything. On its own, because the market moves all the time and the board doesn't. */
function PrizeLine() {
  return <p className="tabular mt-3 max-w-3xl text-sm text-ink-2">{prizesAt(useCap()).line}</p>
}

/** This week's best runs and the best there ever were. Asked for once somebody scrolls near it. */
export function ScoreBoard() {
  const place = useRef<HTMLElement>(null)
  const board = useSyncExternalStore(watchBoard, boardNow, () => undefined)

  useEffect(() => {
    if (!place.current || boardNow() !== undefined) return
    const look = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return
        look.disconnect()
        void loadBoard()
      },
      { rootMargin: '300px' },
    )
    look.observe(place.current)
    return () => look.disconnect()
  }, [])

  return (
    <section ref={place} id="board" aria-labelledby="board-title" className="mt-14 scroll-mt-48 sm:scroll-mt-36">
      <h2 id="board-title" tabIndex={-1} className="display outline-none text-3xl font-semibold sm:text-4xl">
        Bagholders of the week
      </h2>
      {board === null ? (
        <p className="mt-3 text-sm text-ink-2">The board is off for now. The game isn’t.</p>
      ) : (
        <>
          <PrizeLine />
          <PrizeClaim on="page" />
          <div className="mt-5 grid min-h-56 gap-10 md:grid-cols-2 md:gap-8">
            <Column title="This week" entries={board?.week ?? []} empty={board ? 'Nobody yet. The first run saved leads it. It starts again every Monday.' : 'Looking them up.'} />
            <Column title="All time" entries={board?.ever ?? []} empty={board ? 'Nobody yet.' : 'Looking them up.'} />
          </div>
        </>
      )}
    </section>
  )
}
