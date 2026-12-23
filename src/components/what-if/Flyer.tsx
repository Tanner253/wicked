import type { CSSProperties, ReactNode } from 'react'
import { SITE_URL } from '@/lib/site'
import { holders } from './words'
import './flyer.css'

const TABS = 9
/** The order tabs go in. The last one always stays, so there is still one to take. */
const TAKEN = [5, 2, 7, 0, 4, 8, 1, 6]

/**
 * What a coin's holders missed, as a flyer for something lost. The picture on it
 * is the coin's own. `wants` is how many holders signed for a pot: a tab is gone
 * for each, and none is ever missing for show.
 */
export function Flyer({ photo, sum, usd, seen, small, wants = 0 }: { photo: ReactNode; sum: string; usd: string | null; seen: ReactNode; small: string; wants?: number }) {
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
        {wants > 0 && <p className="flyer-stamp">{holders(wants)} {wants === 1 ? 'wants' : 'want'} it found</p>}
        <p className="mt-3 font-mono text-[11px] leading-relaxed">{small}</p>
      </div>
      <ul className="flyer-tabs" aria-hidden>
        {Array.from({ length: TABS }, (_, i) => {
          const turn = TAKEN.indexOf(i)
          const gone = turn >= 0 && turn < wants
          return (
            <li key={i} className={gone ? 'gone' : undefined} style={gone ? { '--turn': turn } as CSSProperties : undefined}>
              <span>{SITE_URL.replace(/^https?:\/\//, '')}</span>
            </li>
          )
        })}
      </ul>
    </article>
  )
}
