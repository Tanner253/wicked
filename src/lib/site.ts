/** Where the site lives. Vercel sets this at build time, and next.config.ts passes it on to the browser; locally it is the dev server. */
export const SITE_URL = process.env.VERCEL_PROJECT_PRODUCTION_URL
  ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  : 'http://localhost:3000'
