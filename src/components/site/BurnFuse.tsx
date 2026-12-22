'use client'

import Link from 'next/link'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { useListings } from '@/data/hooks'
import { burnTally, nextBurn } from '@/lib/burn'
import { compact, shortAddress } from '@/lib/format'
import { LAUNCHED, LIVE_TOKEN, PRACTICE_RUN } from '@/live/public'
import { FuseScene } from './fuse-scene'
import './burn-fuse.css'

const DIGITS = Array.from({ length: 10 }, (_, d) => <span key={d}>{d}</span>)

/** A number whose digits roll over to their new value, like a counter's. */
function Roll({ text }: { text: string }) {
  return (
    <span className="roll" aria-hidden>
      {Array.from(text, (c, i) =>
        // Counted from the right, so a digit stays itself when the number gets longer.
        /\d/.test(c) ? (
          <span key={text.length - i} className="roll-digit">
            <span style={{ transform: `translateY(${-10 * Number(c)}%)` }}>{DIGITS}</span>
          </span>
        ) : (
          <span key={text.length - i}>{c}</span>
        ),
      )}
    </span>
  )
}

/** Where the stick's pieces fly when it goes off: across, down and turning. Fixed, so server and browser draw the same. */
const PIECES = [
  [-210, 40, 310], [-160, 110, -260], [-96, 150, 420], [-40, 176, -330], [34, 160, 280], [84, 96, -410], [-236, 92, 520], [-120, 64, -300], [20, 104, 360], [-176, 168, -480], [-64, 88, 240], [64, 140, -220],
] as const

const FLARE_EVERY_MS = 4_000

const vars = (v: Record<string, string>) => v as CSSProperties

function Address({ mint }: { mint: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      title={`Copy ${mint}`}
      aria-label="Copy the coin’s address"
      className="shrink-0 rounded-md border border-line-strong px-2 py-1 font-mono text-xs text-ink-2 hover:border-ink-3 hover:text-ink"
      onClick={() => {
        void navigator.clipboard?.writeText(mint).then(
          () => {
            setCopied(true)
            setTimeout(() => setCopied(false), 1_500)
          },
          () => undefined,
        )
      }}
    >
      {copied ? 'Copied' : shortAddress(mint)}
    </button>
  )
}

/**
 * $WICK's burn, in the header of every page. The fuse is the wait for the next
 * buyback: its flame stands where the SOL set aside so far has got to, and at
 * the end lies the stick. When a burn lands the flame runs down the rest, the
 * stick goes off and the total rolls over.
 */
export function BurnFuse() {
  const listings = useListings()
  const wick = LAUNCHED ? listings?.find(l => l.token.slug === LIVE_TOKEN!.slug)?.market : undefined
  const tally = listings && burnTally(listings.map(l => l.market), PRACTICE_RUN, wick)
  const min = listings?.find(l => l.market.minBurnSol)?.market.minBurnSol ?? null

  const root = useRef<HTMLDivElement>(null)
  const lane = useRef<HTMLSpanElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const slip = useRef<HTMLSpanElement>(null)
  const scene = useRef<FuseScene | null>(null)
  const last = useRef<{ mark: number; sol: number; at: number } | null>(null)

  useEffect(() => {
    const [el, box] = [canvas.current, lane.current]
    if (!el || !box) return
    const made = new FuseScene(el, matchMedia('(prefers-reduced-motion: reduce)').matches)
    scene.current = made
    const watch = new ResizeObserver(([entry]) => made.resize(entry.contentRect.width, entry.contentRect.height))
    watch.observe(box)
    return () => {
      watch.disconnect()
      made.destroy()
      scene.current = null
    }
  }, [])

  const { mark, sol, fuse } = tally ?? { mark: null, sol: 0, fuse: 0 }
  // Before the paint, so the digits wait for the bang.
  useLayoutEffect(() => {
    const [el, before] = [root.current, last.current]
    if (mark == null || !el) return
    const now = Date.now()
    if (!before) last.current = { mark, sol, at: now }
    else if (mark > before.mark) {
      last.current = { mark, sol, at: now }
      slip.current!.textContent = PRACTICE_RUN ? 'Practice burn' : `+${compact(mark - before.mark)} $WICK burned`
      el.dataset.fuse = 'lit'
      scene.current?.burst(() => (el.dataset.fuse = 'bang'))
    } else if (sol - before.sol >= 0.0001 && now - before.at >= FLARE_EVERY_MS) {
      // What came in since the last one, so a busy market doesn't keep it blazing.
      last.current = { mark, sol, at: now }
      scene.current?.flare(`+${(sol - before.sol).toFixed(4)} SOL`)
    }
    scene.current?.set(Math.min(0.97, fuse))
  }, [mark, sol, fuse])

  // Once $WICK is out, the number is what has really been burned, 0 included: what is only set aside goes under it.
  const burned = tally != null && (LAUNCHED || tally.tokens > 0)
  const next = LAUNCHED && tally ? nextBurn(tally, min) : null
  const amount = !tally ? null : burned ? Math.round(tally.tokens).toLocaleString('en-US') : (tally.burnedSol || tally.sol).toFixed(tally.burnedSol ? 2 : 3)
  const what = burned ? '$WICK burned' : tally && !tally.burnedSol ? 'SOL set to burn $WICK' : 'SOL of $WICK burned'
  const tag = PRACTICE_RUN ? 'practice' : LAUNCHED ? null : 'demo'

  return (
    <div
      ref={root}
      className="burn-fuse"
      onAnimationEnd={e => {
        if (e.target === slip.current) delete root.current!.dataset.fuse
      }}
    >
      <div className="relative mx-auto flex h-13 max-w-7xl items-center gap-3 px-4 sm:px-6">
        <Link
          href="/tokenomics"
          aria-label={`${amount ? `${amount} ${what}` : what}${tag ? ` (${tag})` : ''}. How the burn works`}
          title={`${PRACTICE_RUN ? 'Practice: nothing is really bought or burned. ' : ''}Every payout on every listing sets SOL aside to buy $WICK and burn it.${min ? ` The fuse burns down to the next one, at ${min} SOL.` : ''}`}
          className="burn-link flex h-full min-w-0 flex-1 items-center gap-3 sm:gap-4"
        >
          <span className="flex shrink-0 flex-col justify-center sm:flex-row sm:items-center sm:gap-3">
            <span className="burn-total display font-extrabold text-ink">{amount ? <Roll text={amount} /> : <span aria-hidden>–</span>}</span>
            <span className="flex flex-col gap-0.5 text-[11px] leading-none sm:text-[13px]">
              <span className="font-semibold whitespace-nowrap text-ink-2 sm:text-ink">{what}</span>
              <span className="hidden whitespace-nowrap text-ink-3 sm:inline">
                {tag && <span className="text-amber">{tag} · </span>}
                {next ?? 'every listing adds to it'}
              </span>
              {tag && <span className="text-amber sm:hidden">{tag}</span>}
              {next && <span className="whitespace-nowrap text-ink-3 sm:hidden">{next}</span>}
            </span>
          </span>
          <span ref={lane} className="fuse-lane" aria-hidden>
            <canvas ref={canvas} />
          </span>
          <span className={LAUNCHED ? 'stick labelled' : 'stick'} aria-hidden>
            <span className="stick-burst" />
            <span className="stick-burst in" />
            {PIECES.map(([x, y, turn], i) => (
              <i key={i} style={vars({ '--x': `${x}px`, '--y': `${y}px`, '--turn': `${turn}deg` })} />
            ))}
            <span className="stick-art" />
            <span ref={slip} className="stick-slip" />
          </span>
        </Link>
        {/* On a phone it is the stick’s label. */}
        {LAUNCHED && (
          <span className="flex shrink-0 items-center gap-2 text-sm max-sm:absolute max-sm:right-3 max-sm:z-10 max-sm:rounded-md max-sm:bg-abyss">
            <span className="hidden font-semibold text-ink lg:inline">${LIVE_TOKEN!.ticker}</span>
            <Address mint={LIVE_TOKEN!.mint} />
          </span>
        )}
      </div>
    </div>
  )
}
