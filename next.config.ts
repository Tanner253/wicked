import type { NextConfig } from 'next'
import { BROWSER_HOSTS } from './src/lib/hosts'

const DEV = process.env.NODE_ENV === 'development'

/**
 * What a page may load and talk to: this site and the few in lib/hosts.ts. No
 * script comes from anywhere else, and nothing may frame the site or send a
 * form away from it. Two gaps, on purpose: pages are prerendered, which rules
 * out a nonce per visit, so Next's own inline scripts have to be allowed; and
 * coin art sits on gateways that redirect to hosts nobody can list beforehand,
 * so pictures may come from any https address.
 */
const policy = (framedBy: string) => [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${DEV ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "media-src 'self' data: blob:",
  `connect-src 'self' ${BROWSER_HOSTS.join(' ')}${DEV ? ' ws: http://localhost:*' : ''}`,
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  `frame-ancestors ${framedBy}`,
].join('; ')

/**
 * Applied to every response. The site embeds nothing and is embedded nowhere,
 * so nobody can put a page with a wallet button under their own.
 */
const securityHeaders = [
  { key: 'Content-Security-Policy', value: policy("'none'") },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
]

/** The one exception: the overlay shows numbers, asks for nothing, and is made to be put on a coin's own website. */
const EMBEDDED = '/overlay/:path*'
const NOT_EMBEDDED = '/:path((?!overlay/).*)'

/**
 * The addresses the site had before gotwicked.fun. Pages opened there move to
 * the same page on the new address. /api stays put: Vercel calls the one-minute
 * check on a vercel.app address and doesn't follow redirects.
 */
const OLD_HOSTS = ['gotwicked.vercel.app', 'topblast-v2.vercel.app']

/** In a practice run (src/live/public.ts) the coin on the site isn't $WICK, so $WICK's page points at the practice one. */
const PRACTICE = !process.env.NEXT_PUBLIC_TOKEN_MINT?.trim() && !!process.env.NEXT_PUBLIC_PRACTICE_MINT?.trim()

const nextConfig: NextConfig = {
  // Vercel tells only the server where the site lives. The browser needs it too: the game puts it in the posts and on the pictures it makes.
  env: { VERCEL_PROJECT_PRODUCTION_URL: process.env.VERCEL_PROJECT_PRODUCTION_URL ?? '' },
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
    return [
      { source: '/:path*', headers: securityHeaders },
      // The older way to say it, which can't be taken back further down. The policy can: the last one counts.
      { source: NOT_EMBEDDED, headers: [{ key: 'X-Frame-Options', value: 'DENY' }] },
      { source: EMBEDDED, headers: [{ key: 'Content-Security-Policy', value: policy('*') }] },
    ]
  },
}

export default nextConfig
