import Link from 'next/link'
import { connection } from 'next/server'
import { mostWanted } from '@/live/look-back-server'
import { CoinPhoto } from './CoinPhoto'
import { holders } from './words'
import './flyer.css'

/** The coins whose holders signed for a pot, as small flyers side by side. Nothing at all until there are some. */
export async function MostWanted() {
  await connection()
  const coins = await mostWanted().catch(() => [])
  if (!coins.length) return null
  return (
    <section aria-labelledby="most-wanted" className="lg:col-span-2">
      <h2 id="most-wanted" className="display text-3xl font-semibold sm:text-4xl">
        Most wanted
      </h2>
      <p className="mt-2 max-w-xl text-ink-2">Their holders signed for a pot. None of these coins is listed here yet.</p>
      <ul className="mt-8 grid grid-cols-2 gap-x-5 gap-y-8 sm:grid-cols-3 lg:grid-cols-6">
        {coins.map(c => (
          <li key={c.mint}>
            <Link href={`/what-if/${c.mint}`} className="wanted">
              <span className="wanted-word display">WANTED</span>
              <span className="wanted-photo">
                <CoinPhoto mint={c.mint} ticker={c.ticker} size={96} />
              </span>
              <span className="mt-3 block truncate font-semibold">${c.ticker}</span>
              <span className="block font-mono text-xs">{holders(c.n)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
