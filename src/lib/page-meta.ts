import type { Metadata } from 'next'

/** The site's own share card, named wherever a page sets its share text: doing that drops the root's image. */
export const SITE_CARD = { url: '/opengraph-image', width: 1200, height: 630, alt: 'Wicked: a giant lit stick of dynamite and a tiny bagholder standing firm in its shadow.' }

/** A page's title and description, for its tab, search results and link previews alike. */
export const pageMeta = (title: string, description: string, path: string): Metadata => ({
  title,
  description,
  alternates: { canonical: path },
  openGraph: { type: 'website', siteName: 'Wicked', title: `${title} · Wicked`, description, url: path, images: [SITE_CARD] },
  twitter: { card: 'summary_large_image', title: `${title} · Wicked`, description, images: [SITE_CARD] },
})
