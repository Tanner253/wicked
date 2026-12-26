import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Wrapped } from '@/components/wrapped/Wrapped'
import { YEAR } from '@/lib/wrapped'
import { LAUNCHED, LIVE_TOKEN } from '@/live/public'

const title = `Your ${YEAR}, wrapped`
const description = `Put in your wallet and see your ${YEAR} on $WICK as a story: every buy, the drop you sat through, how long you held and what the pot paid.`

// Its own card, not the site's (opengraph-image.tsx, next to this).
export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/wrapped' },
  openGraph: { type: 'website', siteName: 'Wicked', title: `${title} · Wicked`, description, url: '/wrapped' },
  twitter: { card: 'summary_large_image', title: `${title} · Wicked`, description },
}

export default function WrappedPage() {
  // The demo has no year of anybody's.
  if (!LAUNCHED || !LIVE_TOKEN) notFound()
  return <Wrapped wallet={null} ticker={LIVE_TOKEN.ticker} />
}
