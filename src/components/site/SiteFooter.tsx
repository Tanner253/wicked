import Link from 'next/link'
import { BRAND, LINKS } from '@/lib/brand'
import { listingsOpen } from '@/live/listings-config'
import { LAUNCHED, OUR_TOKEN, pumpFunCoin } from '@/live/public'
import { BrandMark } from './BrandMark'
import { MusicSwitch } from './MusicSwitch'

const COLUMNS = [
  {
    title: 'Product',
    links: [
      { href: '/tokens', label: 'Tokens' },
      { href: '/winners', label: 'Winners' },
      { href: '/launch', label: 'List a token' },
      ...(listingsOpen() ? [{ href: '/what-if', label: 'Look back at a coin' }] : []),
      { href: '/stream', label: 'Pot widget and overlay' },
      { href: '/memes', label: 'Memes' },
      { href: '/run', label: 'Play John Wicked' },
      ...(LAUNCHED ? [{ href: '/wrapped', label: 'Your 2026, wrapped' }] : []),
    ],
  },
  {
    title: 'Learn',
    links: [
      { href: '/how-it-works', label: 'How it works' },
      { href: '/tokenomics', label: 'Tokenomics' },
      { href: '/how-it-works#rules', label: 'The rules' },
      { href: '/how-it-works#faq', label: 'FAQ' },
    ],
  },
  {
    title: 'Check us',
    links: [
      ...(OUR_TOKEN ? [{ href: `/t/${OUR_TOKEN.slug}/payouts`, label: 'Every round so far' }] : []),
      { href: LINKS.code, label: 'Source code ↗' },
      { href: LINKS.x, label: '@WickedPF on X ↗' },
      ...(OUR_TOKEN ? [{ href: pumpFunCoin(OUR_TOKEN.mint), label: '$WICK on pump.fun ↗' }] : []),
    ],
  },
]

export function SiteFooter() {
  return (
    // The poster's paper, full bleed: every page ends on cream, with a red rule like a print's registration mark.
    <footer className="on-cream mt-24 border-t-4 border-red bg-ink text-abyss">
      <div className="mx-auto grid max-w-7xl grid-cols-2 gap-x-6 gap-y-10 px-4 py-12 sm:px-6 md:grid-cols-[1.5fr_1fr_1fr_1fr] md:gap-x-10">
        <div className="max-md:col-span-2">
          <p className="flex items-center gap-2 display text-2xl font-semibold">
            <BrandMark size={34} />
            Wicked
          </p>
          <p className="mt-3 font-mono text-xs text-accent-2">{BRAND.line}</p>
          <p className="mt-2 max-w-sm text-sm text-abyss/75">
            Trading fees fill a pot. Every round it pays the holders furthest below their average buy, as long as they never sold or sent tokens away.
          </p>
          {LAUNCHED && (
            <p className="mt-2">
              <MusicSwitch place="foot" />
            </p>
          )}
        </div>
        {COLUMNS.map(col => (
          <div key={col.title}>
            <p className="font-mono text-[11px] tracking-wider text-abyss/70 uppercase">{col.title}</p>
            <ul className="mt-1 grid text-sm">
              {col.links.map(l => (
                <li key={l.href}>
                  <Link href={l.href} {...(l.href.startsWith('https:') ? { target: '_blank', rel: 'noopener noreferrer' } : {})} className="inline-flex min-h-11 items-center font-medium text-abyss underline-offset-4 hover:underline">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-abyss/15">
        {/* Room on the right, where John stands in the corner of a narrow page (components/john). */}
        <p className="mx-auto max-w-7xl px-4 py-5 text-xs text-abyss/70 max-lg:pr-24 sm:px-6 sm:max-lg:pr-28">
          Memecoins are volatile and you can lose everything you put in. Nothing here is financial advice, and a payout is never guaranteed.
        </p>
      </div>
    </footer>
  )
}
