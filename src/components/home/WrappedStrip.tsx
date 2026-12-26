import Link from 'next/link'
import { Bow } from '@/components/wrapped/Bow'
import { YEAR } from '@/lib/wrapped'
import './wrapped-strip.css'

/** The way into Wicked Wrapped (/wrapped) from the homepage: the present, lying across the year. */
export function WrappedStrip({ ticker }: { ticker: string }) {
  return (
    <section aria-labelledby="wrapped-heading" className="border-t border-line py-14">
      <div className="ws on-violet">
        <p className="ws-year display" aria-hidden>
          {YEAR}
        </p>
        <span className="ws-stick" aria-hidden>
          {/* eslint-disable-next-line @next/next/no-img-element -- the poster's own cut-out, already used by the opening */}
          <img src="/brand/intro-stick.webp" alt="" width={232} height={1088} loading="lazy" />
          <Bow className="ws-bow" />
        </span>
        <div className="ws-words">
          <h2 id="wrapped-heading" className="display text-4xl leading-[0.95] font-bold sm:text-5xl">
            Your {YEAR} on ${ticker}, wrapped.
          </h2>
          <p className="mt-4 max-w-sm font-medium">Every buy, the drop you sat through, how long you held and what the pot paid. Then find out what kind of holder you were.</p>
          <Link href="/wrapped" className="mt-6 inline-flex min-h-12 items-center rounded-lg bg-abyss px-6 font-semibold text-ink hover:bg-ink hover:text-abyss">
            Unwrap it
          </Link>
        </div>
      </div>
    </section>
  )
}
