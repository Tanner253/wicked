'use client'

import { useSearchParams } from 'next/navigation'
import { useState } from 'react'
import { BUTTON, CopyLine, LABEL, PLAIN } from '@/components/launch/bits'
import { useListing, useListings } from '@/data/hooks'
import { FEATURED_SLUG } from '@/data/tokens'
import { lastPaidOf } from '@/data/view'
import { embedCode, LOOKS, LOOK_NAMES, overlayPath, SHOUT_SOL, SITE_LOOKS, type Look, type SiteLook } from '@/lib/overlay'
import { SITE_URL } from '@/lib/site'
import { Overlay } from './Overlay'

/** Where each look sits in the picture of a stream, in parts of a full-screen one. */
const PLACE: Record<Look, string> = {
  full: 'inset-0',
  bar: 'inset-x-[4%] bottom-[4%]',
  card: 'top-[6%] right-[3%]',
}

const SITE_LOOK_NAMES = Object.keys(SITE_LOOKS) as SiteLook[]
const ON_SITE: Record<SiteLook, string> = { card: 'inset-y-[6%] right-[5%]', bar: 'inset-x-[4%] top-1/2 -translate-y-1/2' }

/** Pick a look, see it with the coin's real numbers, copy the link. */
export function StreamSetup() {
  const query = useSearchParams()
  const asked = query.get('coin')
  const [slug, setSlug] = useState(asked && /^[\w-]{1,44}$/.test(asked) ? asked : FEATURED_SLUG)
  const [onSite, setOnSite] = useState(query.get('for') === 'site')
  const [picked, setPicked] = useState<Look>('full')
  const [inSol, setInSol] = useState(false)
  const [replay, setReplay] = useState(0)
  const coins = useListings()
  const market = useListing(slug)?.market
  // A whole screen has no place on a website.
  const siteLook: SiteLook = picked === 'bar' ? 'bar' : 'card'
  const look = onSite ? siteLook : picked
  const { width, height } = LOOKS[look]
  const about = onSite ? SITE_LOOKS[siteLook].about : LOOKS[look].about
  const ticker = coins?.find(c => c.token.slug === slug)?.token.ticker
  const never = market != null && lastPaidOf(market) == null

  return (
    <div className="mt-10 grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0">
        <div role="group" aria-label="Where it goes" className="mb-5 flex gap-6 border-b border-line">
          {[false, true].map(site => (
            <button
              key={String(site)}
              type="button"
              aria-pressed={onSite === site}
              onClick={() => setOnSite(site)}
              className={`display -mb-px min-h-11 border-b-2 pb-1.5 text-xl font-semibold sm:text-2xl ${onSite === site ? 'border-accent text-ink' : 'border-transparent text-ink-3 hover:text-ink'}`}
            >
              {site ? 'Your website' : 'Your stream'}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Look" className={`grid gap-2 ${onSite ? 'grid-cols-2' : 'grid-cols-3'}`}>
          {(onSite ? SITE_LOOK_NAMES : LOOK_NAMES).map(name => (
            <button
              key={name}
              type="button"
              aria-pressed={look === name}
              onClick={() => setPicked(name)}
              className={`min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold ${look === name ? 'border-ink bg-ink text-abyss' : 'border-line-strong text-ink-2 hover:border-ink-3 hover:text-ink'}`}
            >
              {onSite && name === 'card' ? 'Card' : LOOKS[name].name}
            </button>
          ))}
        </div>
        {/* Somebody's stream or website, with the overlay where it would be. */}
        <div className="stream-screen relative mt-3 aspect-video overflow-hidden rounded-lg border border-line-strong">
          <span aria-hidden className={`display absolute inset-0 text-3xl font-semibold text-ink-3 sm:text-5xl ${onSite ? 'p-[5%]' : 'grid place-items-center pb-[12%]'}`}>
            {onSite ? 'Your website' : 'Your stream'}
          </span>
          <div
            className={`absolute ${onSite ? ON_SITE[siteLook] : PLACE[look]}`}
            style={onSite ? { aspectRatio: SITE_LOOKS[siteLook].shape } : look === 'full' ? undefined : { aspectRatio: `${width} / ${height}`, ...(look === 'card' ? { height: `${(height / 1080) * 100}%` } : {}) }}
          >
            <Overlay key={`${slug}:${look}:${onSite}`} slug={slug} look={look} inSol={inSol} replay={replay} />
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-ink-2">{about}</p>
          <button type="button" className={PLAIN} disabled={!market || never} onClick={() => setReplay(n => n + 1)}>
            {never ? 'No payout yet' : 'Play the last payout'}
          </button>
        </div>
        <div className="mt-8">
          <p className={LABEL}>{onSite ? 'Your code' : 'Your link'}</p>
          <CopyLine value={onSite ? embedCode(SITE_URL, slug, ticker ?? slug, siteLook, { inSol }) : `${SITE_URL}${overlayPath(slug, look, { inSol })}`}>
            <a href={overlayPath(slug, look, { inSol, onSite, replay: true })} target="_blank" rel="noopener" className={PLAIN}>
              Open
            </a>
          </CopyLine>
        </div>
      </div>

      <div className="grid content-start gap-7">
        {coins && coins.length > 1 && (
          <label className="block">
            <span className={LABEL}>Coin</span>
            <select value={slug} onChange={e => setSlug(e.target.value)} className="mt-1.5 min-h-11 w-full rounded-lg border border-line bg-deep px-3 text-base text-ink sm:text-sm">
              {coins.map(c => (
                <option key={c.token.slug} value={c.token.slug}>
                  ${c.token.ticker}
                </option>
              ))}
            </select>
          </label>
        )}
        <div>
          <p className={LABEL}>Show amounts in</p>
          <div role="group" aria-label="Show amounts in" className="mt-1.5 inline-flex rounded-lg border border-line p-0.5 font-mono text-xs">
            {[false, true].map(s => (
              <button key={String(s)} type="button" aria-pressed={inSol === s} onClick={() => setInSol(s)} className={`min-h-11 min-w-16 rounded-md px-3 ${inSol === s ? 'bg-ink text-abyss' : 'text-ink-2 hover:text-ink'}`}>
                {s ? 'SOL' : 'USD'}
              </button>
            ))}
          </div>
        </div>
        <ol className="grid gap-4 text-sm text-ink-2">
          {(onSite ? SITE_STEPS : [
            <>
              In OBS, press + under Sources and pick <b className="text-ink">Browser</b>.
            </>,
            <>
              Paste the link. Set the width to <b className="font-mono text-ink">{width}</b> and the height to <b className="font-mono text-ink">{height}</b>.
            </>,
            <>Press OK. The rest of the picture is see-through, and it runs by itself from there.</>,
          ]).map((step, i) => (
            <li key={i} className="grid grid-cols-[2rem_1fr]">
              <span className="display text-2xl leading-none font-semibold text-red">{i + 1}</span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
        <p className="border-l-4 border-line-strong pl-4 text-sm text-ink-3">
          {onSite ? 'It only shows numbers. It asks your visitors for nothing, it can’t read your page, and a click on it opens the pot here.' : 'Streamlabs and other apps work too, if they can show a web page as a source.'} Buys from {SHOUT_SOL} SOL up are called out, with the wallet’s short address.
        </p>
      </div>
    </div>
  )
}

const SITE_STEPS = [
  <>Copy the code.</>,
  <>
    Paste it into your page where the pot should be. In WordPress, Wix, Squarespace or Framer, that is a block called <b className="text-ink">Embed</b> or <b className="text-ink">Custom HTML</b>.
  </>,
  <>It takes the width it is given, and stays live by itself.</>,
]

/** What stands there until the page knows which coin was asked for. */
export function SetupWaiting() {
  return (
    <div className="mt-10 grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1fr)_340px]" aria-busy="true">
      <div className="stream-screen mt-14 aspect-video rounded-lg border border-line-strong" />
      <span className={`${BUTTON} invisible`} />
    </div>
  )
}
