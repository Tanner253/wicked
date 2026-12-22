import { canonicalPumpPoolPda } from '@pump-fun/pump-sdk'
import { getAssociatedTokenAddressSync, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from '@solana/spl-token'
import { Keypair, PublicKey } from '@solana/web3.js'
import { describe, expect, it } from 'vitest'
import { isWallet, officialPool } from './parse'
import { TOKEN_2022_PROGRAM, TOKEN_PROGRAM, addressBytes, onCurve, tokenAccount } from './pda'

/** The same 32 bytes every run, spread over all values. */
const bytes = (seed: number) => {
  let x = seed * 2654435761 + 1
  return Uint8Array.from({ length: 32 }, () => ((x = (x * 1103515245 + 12345) % 2147483648), (x >> 16) & 255))
}

describe('address arithmetic gives what the Solana and pump.fun libraries give', () => {
  it('knows a wallet from a program address', () => {
    let wallets = 0
    for (let i = 1; i <= 1500; i++) {
      const key = bytes(i)
      const theirs = PublicKey.isOnCurve(key)
      if (theirs) wallets++
      expect(onCurve(key)).toBe(theirs)
      expect(isWallet(new PublicKey(key).toBase58())).toBe(theirs)
    }
    expect(wallets).toBeGreaterThan(500)
    expect(wallets).toBeLessThan(1000)
    expect(isWallet(Keypair.generate().publicKey.toBase58())).toBe(true)
  })
  it('knows the edges: zero, one, all ones, and keys that only look valid', () => {
    const edge = [new Uint8Array(32), Uint8Array.of(1, ...new Uint8Array(31)), new Uint8Array(32).fill(255), Uint8Array.of(...new Uint8Array(31), 128), Uint8Array.of(237, ...new Uint8Array(30).fill(255), 127), Uint8Array.of(238, ...new Uint8Array(30).fill(255), 127)]
    for (const key of edge) expect(onCurve(key)).toBe(PublicKey.isOnCurve(key))
  })
  it('derives the official pool and the token accounts', () => {
    for (let i = 1; i <= 40; i++) {
      const mint = new PublicKey(bytes(i * 7))
      const owner = new PublicKey(bytes(i * 11))
      expect(officialPool(mint.toBase58())).toBe(canonicalPumpPoolPda(mint).toBase58())
      expect(tokenAccount(owner.toBase58(), mint.toBase58(), TOKEN_PROGRAM)).toBe(getAssociatedTokenAddressSync(mint, owner, true, TOKEN_PROGRAM_ID).toBase58())
      expect(tokenAccount(owner.toBase58(), mint.toBase58(), TOKEN_2022_PROGRAM)).toBe(getAssociatedTokenAddressSync(mint, owner, true, TOKEN_2022_PROGRAM_ID).toBase58())
    }
  })
  it('refuses what is no address', () => {
    for (const bad of ['', 'abc', '0'.repeat(40), 'So1111111111111111111111111111111111111111', `${'1'.repeat(33)}`]) {
      expect(() => addressBytes(bad)).toThrow()
      expect(isWallet(bad)).toBe(false)
    }
  })
})
