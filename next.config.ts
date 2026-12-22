import type { NextConfig } from 'next'

/** Applied to every response. The site embeds nothing and is embedded nowhere. */
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
]

/**
 * The addresses the site had before gotwicked.fun. Pages opened there move to
 * the same page on the new address. /api stays put: Vercel calls the one-minute
 * check on a vercel.app address and doesn't follow redirects.
 */
const OLD_HOSTS = ['gotwicked.vercel.app', 'topblast-v2.vercel.app']

/** In a practice run (src/live/public.ts) the coin on the site isn't $WICK, so $WICK's page points at the practice one. */
const PRACTICE = !process.env.NEXT_PUBLIC_TOKEN_MINT?.trim() && !!process.env.NEXT_PUBLIC_PRACTICE_MINT?.trim()

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  // Brand art never changes in place (new art gets a new file name): transform once, cache for a year, WebP only.
  images: { formats: ['image/webp'], minimumCacheTTL: 31_536_000 },
  // Share cards render at request time and read their typefaces and brand art from disk.
  outputFileTracingIncludes: { '/**/*': ['./assets/fonts/*.woff', './assets/brand/*'] },
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
  // The platform token was called TopBlast ($BLAST) until 22 December 2026: links shared before then still open.
  async redirects() {
    return [
      ...OLD_HOSTS.map(value => ({
        source: '/:path((?!api/).*)',
        has: [{ type: 'host' as const, value }],
        destination: 'https://gotwicked.fun/:path',
        permanent: true,
      })),
      { source: '/t/blast/:path*', destination: '/t/wick/:path*', permanent: false },
      // Links shared during the practice run open our own coin once it is live. Its rounds are not carried over, so neither is the rest of the path.
      PRACTICE
        ? { source: '/t/wick/:path*', destination: '/t/practice', permanent: false }
        : { source: '/t/practice/:path*', destination: `/t/${process.env.NEXT_PUBLIC_TOKEN_SLUG?.trim() || 'wick'}`, permanent: false },
    ]
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }]
  },
}

export default nextConfig
