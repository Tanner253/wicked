import { generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto'
import { TOKEN_2022_PROGRAM_ID, createBurnCheckedInstruction } from '@solana/spl-token'
import { PublicKey, TransactionInstruction } from '@solana/web3.js'
import bs58 from 'bs58'
import { vi } from 'vitest'
import { DEFAULT_SETTINGS, LISTING_BURN_WICK } from '@/engine/listing'
import type { BurnSource, ListingBurn } from './burn-check'
import { firstRoundStart, roundEnd } from './clock'
import type { CoinFacts, CoinSource } from './coin-check'
import type { StoredHolder } from './fold'
import { listingMessage, type ListingTerms } from './listing-message'
import { wantMessage } from './want-message'
import { readSeeds } from './listing-wallet'
import type { ListingsConfig } from './listings-config'
import { Listings, openListing, type ListingDeps } from './listings-server'
import { MemoryListings, type ListingBook } from './listings'
import type { RawTransaction } from './parse'
import type { Live } from './server'
import { MemoryStore, type LiveStore } from './store'
import { FakeChain, FakeRpc, newSig, newWallet } from './testing'

/** What the listing tests share: creators who can sign, coins on a scripted chain, and a server full of listings. */

export interface Creator {
  address: string
  sign(text: string): string
}

/** A throwaway wallet that can sign a text. */
export function newCreator(): Creator {
  const { publicKey, privateKey }: { publicKey: KeyObject; privateKey: KeyObject } = generateKeyPairSync('ed25519')
  return {
    address: bs58.encode(publicKey.export({ format: 'der', type: 'spki' }).subarray(-32)),
    sign: text => bs58.encode(sign(null, Buffer.from(text), privateKey)),
  }
}

/** Coins as the chain shows them. `add` puts one there; tests then change it. */
export class FakeCoins implements CoinSource {
  readonly coins = new Map<string, CoinFacts>()
  readonly balances = new Map<string, number>()
  /** Tokens, by wallet and coin. */
  readonly bags = new Map<string, number>()
  looks = 0
  /** Thrown by the next looks, while set. */
  down: Error | null = null

  add(owner: string, over: Partial<CoinFacts> = {}) {
    const mint = newWallet()
    this.coins.set(mint, { mint, name: 'Sunk Cost', ticker: 'SUNK', owner, split: null, problem: null, ...over })
    return mint
  }
  /** The creator points the coin's fees at these wallets. */
  share(mint: string, shares: Record<string, number>, locked = false) {
    this.coins.get(mint)!.split = { shares: Object.entries(shares).map(([address, bps]) => ({ address, bps })), locked }
  }
  async coin(mint: string) {
    this.looks++
    if (this.down) throw this.down
    return structuredClone(this.coins.get(mint) ?? { mint, name: '', ticker: '', owner: null, split: null, problem: 'There is no coin at this address.' })
  }
  async sol(address: string) {
    if (this.down) throw this.down
    return this.balances.get(address) ?? 0
  }
  async bag(wallet: string, mint: string) {
    if (this.down) throw this.down
    return this.bags.get(`${wallet}:${mint}`) ?? 0
  }
}

/** A stand-in for $WICK. The real one doesn't exist yet. */
export const WICK = newWallet()
const MEMO = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr')

export const memo = (text: string) => new TransactionInstruction({ programId: MEMO, keys: [], data: Buffer.from(text) })
export const burnIx = (tokens: number, { by = newWallet(), mint = WICK, program = TOKEN_2022_PROGRAM_ID } = {}) =>
  createBurnCheckedInstruction(new PublicKey(newWallet()), new PublicKey(mint), new PublicKey(by), BigInt(Math.round(tokens * 1e6)), 6, [], program)

/** A burn that was checked already. */
export const burnOf = (mint: string, at = Date.now()): ListingBurn => ({ signature: newSig(), mint, amount: LISTING_BURN_WICK, by: newWallet(), at })

/** Instructions as the RPC shows them once they are on the chain. */
export function landed(ixs: readonly TransactionInstruction[], { err = null as unknown, inner = false, sig = newSig() } = {}): RawTransaction {
  const keys = [...new Set(ixs.flatMap(ix => [...ix.keys.map(k => k.pubkey), ix.programId]).map(k => k.toBase58()))]
  const instructions = ixs.map(ix => ({ programIdIndex: keys.indexOf(ix.programId.toBase58()), accounts: ix.keys.map(k => keys.indexOf(k.pubkey.toBase58())), data: bs58.encode(ix.data) }))
  return {
    slot: 1,
    blockTime: Math.floor(Date.now() / 1000),
    meta: { err, innerInstructions: inner ? [{ index: 0, instructions }] : [] },
    transaction: { signatures: [sig], message: { accountKeys: keys, instructions: inner ? [] : instructions } },
  }
}

/** The chain's side of the burns. Nothing is final before `final` says so. */
export class FakeBurns implements BurnSource {
  readonly txs = new Map<string, RawTransaction>()
  /** Which transactions name an address. */
  readonly names = new Map<string, string[]>()
  readonly built: { from: string; coin: string; tag: string }[] = []
  final = true
  down: Error | null = null
  looks = 0
  problem: string | null = null

  /** Puts a good burn for `coin` on the chain, naming its payout wallet when that is given. */
  burn(coin: string, { tokens = LISTING_BURN_WICK, by = newWallet(), tag = null as string | null } = {}) {
    return this.add(landed([burnIx(tokens, { by }), memo(coin)]), tag)
  }
  add(tx: RawTransaction, tag: string | null = null) {
    const sig = tx.transaction.signatures[0]
    this.txs.set(sig, tx)
    if (tag) this.names.set(tag, [sig, ...(this.names.get(tag) ?? [])])
    return sig
  }
  async transaction(signature: string, early = false) {
    this.looks++
    if (this.down) throw this.down
    return ((this.final || early) && this.txs.get(signature)) || null
  }
  async naming(address: string) {
    if (this.down) throw this.down
    return this.names.get(address) ?? []
  }
  async decimals() {
    return 6
  }
  async build(from: string, coin: string, tag: string) {
    if (this.problem) return { transaction: null, problem: this.problem }
    this.built.push({ from, coin, tag })
    return { transaction: 'dHg=', problem: null }
  }
}

export const SITE = 'gotwicked.fun'
export const PLATFORM = newWallet()
export const newSecret = () => randomBytes(32).toString('hex')

export function configWith(secret: string | null, over: Partial<ListingsConfig> = {}): ListingsConfig {
  return {
    open: 'open', testMints: new Set(), missing: [], seeds: readSeeds(secret, null), payoutsEnabled: true, errors: [], max: 20, blocked: new Set(), site: SITE, burnMint: WICK, practiceMint: null, maxEvents: 250_000, maxBytes: 400e6,
    base: {
      mint: newWallet(), slug: 'wick', mongoUri: null, mongoDb: undefined, rpcUrl: 'http://127.0.0.1:1/KEY', historyRpcUrl: null, rpcConcurrency: 12, practiceRun: false,
      webhookSecret: 'own-hook', payoutKey: 'own-key', testPayoutKey: null, payoutsEnabled: true, payoutsOver: 1, platformWallet: PLATFORM, cronSecret: 'cron', priorityMicroLamports: 1, minPayoutSol: 0.01,
      burnEnabled: true, minBurnSol: 0.2, reserveSol: 0.02, jupiterUrl: 'http://127.0.0.1:1', jupiterKey: null, rules: { ...({} as ListingsConfig['base']['rules']) }, excludeWallets: ['OWN-TEAM'], listingErrors: [],
      alerts: { webhookUrl: null, telegramToken: null, telegramChat: null },
    },
    ...over,
  }
}

/** One coin's books and chain, as a test sees them. */
export interface Books {
  store: LiveStore
  chain: FakeChain
  rpc: FakeRpc
  live: Live
}

/** Listings over a scripted chain. Each active one gets real books, and a payout wallet that only records what it was asked to do. */
export function listingsWorld(over: Partial<ListingDeps> & { secret?: string; storeOf?: (mint: string) => Promise<LiveStore>; prepare?: (mint: string, books: Books) => Promise<void> } = {}) {
  const secret = over.secret ?? newSecret()
  const config = over.config ?? configWith(secret)
  const book: ListingBook = over.book ?? new MemoryListings()
  const coins = new FakeCoins()
  const burns = new FakeBurns()
  const books = new Map<string, Books>()
  const listings = new Listings({
    coins,
    burns: config.burnMint ? burns : null,
    open: async doc => {
      const store = await (over.storeOf ?? (async () => new MemoryStore()))(doc.mint)
      const live = await openListing(config, book, doc, store)
      const [chain, rpc] = [new FakeChain(), new FakeRpc()]
      // The key's own work is in listing-wallet.test.ts; a wallet that can't be opened stays closed here too.
      const usable = live.wallet ? chain : null
      Object.assign(live, { chain: usable, wallet: usable, rpc })
      Object.assign(live.deps, { chain: usable, rpc })
      const all = { store, chain, rpc, live }
      books.set(doc.mint, all)
      await over.prepare?.(doc.mint, all)
      return live
    },
    ...over,
    config,
    book,
  })

  /** What a browser sends to list `mint`. */
  const request = (mint: string, creator: Creator, change: Partial<ListingTerms> = {}) => {
    const terms = { site: SITE, mint, settings: DEFAULT_SETTINGS, team: [], signedAt: Date.now(), ...change }
    const { settings, team, signedAt } = terms
    return { mint, settings, team, signedAt, signer: creator.address, signature: creator.sign(listingMessage(terms)) }
  }
  /** A holder with a bag of `mint`, and what their browser sends to ask for a pot. */
  const asker = (mint: string, tokens = 50_000, at = Date.now()) => {
    const who = newCreator()
    coins.bags.set(`${who.address}:${mint}`, tokens)
    return { wallet: who.address, at, signature: who.sign(wantMessage({ site: SITE, mint, wallet: who.address, at })) }
  }
  /** Lists a coin all the way to its first round: signed, burned for, fees pointed at its wallet. The next look at the chain starts it. */
  const start = async (change: Partial<ListingTerms> = {}, facts: Partial<CoinFacts> = {}) => {
    const creator = newCreator()
    const mint = coins.add(creator.address, facts)
    const made = await listings.create(request(mint, creator, change), creator.address)
    const wallet = made.wallet!
    if (config.burnMint) {
      const burn = burnOf(mint)
      await book.addBurn(burn)
      await book.noteBurn(mint, burn, Date.now() + 7 * 24 * 60 * MIN)
    }
    coins.share(mint, { [wallet]: 10_000 })
    coins.balances.set(wallet, 0.05)
    // As if that was a while ago: the next tick, or the next visit, looks at the chain again.
    await book.takeCheck(mint, Number.MAX_SAFE_INTEGER, 1)
    return { mint, wallet, creator }
  }
  return { listings, config, book, coins, burns, books, secret, request, asker, start }
}

export const MIN = 60_000
/** When the first round of every listing here started, and its 0:00. */
export const START = firstRoundStart(1_800_000_000_000, 60)
export const END = roundEnd(1, START, 15)

/** The clock that isn't faked. A database answers in its own time, so with one the fake clock must not run far ahead. */
const reallyWait = globalThis.setTimeout
const IO_MS = process.env.TEST_MONGODB_URI ? 5 : 0

/** Runs `work` while the fake clock moves on, and says how long it took. */
export async function timed<T>(work: Promise<T>): Promise<{ result: T; ms: number }> {
  const from = Date.now()
  let done = false
  const tracked = work.finally(() => (done = true))
  tracked.catch(() => undefined)
  while (!done) {
    await vi.advanceTimersByTimeAsync(100)
    if (IO_MS && !done) await new Promise(r => reallyWait(r, IO_MS))
  }
  return { result: await tracked, ms: Date.now() - from }
}

export const holder = (wallet: string, spent: number): StoredHolder => ({
  wallet, balance: 1_000_000, bought: 1_000_000, spent, firstBuyAt: START - 60 * MIN, sold: false, movedOut: false, gotTransfer: false,
  lastWinRound: null, recent: [], capCutSol: 0, paidSol: 0, buys: [], slot: 1, n: 1,
})

/** Books that are ready to pay: a full history, a pot, and wallets far under water. */
export async function ready({ store, chain }: Pick<Books, 'store' | 'chain'>, holders: StoredHolder[], pot = 1) {
  await store.setMeta({ potSol: pot, lastPrice: 1e-6, lastTradeAt: START, historyDone: true, backfillCursor: 'tip', launchers: ['LAUNCHER'] })
  await store.insertEvents([{ id: 'p:0', sig: 'p', slot: 1, ix: 0, at: START - 30 * MIN, wallet: 'X', kind: 'buy', tokens: 1_000_000, sol: 1, venue: 'curve', pre: null, post: null }])
  await store.saveHolders(holders)
  chain.wallet = 100
}
