'use client'

import Link from 'next/link'
import { useState } from 'react'
import { Overlay } from '@/components/overlay/Overlay'
import { useListing } from '@/data/hooks'
import { FEATURED_SLUG } from '@/data/tokens'
import { lastPaidOf } from '@/data/view'
import { BUTTON } from './bits'

const FRAME = 'relative overflow-hidden rounded-lg border border-line-strong'

function Caption({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <figcaption className="mt-3">
      <h3 className="font-semibold">{name}</h3>
      <p className="mt-0.5 max-w-md text-sm text-ink-2">{children}</p>
    </figcaption>
  )
}

/**
 * What a listed coin gets besides its page, shown at work: our own pot, with its
 * real numbers, on somebody's website and over somebody's stream. The button
 * sets off the last payout in both.
 */
export function WhatYouGet({ ticker }: { ticker: string }) {
  const market = useListing(FEATURED_SLUG)?.market
  const [replay, setReplay] = useState(0)
  const paid = market && lastPaidOf(market)
  return (
    <section aria-labelledby="get-heading" className="mt-20">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div>
          <h2 id="get-heading" className="display text-4xl font-semibold sm:text-5xl">
            Your coin gets all of this.
          </h2>
          <p className="mt-2 text-ink-2">Shown here with {ticker}, live. Yours has your name, art and pot.</p>
        </div>
        <button type="button" className={BUTTON} disabled={!paid} onClick={() => setReplay(n => n + 1)}>
          Set off the last payout
        </button>
      </div>

      <div className="mt-8 grid gap-x-8 gap-y-10 lg:grid-cols-12">
        <figure className="lg:col-span-5">
          <div className={`${FRAME} bg-accent`}>
            <div aria-hidden className="flex items-center gap-1.5 bg-ink px-3 py-2.5">
              <i className="size-2.5 rounded-full bg-red" />
              <i className="size-2.5 rounded-full bg-accent" />
              <i className="size-2.5 rounded-full bg-abyss" />
              <span className="ml-2 min-w-0 flex-1 rounded bg-abyss/10 px-2.5 py-0.5 font-mono text-xs text-abyss">yourcoin.com</span>
            </div>
            <div className="mx-auto aspect-[440/640] w-[78%] max-w-[400px] py-[7%]">
              <Overlay slug={FEATURED_SLUG} look="card" replay={replay} />
            </div>
          </div>
          <Caption name="The pot on your website">
            One line of HTML: the clock, the pot filling up, every buy and every payout.{' '}
            <Link href="/stream?for=site" className="font-semibold text-accent-text hover:underline">
              See the code →
            </Link>
          </Caption>
        </figure>

        <div className="grid content-between gap-y-10 lg:col-span-7">
          <figure>
            <div className={`${FRAME} stream-screen aspect-video`}>
              <span aria-hidden className="display absolute inset-0 grid place-items-center pb-[12%] text-2xl font-semibold text-ink-3 sm:text-4xl">
                Your stream
              </span>
              <div className="absolute inset-0">
                <Overlay slug={FEATURED_SLUG} look="full" replay={replay} />
              </div>
            </div>
            <Caption name="The pot over your stream">
              See-through, for OBS. A payout goes off over the whole video.{' '}
              <Link href="/stream" className="font-semibold text-accent-text hover:underline">
                Get the overlay →
              </Link>
            </Caption>
          </figure>
          <figure className="grid items-center gap-x-6 sm:grid-cols-2">
            {paid ? (
              // eslint-disable-next-line @next/next/no-img-element -- drawn by our own route, already the right size
              <img src={`/t/${FEATURED_SLUG}/payouts/${paid.round}/opengraph-image`} alt={`The picture under a link to round ${paid.round} of ${ticker}: what it paid, and the chart of its deepest holder`} width={1200} height={630} loading="lazy" className={`${FRAME} h-auto w-full bg-deep`} />
            ) : (
              <div className={`${FRAME} aspect-[1200/630] bg-deep`} />
            )}
            <Caption name="A picture for every payout">
              Share a payout and it brings its own: the real chart, the deepest bag and what it got. Every winner gets one too.
            </Caption>
          </figure>
        </div>
      </div>
    </section>
  )
}
