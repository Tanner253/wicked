import type { ListingSettings } from '@/engine/listing'

/**
 * What a coin's creator signs to list it: plain text in their wallet, free, no
 * transaction. The browser shows it to the wallet and the server writes it
 * again from what it was sent, so a signature counts only for exactly this
 * coin, these settings, this site and this moment.
 */

export interface ListingTerms {
  /** The site's host, so a signature for another copy of the site is worth nothing here. */
  site: string
  mint: string
  settings: ListingSettings
  /** Wallets the project wants left out of its payouts. */
  team: readonly string[]
  /** Unix ms. */
  signedAt: number
}

/** How long a signature can be used for, and how far ahead of the server the signer's clock may be. */
export const SIGNATURE_GOOD_MS = 10 * 60_000
export const CLOCK_AHEAD_MS = 2 * 60_000
export const MAX_TEAM = 10

const SPLIT: Record<ListingSettings['split'], string> = { top: 'top-heavy', balanced: 'balanced', even: 'even' }

export function listingMessage({ site, mint, settings: s, team, signedAt }: ListingTerms): string {
  return [
    `List this coin on Wicked (${site})`,
    '',
    `Coin: ${mint}`,
    `Winners per round: ${s.winners}`,
    `Split: ${SPLIT[s.split]}`,
    `Round length: ${s.roundMinutes} minutes`,
    `Hold before a wallet can be paid: ${s.holdMinutes} minutes`,
    `Smallest pot that pays: ${s.minPot > 0 ? `${s.minPot} SOL` : 'any size'}`,
    `Smallest bag that can be paid: ${s.minBalance} tokens`,
    `Team wallets that are never paid: ${team.length ? team.join(', ') : 'none named'}`,
    `Signed at: ${new Date(signedAt).toISOString()}`,
    '',
    'Signing is free and sends no transaction. Wicked never asks for a private key or a seed phrase.',
  ].join('\n')
}
