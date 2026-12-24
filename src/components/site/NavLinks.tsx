'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { FEATURED_SLUG } from '@/data/tokens'

const CHART = `/t/${FEATURED_SLUG}`

const NAV = [
  { href: CHART, label: 'Chart', short: 'Chart' },
  { href: '/tokens', label: 'Tokens', short: 'Tokens' },
  { href: '/winners', label: 'Winners', short: 'Winners' },
  { href: '/how-it-works', label: 'How it works', short: 'Rules' },
  // The burn right under the header opens it too, so a small screen has it there.
  { href: '/tokenomics', label: 'Tokenomics', short: 'Burn', roomy: true },
  { href: '/memes', label: 'Memes', short: 'Memes' },
  { href: '/run', label: 'Game', short: 'Game' },
]

function isActive(path: string, href: string) {
  return path === href || path.startsWith(`${href}/`) || (href === '/tokens' && path.startsWith('/t/') && path !== CHART && !path.startsWith(`${CHART}/`))
}

/** The nav without an active state: what prerendering shows until the URL is known. */
export function NavLinks({ path = null }: { path?: string | null }) {
  return NAV.map(item => {
    const on = path != null && isActive(path, item.href)
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={on ? 'page' : undefined}
        className={`${'roomy' in item ? 'max-lg:hidden ' : ''}inline-flex min-h-11 shrink-0 items-center rounded-md px-[3px] text-[13px] max-[374px]:text-xs md:px-2 md:text-sm lg:px-2.5 whitespace-nowrap ${on ? 'text-ink' : 'text-ink-3 hover:text-ink'}`}
      >
        <span className="lg:hidden">{item.short}</span>
        <span className="hidden lg:inline">{item.label}</span>
      </Link>
    )
  })
}

/** Reads the URL, so it must sit inside <Suspense> with <NavLinks /> as the fallback. */
export function ActiveNavLinks() {
  return <NavLinks path={usePathname()} />
}
