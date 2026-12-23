import type { DemoToken } from '@/demo/tokens'

/**
 * Live mode's public settings. Safe in the browser: everything here is read
 * from NEXT_PUBLIC_ variables, which Next inlines at build time, so changing
 * one needs a redeploy (as every env change on Vercel does).
 *
 * Setting NEXT_PUBLIC_TOKEN_MINT is what switches the site from the demo to
 * the real token. Without it the site runs the demo, unchanged.
 */

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

function read(name: string, value: string | undefined, fallback: string): string {
  const v = value?.trim()
  if (!v) return fallback
  if (name === 'slug' && !/^[a-z0-9-]{1,32}$/.test(v)) return fallback
  return v
}

// Each variable is spelled out in full so Next can inline it.
const ours = process.env.NEXT_PUBLIC_TOKEN_MINT?.trim() ?? ''
const practice = process.env.NEXT_PUBLIC_PRACTICE_MINT?.trim() ?? ''
// Our own coin always wins: setting it ends a practice run, whatever else is still set.
const mint = ours || practice

/** True when a mint is set at all, valid or not. */
export const MINT_SET = mint !== ''

/** The live token's mint, or null when the site runs the demo. */
export const LIVE_MINT: string | null = BASE58.test(mint) ? mint : null

export const IS_LIVE = LIVE_MINT !== null

/**
 * A practice run: NEXT_PUBLIC_PRACTICE_MINT is set and NEXT_PUBLIC_TOKEN_MINT
 * isn't. The site follows somebody else's coin under $WICK's rules, to
 * watch the payouts work on real trades. Nothing is ever sent (practice.ts), and
 * every page says so and not to buy.
 */
export const PRACTICE_RUN = IS_LIVE && ours === ''

/** The one coin that is listed without burning $WICK: our own, for practice. Fixed when the site is built, so nothing a visitor sends can name another. */
export const PRACTICE_MINT: string | null = BASE58.test(practice) ? practice : null

const payoutWallet = process.env.NEXT_PUBLIC_PAYOUT_WALLET?.trim() ?? ''

/**
 * The payout wallet's address, published so anyone can watch the pot. It must
 * be the address of PAYOUT_WALLET_PRIVATE_KEY; /api/live/status says if it isn't.
 */
export const PAYOUT_WALLET: string | null = IS_LIVE && !PRACTICE_RUN && BASE58.test(payoutWallet) ? payoutWallet : null

/** The live token as a listing. Same shape as a demo token, so every page can show it. */
export const LIVE_TOKEN: (DemoToken & { mint: string }) | null = LIVE_MINT
  ? {
      mint: LIVE_MINT,
      // Somebody else's coin never carries our name, whatever is or isn't set.
      slug: PRACTICE_RUN ? 'practice' : read('slug', process.env.NEXT_PUBLIC_TOKEN_SLUG, 'wick'),
      name: PRACTICE_RUN ? read('name', process.env.NEXT_PUBLIC_PRACTICE_NAME, 'Practice coin') : read('name', process.env.NEXT_PUBLIC_TOKEN_NAME, 'Wicked'),
      ticker: PRACTICE_RUN ? read('ticker', process.env.NEXT_PUBLIC_PRACTICE_TICKER, 'PRACTICE') : read('ticker', process.env.NEXT_PUBLIC_TOKEN_TICKER, 'WICK'),
      tagline: PRACTICE_RUN
        ? 'Another project’s coin, used to practise payouts on real trades. Not ours. Do not buy.'
        : read('tagline', process.env.NEXT_PUBLIC_TOKEN_TAGLINE, 'The platform token. Its pot pays its own deepest holders.'),
      seed: 0,
      ageMinutes: 0,
      hue: PRACTICE_RUN ? 40 : 268,
      platform: !PRACTICE_RUN,
    }
  : null

/** Our own coin is live: not the demo, and not a practice run on somebody else's. */
export const LAUNCHED = IS_LIVE && !PRACTICE_RUN
export const OUR_TOKEN = LAUNCHED ? LIVE_TOKEN : null

export const solscanTx = (signature: string) => `https://solscan.io/tx/${signature}`
export const solscanAccount = (address: string) => `https://solscan.io/account/${address}`
export const pumpFunCoin = (mint: string) => `https://pump.fun/coin/${mint}`
export const dexScreener = (mint: string) => `https://dexscreener.com/solana/${mint}`
export const pumpFunProfile = (wallet: string) => `https://pump.fun/profile/${wallet}`
