import Link from 'next/link'
import { Suspense } from 'react'
import { BrandMark } from './BrandMark'
import { BurnFuse } from './BurnFuse'
import { FollowX } from './FollowX'
import { LAUNCHED } from '@/live/public'
import { MusicManners, MusicSwitch } from './MusicSwitch'
import { ActiveNavLinks, NavLinks } from './NavLinks'

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-abyss">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-2 px-4 sm:gap-3 sm:px-6 md:gap-4">
        <Link href="/" aria-label="Wicked, home" className="flex shrink-0 items-center gap-2.5 rounded-md focus-visible:outline-2 focus-visible:outline-accent">
          <BrandMark size={30} />
          <span className="display hidden text-lg font-semibold min-[430px]:inline">Wicked</span>
        </Link>
        <nav aria-label="Main" className="-mx-1 flex min-w-0 flex-1 overflow-x-auto [scrollbar-width:none] md:ml-4">
          <Suspense fallback={<NavLinks />}>
            <ActiveNavLinks />
          </Suspense>
        </nav>
        {LAUNCHED && (
          <>
            <MusicSwitch place="bar" />
            <Suspense fallback={null}>
              <MusicManners />
            </Suspense>
          </>
        )}
        <FollowX />
        <Link
          href="/launch"
          className="hidden shrink-0 rounded-lg bg-accent px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-accent-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:inline-block"
        >
          List a token
        </Link>
      </div>
      <BurnFuse />
    </header>
  )
}
