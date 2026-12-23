import { hkdfSync } from 'node:crypto'
import { ed25519 } from '@noble/curves/ed25519.js'
import { Keypair, PublicKey } from '@solana/web3.js'
import bs58 from 'bs58'

/**
 * Every listing's payout wallet, worked out from one secret.
 *
 * LISTING_WALLET_SEED and the coin's address go into HKDF-SHA256, and what
 * comes out is the wallet's key. So the same coin always gets the same wallet,
 * two coins never share one, and no private key is ever stored: the database
 * holds only the wallet's public address and which secret it came from.
 *
 * - Lose the secret, and every listing's pot, and all fees still sent to those
 *   wallets, are out of reach for good. Nothing can bring them back: keep an
 *   offline copy.
 * - Change it, and nothing is paid from a wrong wallet. A listing is only
 *   opened with the secret it was made with (`seedId`), and only if that gives
 *   its stored address again. Otherwise its payouts stop, and an alert says so.
 * - To move to a new secret, put the new one in LISTING_WALLET_SEED and the old
 *   one in LISTING_WALLET_SEED_OLD. New listings use the new one. Listings made
 *   before keep their wallet, so the old one has to stay set.
 */

const SALT = 'wicked/listing-wallet'
/** In the derivation, so another scheme later can never give one of these keys. */
const SCHEME = 'v1'

export interface ListingSeed {
  /** Which secret it is, without saying anything about it: eight bytes of its own HKDF output, in hex. */
  readonly id: string
  walletFor(mint: string): Keypair
}

/** Thrown texts never quote the secret. */
export function readSeed(text: string): ListingSeed {
  const hex = text.trim()
  if (!/^[0-9a-f]{64,128}$/i.test(hex) || hex.length % 2) throw new Error('it must be 64 random hex characters')
  const secret = Buffer.from(hex, 'hex')
  // Thirty-two random bytes have about thirty different values. This stops 000…, abab… and the like.
  if (new Set(secret).size < 16) throw new Error('it is not random')
  const derive = (info: Buffer, length: number) => Buffer.from(hkdfSync('sha256', secret, SALT, info, length))
  return {
    id: derive(Buffer.from(`${SCHEME}/id`), 8).toString('hex'),
    // The address's 32 bytes, not its text: one coin, one key.
    walletFor: mint => Keypair.fromSeed(derive(Buffer.concat([Buffer.from(`${SCHEME}/wallet/`), new PublicKey(mint).toBuffer()]), 32)),
  }
}

export interface Seeds {
  /** What new listings are made with. Null when it is missing or unusable. */
  current: ListingSeed | null
  all: readonly ListingSeed[]
  errors: string[]
}

export function readSeeds(current: string | null, old: string | null): Seeds {
  const errors: string[] = []
  const read = (name: string, text: string) => {
    try {
      return [readSeed(text)]
    } catch (err) {
      errors.push(`${name}: ${err instanceof Error ? err.message : 'it could not be read'}.`)
      return []
    }
  }
  const [now] = current ? read('LISTING_WALLET_SEED', current) : []
  const before = (old ?? '').split(/[\s,]+/).filter(Boolean).flatMap(text => read('LISTING_WALLET_SEED_OLD', text))
  return { current: now ?? null, all: [...(now ? [now] : []), ...before], errors }
}

/** The listing's key, or a thrown reason. Never a key for another address than the one on record. */
export function openWallet(seeds: Seeds, listing: { mint: string; wallet: string; seedId: string }): Keypair {
  const seed = seeds.all.find(s => s.id === listing.seedId)
  if (!seed) {
    throw new Error(
      seeds.all.length === 0
        ? 'LISTING_WALLET_SEED is not set, so its payout wallet can’t be used'
        : 'LISTING_WALLET_SEED is not the secret this listing’s wallet was made with. Put that one back, or add it to LISTING_WALLET_SEED_OLD',
    )
  }
  const key = seed.walletFor(listing.mint)
  if (key.publicKey.toBase58() !== listing.wallet) throw new Error('the wallet on record is not the one its secret gives, so nothing is paid from it')
  return key
}

/**
 * True if `address` signed exactly this text. Strict on purpose: a few
 * addresses, the all-zero one among them, have no key at all, and Node's own
 * check takes a made-up signature for them (`zip215: false` turns those away).
 */
export function signedBy(address: string, text: string, signature: string): boolean {
  try {
    const [key, sig] = [bs58.decode(address), bs58.decode(signature)]
    if (key.length !== 32 || sig.length !== 64) return false
    return ed25519.verify(sig, new TextEncoder().encode(text), key, { zip215: false })
  } catch {
    return false
  }
}
