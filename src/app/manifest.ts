import type { MetadataRoute } from 'next'
import { FEATURED_SLUG } from '@/data/tokens'

/** Lets a phone keep the site as an app. An iPhone only allows alerts from one that is on its Home Screen. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Wicked',
    short_name: 'Wicked',
    description: 'Trading fees fill a pot. When it’s full, the holders who are down the most get paid.',
    start_url: `/t/${FEATURED_SLUG}`,
    scope: '/',
    display: 'standalone',
    background_color: '#18181a',
    theme_color: '#18181a',
    icons: [
      { src: '/brand/app-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/brand/app-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/brand/app-mask-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
