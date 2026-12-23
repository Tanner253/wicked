import { generateKeyPairSync, randomBytes, sign } from 'node:crypto'
import bs58 from 'bs58'
import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@/engine/listing'
import { listingMessage } from './listing-message'
import { openWallet, readSeed, readSeeds, signedBy } from './listing-wallet'
import { newWallet } from './testing'

/** Every listing's money sits behind these few functions. */

const MINT = '4BBnPCMP5Jd76sUreNEEQVCRq1VtseX3YVKXfoJTpump'
/** 00 01 02 … 1f: for the fixed answer below, and nothing else. */
const COUNTING = Buffer.from([...Array(32).keys()]).toString('hex')
const secret = () => randomBytes(32).toString('hex')
const addressOf = (seed: string, mint: string) => readSeed(seed).walletFor(mint).publicKey.toBase58()

describe('a listing’s wallet', () => {
  it('never changes for a coin: these answers were worked out by separate code', () => {
    // If this fails, every listing's pot is out of reach of the new code. Put the derivation back.
    expect(addressOf(COUNTING, MINT)).toBe('BZn1eHzgNQXE5iLFevMjk3N4eNZQu6nyLVDWHnwfwAD5')
    expect(readSeed(COUNTING).id).toBe('fc1ffe02901401ea')
  })

  it('is the same for the same coin, and different for every coin and every secret', () => {
    const [a, b] = [secret(), secret()]
    expect(addressOf(a, MINT)).toBe(addressOf(a.toUpperCase(), MINT))
    const mints = [MINT, ...Array.from({ length: 200 }, newWallet)]
    const all = [...mints.map(m => addressOf(a, m)), ...mints.map(m => addressOf(b, m))]
    expect(new Set(all).size).toBe(all.length)
  })

  it('is only opened with the secret it was made with, as long as that is still set', () => {
    const [first, second] = [secret(), secret()]
    const listing = { mint: MINT, wallet: addressOf(first, MINT), seedId: readSeed(first).id }
    expect(openWallet(readSeeds(first, null), listing).publicKey.toBase58()).toBe(listing.wallet)
    // Moved to a new secret with the old one kept: same wallet as ever.
    expect(openWallet(readSeeds(second, ` ${first} , `), listing).publicKey.toBase58()).toBe(listing.wallet)
    expect(() => openWallet(readSeeds(null, null), listing)).toThrow(/LISTING_WALLET_SEED is not set/)
    expect(() => openWallet(readSeeds(second, null), listing)).toThrow(/not the secret this listing’s wallet was made with/)
  })

  it('is refused when the database names another address, or another coin’s', () => {
    const seed = secret()
    const seeds = readSeeds(seed, null)
    const { id } = readSeed(seed)
    expect(() => openWallet(seeds, { mint: MINT, wallet: newWallet(), seedId: id })).toThrow(/not the one its secret gives/)
    expect(() => openWallet(seeds, { mint: MINT, wallet: addressOf(seed, newWallet()), seedId: id })).toThrow(/not the one its secret gives/)
  })

  it('refuses secrets that are too short, not hex or not random, without quoting them', () => {
    for (const bad of ['', 'hunter2hunter2', 'g'.repeat(64), '00'.repeat(32), 'abab'.repeat(16), secret().slice(2), `${secret()}a`]) {
      let text = ''
      try {
        readSeed(bad)
      } catch (err) {
        text = String(err)
      }
      expect(text, bad).toMatch(/64 random hex|not random/)
      if (bad) expect(text).not.toContain(bad)
    }
    const seeds = readSeeds('hunter2hunter2', `${secret()},nope`)
    expect(seeds.current).toBeNull()
    expect(seeds.all).toHaveLength(1)
    expect(seeds.errors.join(' ')).toMatch(/LISTING_WALLET_SEED: .*LISTING_WALLET_SEED_OLD: /)
    expect(seeds.errors.join(' ')).not.toMatch(/hunter2|nope/)
  })
})

describe('the signature over a listing’s terms', () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const signer = bs58.encode(publicKey.export({ format: 'der', type: 'spki' }).subarray(-32))
  const terms = { site: 'gotwicked.fun', mint: MINT, settings: DEFAULT_SETTINGS, team: [newWallet()], signedAt: 1_800_000_000_000 }
  const signature = bs58.encode(sign(null, Buffer.from(listingMessage(terms)), privateKey))

  it('counts for exactly these terms and this wallet', () => {
    expect(signedBy(signer, listingMessage(terms), signature)).toBe(true)
    expect(signedBy(newWallet(), listingMessage(terms), signature)).toBe(false)
    const changed = [
      { ...terms, site: 'evil.example' },
      { ...terms, mint: newWallet() },
      { ...terms, team: [] },
      { ...terms, signedAt: terms.signedAt + 1 },
      ...([{ winners: 1 }, { split: 'even' }, { roundMinutes: 60 }, { holdMinutes: 60 }, { minBalance: 100_000 }, { minPot: 0.25 }] as const).map(s => ({ ...terms, settings: { ...terms.settings, ...s } })),
    ]
    for (const t of changed) expect(signedBy(signer, listingMessage(t), signature), JSON.stringify(t)).toBe(false)
  })

  it('is never taken from an address that has no key, for which anybody can make one up', () => {
    // The address of zeros, which older pump.fun coins name as their creator, and other points of small order.
    const nobody = ['11111111111111111111111111111111', bs58.encode(Buffer.from('0100000000000000000000000000000000000000000000000000000000000000', 'hex')), bs58.encode(Buffer.from('26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05', 'hex'))]
    const identity = Buffer.alloc(64)
    identity[0] = 1
    const forged = bs58.encode(identity)
    for (const address of nobody) for (let i = 0; i < 64; i++) expect(signedBy(address, `text ${i}`, forged)).toBe(false)
  })

  it('is false, never an error, for anything that isn’t a signature', () => {
    for (const bad of ['', '0OIl', signature.slice(4), signer]) expect(signedBy(signer, listingMessage(terms), bad)).toBe(false)
    expect(signedBy('nonsense', listingMessage(terms), signature)).toBe(false)
  })

  it('says in plain words that it is free and never asks for a key', () => {
    expect(listingMessage(terms)).toMatch(/free and sends no transaction.*never asks for a private key/s)
  })
})
