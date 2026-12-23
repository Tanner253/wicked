import { randomBytes } from 'node:crypto'
import { Keypair, PublicKey } from '@solana/web3.js'
import bs58 from 'bs58'
import { PUMP_AMM_PROGRAM, PUMP_PROGRAM } from '@/engine/pump/events'
import type { Held } from './audit'
import type { SignatureInfo, SignatureSource } from './backfill'
import { MemoryListings, type ListingBook } from './listings'
import type { RawTransaction } from './parse'
import type { Chain, SignedTx, TxState } from './settle'
import { MemoryStore, type LiveStore, type PendingTx } from './store'

/**
 * The stores tests run against: always the in-memory one, and MongoDB too when
 * TEST_MONGODB_URI is set. Mongo runs use a database with a random name, a
 * fresh mint per store, and drop only that database afterwards.
 */
export interface TestStore {
  name: string
  open: () => Promise<LiveStore>
  /** An empty list of listings, and a store for each one's books. */
  openListings: () => Promise<{ book: ListingBook; storeOf: (mint: string) => Promise<LiveStore> }>
  close: () => Promise<void>
}

export async function testStores(): Promise<TestStore[]> {
  const stores: TestStore[] = [{ name: 'memory', open: async () => new MemoryStore(), openListings: async () => ({ book: new MemoryListings(), storeOf: async () => new MemoryStore() }), close: async () => {} }]
  const uri = process.env.TEST_MONGODB_URI
  if (!uri) return stores
  const { MongoClient } = await import('mongodb')
  const { MongoStore } = await import('./mongo')
  const { MongoListings } = await import('./listings-mongo')
  const extra: string[] = []
  const dbName = `tb_v2_test_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
  let n = 0
  stores.push({
    name: 'mongo',
    open: () => MongoStore.open(uri, dbName, `TestMint${n++}`),
    openListings: async () => {
      // Listings share one collection, so each test gets a database of its own.
      const name = `${dbName}_${n++}`
      extra.push(name)
      return { book: await MongoListings.open(uri, name), storeOf: mint => MongoStore.open(uri, name, `listing:${mint}`, { listing: true }) }
    },
    close: async () => {
      const c = await new MongoClient(uri).connect()
      for (const name of [dbName, ...extra]) await c.db(name).dropDatabase()
      await c.close()
      const g = globalThis as unknown as { __tbMongo?: Promise<InstanceType<typeof MongoClient>> }
      await (await g.__tbMongo)?.close()
    },
  })
  return stores
}

export const newWallet = () => Keypair.generate().publicKey.toBase58()
export const newSig = () => bs58.encode(randomBytes(64))
/** The address the fakes use for a wallet's token account. */
export const accountOf = (wallet: string) => `${wallet}:account`

const EVENT = [0xe4, 0x45, 0xa5, 0x2e, 0x51, 0xcb, 0x9a, 0x1d]

/** A pump.fun curve trade as emit_cpi data. */
export function curveEvent(o: { mint: string; user: string; isBuy: boolean; sol: bigint; tokens: bigint; ts: number }): string {
  const b = Buffer.alloc(8 + 8 + 32 + 8 + 8 + 1 + 32 + 8)
  b.set([...EVENT, 189, 219, 127, 211, 78, 230, 97, 238])
  b.set(new PublicKey(o.mint).toBytes(), 16)
  b.writeBigUInt64LE(o.sol, 48)
  b.writeBigUInt64LE(o.tokens, 56)
  b[64] = o.isBuy ? 1 : 0
  b.set(new PublicKey(o.user).toBytes(), 65)
  b.writeBigInt64LE(BigInt(o.ts), 97)
  return bs58.encode(b)
}

/** A PumpSwap trade as emit_cpi data. */
export function ammEvent(o: { pool: string; user: string; isBuy: boolean; sol: bigint; tokens: bigint; ts: number }): string {
  const b = Buffer.alloc(16 + 14 * 8 + 32 + 32)
  b.set([...EVENT, ...(o.isBuy ? [103, 244, 82, 31, 44, 245, 119, 119] : [62, 47, 55, 10, 165, 3, 220, 42])])
  b.writeBigInt64LE(BigInt(o.ts), 16)
  b.writeBigUInt64LE(o.tokens, 24)
  b.writeBigUInt64LE(o.sol, 72)
  b.writeBigUInt64LE(o.sol, 120)
  b.set(new PublicKey(o.pool).toBytes(), 128)
  b.set(new PublicKey(o.user).toBytes(), 160)
  return bs58.encode(b)
}

export interface FakeBalance {
  owner: string
  /** The coin, unless it says another mint. */
  mint?: string
  pre: bigint
  post: bigint
}

/** A transaction as an RPC shows it: its pump events, and the token balances of every account it touched. */
export function fakeTx(o: { sig?: string; slot?: number; at?: number; mint: string; curve?: string[]; amm?: string[]; balances: FakeBalance[]; err?: unknown }): RawTransaction {
  const keys = [...o.balances.map(b => b.owner), PUMP_PROGRAM, PUMP_AMM_PROGRAM]
  const list = (side: 'pre' | 'post') => o.balances.map((b, i) => ({ accountIndex: i, mint: b.mint ?? o.mint, owner: b.owner, uiTokenAmount: { amount: String(b[side]), decimals: b.mint ? 9 : 6 } }))
  const instructions = [
    ...(o.curve ?? []).map(data => ({ programIdIndex: keys.length - 2, data })),
    ...(o.amm ?? []).map(data => ({ programIdIndex: keys.length - 1, data })),
  ]
  return {
    slot: o.slot ?? 100,
    blockTime: Math.floor((o.at ?? 1_797_756_744_000) / 1000),
    meta: { err: o.err ?? null, innerInstructions: [{ index: 0, instructions }], preTokenBalances: list('pre'), postTokenBalances: list('post') },
    transaction: { signatures: [o.sig ?? newSig()], message: { accountKeys: keys } },
  }
}

/** An RPC over a scripted chain. Its clock can lag, its calls can fail, and it can be slow to show a transaction. */
export class FakeRpc implements SignatureSource {
  /** Never fetches in bulk. */
  readonly bulk = { works: null, fault: null }
  polls = 0
  lagMs = 1_000
  failing = 0
  /** Listed, but not shown yet. */
  readonly hidden = new Set<string>()
  /** Not even listed yet. */
  readonly unlisted = new Set<string>()
  readonly fetched: string[] = []
  private readonly lists = new Map<string, SignatureInfo[]>()
  private readonly txs = new Map<string, RawTransaction>()

  /** Puts a transaction on the chain, listed under these addresses. Add them oldest first. */
  add(tx: RawTransaction, ...addresses: string[]) {
    const signature = tx.transaction.signatures[0]
    this.txs.set(signature, tx)
    for (const a of addresses) this.lists.set(a, [{ signature, err: tx.meta?.err ?? null, slot: tx.slot, blockTime: tx.blockTime }, ...(this.lists.get(a) ?? [])])
    return signature
  }
  async tip() {
    this.polls++
    if (this.failing-- > 0) throw new Error('rpc.example answered 503')
    return { slot: 100, at: Date.now() - this.lagMs }
  }
  async signatures(address: string, o: { before?: string; until?: string; limit: number }) {
    const all = this.lists.get(address) ?? []
    const list = this.unlisted.size ? all.filter(s => !this.unlisted.has(s.signature)) : all
    const from = o.before ? list.findIndex(s => s.signature === o.before) + 1 : 0
    // Like a real node: one that doesn't know `until` lists everything.
    const until = o.until ? list.findIndex(s => s.signature === o.until) : -1
    return list.slice(from, until < 0 ? undefined : until).slice(0, o.limit)
  }
  /** Tokens that exist; null answers like an RPC that can't say. */
  tokens: number | null = 1_000_000_000
  async supply() {
    if (this.tokens == null) throw new Error('rpc.example answered 503')
    return this.tokens
  }
  async oldest(address: string, limit: number) {
    return (this.lists.get(address) ?? []).slice(-limit).reverse().map(s => this.txs.get(s.signature)!)
  }
  async transaction(signature: string) {
    this.fetched.push(signature)
    return this.hidden.has(signature) ? null : (this.txs.get(signature) ?? null)
  }
}

/** A chain that records what it was asked to do. `plan` scripts the outcome of each send. */
export class FakeChain implements Chain {
  readonly payer = 'PAYER'
  creator: string | null = null
  wallet = 5
  claimable = 0
  built: { sig: string; transfers: { to: string; lamports: number }[]; memo: string }[] = []
  sends: string[] = []
  /** Outcomes the RPC can't show yet. */
  unreadable = new Set<string>()
  blocked = new Set<string>()
  /** Wallets with other token accounts than the usual one. */
  readonly accounts = new Map<string, string[]>()
  /** The slot every balance is read at. The same as FakeRpc's tip. */
  slot = 100
  landed = new Set<string>()
  balances = new Map<string, number>()
  plan: TxState[] = []
  private n = 0

  private signed(prefix: string): SignedTx {
    return { sig: `${prefix}-${++this.n}`, raw: 'raw', lastValidBlockHeight: 100 }
  }
  async coinCreator() {
    return this.creator
  }
  async walletSol() {
    return this.wallet
  }
  async pendingFeesSol() {
    return this.claimable
  }
  async buildClaim(): Promise<SignedTx | null> {
    return this.claimable > 0 ? this.signed('claim') : null
  }
  protected async buildClaimAnyway() {
    return this.signed('claim')
  }
  async buildPayout(transfers: readonly { to: string; lamports: number }[], memo: string) {
    const tx = this.signed('pay')
    this.built.push({ sig: tx.sig, transfers: [...transfers], memo })
    return tx
  }
  async buildBuyback() {
    return this.signed('buy')
  }
  async buildBurn() {
    return this.signed('burn')
  }
  async send(tx: PendingTx): Promise<TxState> {
    this.sends.push(tx.sig)
    const state = this.plan.shift() ?? 'confirmed'
    if (state === 'confirmed' && !this.landed.has(tx.sig)) {
      this.landed.add(tx.sig)
      if (tx.sig.startsWith('claim')) {
        this.wallet += this.claimable
        this.claimable = 0
      }
      const payout = this.built.find(b => b.sig === tx.sig)
      if (payout) this.wallet -= payout.transfers.reduce((s, t) => s + t.lamports, 0) / 1e9
    }
    return state
  }
  async solReceived(sig: string): Promise<number | null> {
    return this.unreadable.has(sig) ? null : sig.startsWith('claim') ? 0.5 : 0
  }
  async tokensReceived(sig: string): Promise<number | null> {
    return this.unreadable.has(sig) ? null : 12_345
  }
  async tokenBalances(wallets: readonly string[]) {
    return new Map(wallets.map((w): [string, Held] => {
      const amount = this.balances.get(w) ?? 1_000_000
      return [w, { amount, accounts: amount > 0 ? (this.accounts.get(w) ?? [accountOf(w)]) : [], slot: this.slot }]
    }))
  }
  async cannotReceive(wallets: readonly string[]) {
    return new Set(wallets.filter(w => this.blocked.has(w)))
  }
}
