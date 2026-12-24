import { rulesFor } from '@/engine/listing'
import { SITE_URL } from '@/lib/site'
import { isAddress } from './address'
import { env, liveConfig, num, type LiveConfig } from './config'
import { readSeeds, type Seeds } from './listing-wallet'
import type { ListingDoc } from './listings'
import { LAUNCHED, PRACTICE_MINT } from './public'

/**
 * The settings for other projects' listings. Server only, like config.ts, and
 * built on it: listings share the database, the RPC and the platform wallet.
 *
 * | Variable | Needed for |
 * | --- | --- |
 * | LISTINGS_OPEN | `true` lets anybody list; one or more coin addresses let only those in, for a first test. Off by default |
 * | LISTING_WALLET_SEED | every listing's payout wallet (listing-wallet.ts): 64 random hex characters |
 * | LISTING_WALLET_SEED_OLD | secrets used before, comma-separated, for the listings made with them |
 * | LISTING_PAYOUTS_ENABLED=true | actually sending listings' payouts; off by default |
 * | LISTINGS_MAX | how many coins can be listed at once; 20 when unset, 50 at most |
 * | LISTING_MAX_EVENTS | trades and transfers kept for one coin, after which its rounds stop; 250,000 when unset |
 * | LISTINGS_DB_MB | how big the whole database may get before listings stop, so $WICK's own rounds always have room; 400 when unset, which fits a free 512 MB plan |
 * | LISTINGS_BLOCKED | coins to take off the site, comma-separated. Their books are kept |
 *
 * Listing burns $WICK, so before $WICK is live nobody can list, whatever
 * LISTINGS_OPEN says, except the coin in NEXT_PUBLIC_PRACTICE_MINT.
 *
 * LISTINGS_OPEN only decides who can list. Coins that are already listed go on
 * being paid when it is switched off: their pots are holders' money.
 */
export interface ListingsConfig {
  open: 'closed' | 'test' | 'open'
  /** With `test`, the coins that may be listed. */
  testMints: ReadonlySet<string>
  /** What is still missing or wrong, when LISTINGS_OPEN asks for them to be open. */
  missing: string[]
  seeds: Seeds
  payoutsEnabled: boolean
  /** Settings that stop every listing's payouts until they are fixed. */
  errors: string[]
  max: number
  blocked: ReadonlySet<string>
  /** The site's host, which every listing signature names. */
  site: string
  /** $WICK once it is live: what a listing burns, and what buybacks buy. */
  burnMint: string | null
  /** Our own practice coin, which is listed without a burn. */
  practiceMint: string | null
  maxEvents: number
  /** Bytes the whole database may take before listings stop storing trades. */
  maxBytes: number
  base: LiveConfig
}

const addresses = (name: string) => (env(name) ?? '').split(/[\s,]+/).filter(Boolean)

/** Null on the demo site: it has no database and no chain to list anything on. */
export function listingsConfig(): ListingsConfig | null {
  const base = liveConfig()
  if (!base) return null
  const seeds = readSeeds(env('LISTING_WALLET_SEED'), env('LISTING_WALLET_SEED_OLD'))
  const asked = env('LISTINGS_OPEN')
  const wanted = !asked || /^false$/i.test(asked) ? 'closed' : /^true$/i.test(asked) ? 'open' : 'test'
  const test = wanted === 'test' ? addresses('LISTINGS_OPEN') : []
  // Its share would be left in a wallet nobody holds the key of as text.
  const errors = base.platformWallet ? [] : ['PLATFORM_WALLET is not set, or is not a Solana address']
  const blocked = addresses('LISTINGS_BLOCKED')
  const missing = [
    ...(test.every(isAddress) ? [] : ['LISTINGS_OPEN must be true, false, or coin addresses']),
    ...(seeds.current || seeds.errors.length ? [] : ['LISTING_WALLET_SEED is not set']),
    ...seeds.errors,
    ...errors,
    ...(base.mongoUri ? [] : ['MONGODB_URI is not set']),
    ...(base.rpcUrl ? [] : ['SOLANA_RPC_URL is not set']),
    ...(base.cronSecret ? [] : ['CRON_SECRET is not set']),
  ]
  return {
    open: missing.length ? 'closed' : wanted,
    testMints: new Set(test),
    missing: [...(wanted === 'closed' ? [] : missing), ...blocked.filter(b => !isAddress(b)).map(b => `LISTINGS_BLOCKED: “${b.slice(0, 12)}” is not a coin’s address, so nothing is blocked by it`)],
    seeds,
    payoutsEnabled: env('LISTING_PAYOUTS_ENABLED')?.toLowerCase() === 'true',
    errors: [...errors, ...seeds.errors],
    // Six run at a time, twenty seconds each at worst: more than this could miss a round.
    max: num('LISTINGS_MAX', 20, 1, 50),
    maxEvents: num('LISTING_MAX_EVENTS', 250_000, 1_000, 10_000_000),
    maxBytes: num('LISTINGS_DB_MB', 400, 50, 10_000_000) * 1e6,
    blocked: new Set(blocked),
    site: new URL(SITE_URL).host,
    burnMint: LAUNCHED ? base.mint : null,
    practiceMint: PRACTICE_MINT,
    base,
  }
}

/** Only our own practice coin skips the burn. Nothing from a request is looked at here. */
export const needsBurn = (c: ListingsConfig, mint: string) => mint !== c.practiceMint

export const NOT_LIVE_YET = 'Listing a coin burns $WICK, so listings open once $WICK is live.'

/** Why this coin can't be listed, going by the settings alone. Null when it may be. */
export function shut(c: ListingsConfig, mint: string): { why: string; status: number } | null {
  if (c.open === 'closed') return { why: 'Listings aren’t open yet.', status: 503 }
  if (mint === c.burnMint || (mint === c.base.mint && needsBurn(c, mint))) return { why: 'This coin already has its own page here.', status: 409 }
  if (c.blocked.has(mint)) return { why: 'This coin can’t be listed here.', status: 403 }
  if (c.open === 'test' && !c.testMints.has(mint)) return { why: 'Listings aren’t open to everybody yet.', status: 403 }
  if (!c.burnMint && needsBurn(c, mint)) return { why: NOT_LIVE_YET, status: 503 }
  return null
}

/** Whether `/launch` is the real thing, for the pages. */
export function listingsOpen(): boolean {
  const c = listingsConfig()
  return c?.open === 'open' && c.burnMint != null
}

/** One listing's own settings: what the site shares, and nothing of the site's own coin. */
export function configFor(c: ListingsConfig, doc: ListingDoc): LiveConfig {
  return {
    ...c.base,
    mint: doc.mint,
    slug: doc.mint,
    rules: rulesFor(doc.settings),
    practiceRun: false,
    webhookSecret: null,
    // Said once for all of them (Listings.tick).
    alerts: { webhookUrl: null, telegramToken: null, telegramChat: null },
    payoutKey: null,
    testPayoutKey: null,
    excludeWallets: [],
    listingErrors: c.errors,
    payoutsEnabled: c.payoutsEnabled && c.errors.length === 0,
    // Only $WICK's own payouts wait for a new high.
    payoutsOver: null,
    burnEnabled: c.base.burnEnabled && c.burnMint != null,
    // Several are read at once, and a slow one must not take every connection the RPC allows.
    rpcConcurrency: Math.max(4, Math.floor(c.base.rpcConcurrency / 3)),
  }
}
