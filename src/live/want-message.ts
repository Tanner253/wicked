/**
 * What a holder signs to ask for a pot for their coin: plain text, free, no
 * transaction. Like a listing's (listing-message.ts), it is written again on
 * the server, so a signature counts only for this wallet, coin, site and moment.
 */

export interface Want {
  mint: string
  wallet: string
  /** Unix ms. */
  at: number
}

export const wantMessage = ({ site, mint, wallet, at }: Want & { site: string }): string =>
  [
    `I hold this coin and want a Wicked pot for it (${site})`,
    '',
    `Coin: ${mint}`,
    `Wallet: ${wallet}`,
    `Signed at: ${new Date(at).toISOString()}`,
    '',
    'This lists nothing and spends nothing. Signing is free and sends no transaction. Wicked never asks for a private key or a seed phrase.',
  ].join('\n')
