import type { ReactNode } from 'react'
import { SITE_URL } from '@/lib/site'
import './flyer.css'

const TABS = 9

/** What a coin's holders missed, as a flyer for something lost. The picture on it is the coin's own. */
export function Flyer({ photo, sum, usd, seen, small }: { photo: ReactNode; sum: string; usd: string | null; seen: ReactNode; small: string }) {
  return (
    <article className="flyer" aria-label="Flyer">
      <div className="flyer-paper">
        <p className="flyer-lost display">LOST</p>
        <div className="mt-8 flex items-center gap-5">
          <div className="flyer-photo">{photo}</div>
          <p className="min-w-0">
            <span className="display block text-4xl leading-none font-semibold text-accent-2 min-[420px]:text-5xl">{sum}</span>
            {usd && <span className="mt-2 block font-mono text-sm font-semibold">{usd}</span>}
          </p>
        </div>
        <p className="mt-6 text-lg leading-snug font-semibold break-words">{seen}</p>
        <p className="mt-3 font-mono text-[11px] leading-relaxed">{small}</p>
      </div>
      <ul className="flyer-tabs" aria-hidden>
        {Array.from({ length: TABS }, (_, i) => (
          <li key={i}>{SITE_URL.replace(/^https?:\/\//, '')}</li>
        ))}
      </ul>
    </article>
  )
}
