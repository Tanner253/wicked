import { DEFAULT_SETTINGS, parseSettings, rulesFor, WICK_SETTINGS, wickRules } from '@/engine/listing'
import type { Rules } from '@/engine/rules'
import { isAddress } from './address'
import type { AlertConfig } from './alerts'
import { parseSecretKey } from './chain'
import { PAYOUT_LOCK } from './lock'
import { LIVE_MINT, LIVE_TOKEN, PRACTICE_RUN } from './public'

/**
 * Live mode's server settings. Secrets are read here and nowhere else, and
 * only by route handlers: never import this from a client component.
 *
 * | Variable | Needed for |
 * | --- | --- |
 * | NEXT_PUBLIC_TOKEN_MINT | switching the site to live mode |
 * | MONGODB_URI (+ MONGODB_DB) | everything live: the trade ledger and rounds |
 * | SOLANA_RPC_URL | backfill, pot, on-chain checks, payouts |
 * | SOLANA_HISTORY_RPC_URL | reading transactions from another RPC than the rest; SOLANA_RPC_URL when unset |
 * | RPC_CONCURRENCY | how many transactions are fetched at once where the bulk call isn't available; 12 when unset |
 * | NEXT_PUBLIC_PRACTICE_MINT (+ _NAME, _TICKER) | following somebody else's coin without a wallet (practice.ts); ignored once NEXT_PUBLIC_TOKEN_MINT is set |
 * | PRACTICE_TEST_PAYOUT=true | one real payout of 0.01 SOL in a practice run (testpay.ts) |
 * | HELIUS_WEBHOOK_SECRET | accepting trades pushed by a Helius raw webhook |
 * | PAYOUT_WALLET_PRIVATE_KEY | claiming creator fees and paying winners (a wallet in the coin's pump.fun fee split, or its creator) |
 * | PAYOUTS_ENABLED=true | actually sending payouts; off by default |
 * | PLATFORM_WALLET | where the platform share goes, a public address; without it, it stays in the payout wallet |
 * | MIN_BURN_SOL | how much burn share builds up before a buyback; 0.2 when unset |
 * | CRON_SECRET | calling /api/live/tick; Vercel's cron sends it by itself. Also opens /api/run/winners |
 * | TOPBLAST_LISTING | the token's reward settings as JSON (engine/listing.ts); defaults when unset |
 * | TOPBLAST_EXCLUDE | wallets never shown in line or paid (the launch wallet, team wallets), comma-separated |
 * | ALERT_WEBHOOK_URL, or TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID | telling the operator when something fails |
 */

export interface LiveConfig {
  mint: string
  slug: string
  mongoUri: string | null
  mongoDb: string | undefined
  rpcUrl: string | null
  /** Where transactions are read from. */
  historyRpcUrl: string | null
  rpcConcurrency: number
  /** The payout wallet is a stand-in without a key (practice.ts). */
  practiceRun: boolean
  webhookSecret: string | null
  payoutKey: string | null
  /** The payout wallet's key in a practice run that may make its one test payout (testpay.ts). Null in every other case. */
  testPayoutKey: string | null
  payoutsEnabled: boolean
  /** Payouts are paused until the price has been above this, SOL per token (lock.ts). Null when they aren't. */
  payoutsOver: number | null
  platformWallet: string | null
  cronSecret: string | null
  priorityMicroLamports: number
  minPayoutSol: number
  burnEnabled: boolean
  minBurnSol: number
  /** SOL always left in the payout wallet for fees and rent. */
  reserveSol: number
  jupiterUrl: string
  jupiterKey: string | null
  /** The rules this token runs under, from TOPBLAST_LISTING. */
  rules: Rules
  /** Wallets never in line or paid, from TOPBLAST_EXCLUDE: the launch wallet, team wallets. */
  excludeWallets: string[]
  /** Problems with the settings that decide who gets paid. Any problem turns payouts off: never pay under rules nobody chose. */
  listingErrors: string[]
  alerts: AlertConfig
}

export const env = (name: string) => {
  const v = process.env[name]?.trim()
  return v ? v : null
}

export const num = (name: string, fallback: number, min: number, max: number) => {
  const n = Number(env(name))
  return Number.isFinite(n) && n >= min && n <= max && env(name) != null ? n : fallback
}

/** $WICK burns part of its own fees first. A practice run stands in for a listed token, whose pot gets every fee. */
const rulesOf = PRACTICE_RUN ? rulesFor : wickRules

function listing(): { rules: Rules; listingErrors: string[] } {
  const raw = env('TOPBLAST_LISTING')
  let json: unknown = null
  try {
    json = raw ? JSON.parse(raw) : null
  } catch {
    return { rules: rulesOf(), listingErrors: ['TOPBLAST_LISTING is not valid JSON.'] }
  }
  const { settings, errors } = parseSettings(json, PRACTICE_RUN ? DEFAULT_SETTINGS : WICK_SETTINGS)
  return { rules: rulesOf(settings), listingErrors: errors.map(e => `TOPBLAST_LISTING: ${e}`) }
}

/**
 * TOPBLAST_EXCLUDE: addresses separated by commas, spaces or new lines. On
 * the fee-split route the coin's on-chain creator is the split's account, not
 * the launch wallet. The import finds that one by itself; this names any other.
 */
function excluded(): { excludeWallets: string[]; excludeErrors: string[] } {
  const parts = (env('TOPBLAST_EXCLUDE') ?? '').split(/[\s,]+/).filter(Boolean)
  const bad = parts.filter(p => !isAddress(p))
  return {
    excludeWallets: parts.filter(isAddress),
    excludeErrors: bad.map(p => `TOPBLAST_EXCLUDE: "${p.slice(0, 12)}" is not a Solana address.`),
  }
}

/** Null when the site runs the demo. */
export function liveConfig(): LiveConfig | null {
  if (!LIVE_MINT || !LIVE_TOKEN) return null
  const platform = env('PLATFORM_WALLET')
  const { rules, listingErrors: badListing } = listing()
  const { excludeWallets, excludeErrors } = excluded()
  const rpcUrl = secureUrl('SOLANA_RPC_URL')
  const listingErrors = [
    ...badListing,
    ...excludeErrors,
    // Unnoticed, a typo here would keep the platform's share in the payout wallet.
    ...(platform && !isAddress(platform) ? ['PLATFORM_WALLET is not a Solana address.'] : []),
    ...(isAddress(LIVE_MINT) ? [] : ['NEXT_PUBLIC_TOKEN_MINT is not a Solana address.']),
    ...(['SOLANA_RPC_URL', 'SOLANA_HISTORY_RPC_URL', 'JUPITER_API_URL', 'ALERT_WEBHOOK_URL'] as const).filter(n => env(n) && !secureUrl(n)).map(n => `${n} must be a full address that starts with https://.`),
  ]
  return {
    rules,
    listingErrors,
    excludeWallets,
    mint: LIVE_MINT,
    slug: LIVE_TOKEN.slug,
    mongoUri: env('MONGODB_URI'),
    mongoDb: env('MONGODB_DB') ?? undefined,
    rpcUrl,
    historyRpcUrl: secureUrl('SOLANA_HISTORY_RPC_URL') ?? rpcUrl,
    rpcConcurrency: num('RPC_CONCURRENCY', 12, 1, 100),
    practiceRun: PRACTICE_RUN,
    // The webhook delivers our own coin's trades. A practice run polls instead.
    webhookSecret: PRACTICE_RUN ? null : env('HELIUS_WEBHOOK_SECRET'),
    // Settlement never gets the key in a practice run: without it no round can pay, whatever else goes wrong.
    payoutKey: PRACTICE_RUN ? null : env('PAYOUT_WALLET_PRIVATE_KEY'),
    testPayoutKey: PRACTICE_RUN && env('PRACTICE_TEST_PAYOUT')?.toLowerCase() === 'true' ? env('PAYOUT_WALLET_PRIVATE_KEY') : null,
    // A practice run settles its rounds like real ones, with a wallet that sends nothing.
    payoutsEnabled: (PRACTICE_RUN || env('PAYOUTS_ENABLED')?.toLowerCase() === 'true') && listingErrors.length === 0,
    payoutsOver: !PRACTICE_RUN && LIVE_MINT === PAYOUT_LOCK.mint ? PAYOUT_LOCK.above : null,
    platformWallet: platform && isAddress(platform) ? platform : null,
    cronSecret: env('CRON_SECRET'),
    priorityMicroLamports: num('PRIORITY_FEE_MICROLAMPORTS', 200_000, 0, 50_000_000),
    minPayoutSol: num('MIN_PAYOUT_SOL', 0.01, 0, 1_000),
    burnEnabled: env('BURN_ENABLED')?.toLowerCase() !== 'false',
    // A practice run swaps nothing, so there are no fees to outweigh and its burns can come often.
    minBurnSol: num('MIN_BURN_SOL', PRACTICE_RUN ? 0.01 : 0.2, 0.001, 1_000),
    reserveSol: num('PAYOUT_RESERVE_SOL', 0.02, 0.005, 10),
    jupiterUrl: secureUrl('JUPITER_API_URL') ?? 'https://lite-api.jup.ag/swap/v1',
    jupiterKey: env('JUPITER_API_KEY'),
    alerts: { webhookUrl: secureUrl('ALERT_WEBHOOK_URL'), telegramToken: env('TELEGRAM_BOT_TOKEN'), telegramChat: env('TELEGRAM_CHAT_ID') },
  }
}

/** All that the game's leaderboard needs. It is read apart from the rest so that no key passes through the game. Null when the site runs the demo. */
export function boardConfig(): Pick<LiveConfig, 'mongoUri' | 'mongoDb' | 'cronSecret'> | null {
  if (!LIVE_MINT || !LIVE_TOKEN) return null
  return { mongoUri: env('MONGODB_URI'), mongoDb: env('MONGODB_DB') ?? undefined, cronSecret: env('CRON_SECRET') }
}

/** Which wallet PAYOUT_WALLET_PRIVATE_KEY is, for the status page: its public address, or why it can't be read. Never the key. */
export function payoutAddress(): { address: string | null; error: string | null } {
  const key = env('PAYOUT_WALLET_PRIVATE_KEY')
  if (!key) return { address: null, error: 'PAYOUT_WALLET_PRIVATE_KEY is not set' }
  try {
    return { address: parseSecretKey(key).publicKey.toBase58(), error: null }
  } catch {
    return { address: null, error: 'PAYOUT_WALLET_PRIVATE_KEY is not a 64-byte secret key (base58 or a JSON array)' }
  }
}

/** An https:// address, or http:// on this machine for trying things out. Null for anything else. */
function secureUrl(name: string): string | null {
  const v = env(name)
  if (!v || !URL.canParse(v)) return null
  const { protocol, hostname } = new URL(v)
  return protocol === 'https:' || (protocol === 'http:' && (hostname === 'localhost' || hostname === '127.0.0.1')) ? v : null
}

/** Constant-time string comparison for shared secrets. */
export function sameSecret(given: string | null | undefined, expected: string | null): boolean {
  if (!given || !expected) return false
  const a = new TextEncoder().encode(given)
  const b = new TextEncoder().encode(expected)
  let diff = a.length ^ b.length
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0)
  return diff === 0
}
