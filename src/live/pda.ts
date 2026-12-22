import { ed25519 } from '@noble/curves/ed25519.js'
import { sha256 } from '@noble/hashes/sha2.js'
import bs58 from 'bs58'

/**
 * Solana's address arithmetic, small enough for a browser: which addresses a
 * person can sign with, and the addresses programs derive. The Solana and
 * pump.fun libraries give the same answers (pda.test.ts) but weigh hundreds of
 * kilobytes, and a visitor checking a round needs only these.
 */

export const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
export const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'
const TOKEN_ACCOUNT_PROGRAM = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL'

const MARKER = new TextEncoder().encode('ProgramDerivedAddress')

/** The 32 bytes of an address. Throws on anything else. */
export function addressBytes(address: string): Uint8Array {
  const bytes = bs58.decode(address)
  if (bytes.length !== 32) throw new Error(`not an address: ${address}`)
  return bytes
}

/** Whether these 32 bytes are a public key somebody can hold the secret key of. */
export function onCurve(key: Uint8Array): boolean {
  try {
    ed25519.Point.fromHex(key)
    return true
  } catch {
    return false
  }
}

/** The address a program derives from these seeds. */
export function programAddress(seeds: readonly Uint8Array[], program: string): string {
  const tail = [addressBytes(program), MARKER]
  for (let bump = 255; bump >= 0; bump--) {
    const hash = sha256.create()
    for (const part of [...seeds, Uint8Array.of(bump), ...tail]) hash.update(part)
    const out = hash.digest()
    if (!onCurve(out)) return bs58.encode(out)
  }
  throw new Error('no address for these seeds')
}

/** The account a wallet's tokens of one coin sit in, unless it opened another. */
export const tokenAccount = (owner: string, mint: string, program: string): string =>
  programAddress([addressBytes(owner), addressBytes(program), addressBytes(mint)], TOKEN_ACCOUNT_PROGRAM)
