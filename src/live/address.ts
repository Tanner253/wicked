import bs58 from 'bs58'

/** True for text that decodes to a 32-byte Solana address. The length alone isn't enough: a typo can keep it and still break every payout. */
export function isAddress(text: string): boolean {
  try {
    return bs58.decode(text).length === 32
  } catch {
    return false
  }
}
