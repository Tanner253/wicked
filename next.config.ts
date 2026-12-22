import type { NextConfig } from 'next'

/** Applied to every response. The site embeds nothing and is embedded nowhere. */
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
]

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
    return [{ source: '/t/blast/:path*', destination: '/t/wick/:path*', permanent: false }]
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }]
  },
}

export default nextConfig
