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
const mint = process.env.NEXT_PUBLIC_TOKEN_MINT?.trim() ?? ''

/** True when NEXT_PUBLIC_TOKEN_MINT is set at all, valid or not. */
export const MINT_SET = mint !== ''

/** The live token's mint, or null when the site runs the demo. */
export const LIVE_MINT: string | null = BASE58.test(mint) ? mint : null

export const IS_LIVE = LIVE_MINT !== null

const payoutWallet = process.env.NEXT_PUBLIC_PAYOUT_WALLET?.trim() ?? ''

/**
 * The payout wallet's address, published so anyone can watch the pot. It must
 * be the address of PAYOUT_WALLET_PRIVATE_KEY; /api/live/status says if it isn't.
 */
export const PAYOUT_WALLET: string | null = IS_LIVE && BASE58.test(payoutWallet) ? payoutWallet : null

/** The live token as a listing. Same shape as a demo token, so every page can show it. */
export const LIVE_TOKEN: (DemoToken & { mint: string }) | null = LIVE_MINT
  ? {
      mint: LIVE_MINT,
      slug: read('slug', process.env.NEXT_PUBLIC_TOKEN_SLUG, 'wick'),
      name: read('name', process.env.NEXT_PUBLIC_TOKEN_NAME, 'Wicked'),
      ticker: read('ticker', process.env.NEXT_PUBLIC_TOKEN_TICKER, 'WICK'),
      tagline: read('tagline', process.env.NEXT_PUBLIC_TOKEN_TAGLINE, 'The platform token. Its pot pays its own deepest holders.'),
      seed: 0,
      ageMinutes: 0,
      hue: 268,
      platform: true,
    }
  : null

export const solscanTx = (signature: string) => `https://solscan.io/tx/${signature}`
export const solscanAccount = (address: string) => `https://solscan.io/account/${address}`
export const pumpFunCoin = (mint: string) => `https://pump.fun/coin/${mint}`
