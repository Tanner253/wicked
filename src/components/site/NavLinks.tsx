'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

const NAV = [
  { href: '/tokens', label: 'Tokens', short: 'Tokens' },
  { href: '/winners', label: 'Winners', short: 'Winners' },
  { href: '/how-it-works', label: 'How it works', short: 'Rules' },
  { href: '/tokenomics', label: 'Tokenomics', short: 'Burn' },
  { href: '/memes', label: 'Memes', short: 'Memes' },
]

function isActive(path: string, href: string) {
  return path === href || path.startsWith(`${href}/`) || (href === '/tokens' && path.startsWith('/t/'))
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
        className={`inline-flex min-h-11 shrink-0 items-center rounded-md px-1 text-sm sm:px-2.5 whitespace-nowrap ${on ? 'text-ink' : 'text-ink-3 hover:text-ink'}`}
      >
        <span className="sm:hidden">{item.short}</span>
        <span className="hidden sm:inline">{item.label}</span>
      </Link>
    )
  })
}

/** Reads the URL, so it must sit inside <Suspense> with <NavLinks /> as the fallback. */
export function ActiveNavLinks() {
  return <NavLinks path={usePathname()} />
}
