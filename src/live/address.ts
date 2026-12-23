import bs58 from 'bs58'

/** True for text that decodes to a 32-byte Solana address. The length alone isn't enough: a typo can keep it and still break every payout. */
export function isAddress(text: string): boolean {
  // Decoding takes time that grows with the square of the length, and anybody can send a long one.
  return text.length >= 32 && text.length <= 44 && bytesIn(text) === 32
}

/** The transaction signature in whatever was pasted: the signature itself, or a link that has it (Solscan, Solana Explorer). */
export function signatureIn(text: string): string | null {
  return (
    text
      .slice(0, 500)
      .match(/[1-9A-HJ-NP-Za-km-z]+/g)
      ?.find(w => w.length >= 64 && w.length <= 88 && bytesIn(w) === 64) ?? null
  )
}

function bytesIn(base58: string): number | null {
  try {
    return bs58.decode(base58).length
  } catch {
    return null
  }
}
