import type { MetadataRoute } from 'next'
import { LISTED } from '@/data/tokens'
import { SITE_URL } from '@/lib/site'
import { listingsOpen } from '@/live/listings-config'
import { LAUNCHED } from '@/live/public'

export default function sitemap(): MetadataRoute.Sitemap {
  const pages = ['', '/tokens', '/winners', '/how-it-works', '/tokenomics', '/launch', ...(listingsOpen() ? ['/what-if'] : []), '/stream', '/memes', '/run', ...(LAUNCHED ? ['/wrapped'] : [])]
  const tokens = LISTED.flatMap(t => [`/t/${t.slug}`, `/t/${t.slug}/payouts`, `/t/${t.slug}/hands`, `/t/${t.slug}/stats`])
  return [...pages, ...tokens].map(path => ({ url: `${SITE_URL}${path}` }))
}
