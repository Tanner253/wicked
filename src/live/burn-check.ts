import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, createBurnCheckedInstruction, unpackAccount, unpackMint } from '@solana/spl-token'
import { Connection, PublicKey, Transaction, TransactionInstruction } from '@solana/web3.js'
import bs58 from 'bs58'
import { LISTING_BURN_WICK } from '@/engine/listing'
import { isAddress } from './address'
import { firstBytes } from './base58'
import { RawRpc } from './chain'
import { accountKeys, signatureOf, type RawTransaction } from './parse'

/**
 * The $WICK a project burns to list its coin. Two halves: the transaction its
 * wallet is asked to sign, and the check of whatever landed on the chain. The
 * check trusts nothing else: a burn counts because the token program did it,
 * and it counts for the one coin its memo names.
 */

export interface ListingBurn {
  signature: string
  /** The coin the memo names. */
  mint: string
  /** $WICK burned in that transaction. */
  amount: number
  /** The wallet whose signature burned them. */
  by: string
  /** Unix ms. */
  at: number
}

export type BurnRead = { burn: ListingBurn; problem: null } | { burn: null; problem: string }

/** What listings need from the chain about burns. Tests script it. */
export interface BurnSource {
  /** A final transaction, or null while it isn't one: still on its way, or not there at all. `early` takes one that is only confirmed. Throws when the RPC doesn't answer. */
  transaction(signature: string, early?: boolean): Promise<RawTransaction | null>
  /** The newest transactions that name an address, went through and have a memo with the coin's address. */
  naming(address: string, coin: string): Promise<string[]>
  decimals(): Promise<number>
  /** The burn for a coin, ready for `from` to sign, in base64. Or why that wallet can't make it. */
  build(from: string, coin: string, tag: string): Promise<{ transaction: string; problem: null } | { transaction: null; problem: string }>
}

const TOKEN_PROGRAMS: ReadonlySet<string> = new Set([TOKEN_PROGRAM_ID.toBase58(), TOKEN_2022_PROGRAM_ID.toBase58()])
const MEMO_PROGRAM = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr')
/** The token programs' own numbers for the two instructions that destroy tokens. */
const BURN = 8
const BURN_CHECKED = 15
/** Longer memos aren't read. An address is 60 characters long here, a link to a coin about 100. */
const MEMO_CHARS = 300
/** The token programs let anybody burn what is in accounts of these two: it was given up already, and costs its burner nothing. */
const NOBODYS: ReadonlySet<string> = new Set(['1nc1nerator11111111111111111111111111111111', '11111111111111111111111111111111'])

const RPC_TIMEOUT_MS = 8_000
/** Token accounts one burn may draw from. Nearly every wallet has one per coin. */
const MAX_ACCOUNTS = 4
/** What a transaction with one signature costs, and a little for the priority fee a wallet adds. */
const FEE_LAMPORTS = 20_000

const whole = (raw: bigint, decimals: number) => Number(raw) / 10 ** decimals
const shown = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 6 })
const needed = (decimals: number) => BigInt(LISTING_BURN_WICK) * 10n ** BigInt(decimals)

/** What a final transaction burned, and for which coin. `wick` is the $WICK mint, `coin` the one it has to be for. */
export function readBurn(tx: RawTransaction, wick: string, decimals: number, coin: string): BurnRead {
  const refuse = (problem: string): BurnRead => ({ burn: null, problem })
  const signature = signatureOf(tx)
  if (!tx.meta || !signature) return refuse('This transaction can’t be read.')
  if (tx.meta.err != null) return refuse('This transaction failed, so it burned nothing.')

  const keys = accountKeys(tx)
  const key = (a: number | string | undefined) => (typeof a === 'number' ? keys[a] : a)
  const ownerOf = (account: string | undefined) => tx.meta!.preTokenBalances?.find(b => keys[b.accountIndex] === account)?.owner
  let raw = 0n
  let nobodys = false
  let by: string | undefined
  const named = new Set<string>()
  // Called by another program, as from a multisig, they are listed apart, and count just the same.
  const all = [...(tx.transaction.message.instructions ?? []), ...(tx.meta.innerInstructions ?? []).flatMap(g => g.instructions)]
  for (const ix of all) {
    const program = ix.programId ?? key(ix.programIdIndex)
    if (!program || !ix.data) continue
    if (program === MEMO_PROGRAM.toBase58()) {
      if (ix.data.length > MEMO_CHARS) continue
      const text = Buffer.from(bs58.decode(ix.data)).toString('utf8')
      for (const word of text.match(/[1-9A-HJ-NP-Za-km-z]+/g) ?? []) if (isAddress(word)) named.add(word)
    } else if (TOKEN_PROGRAMS.has(program)) {
      // The accounts are the one burned from, the mint, and whose signature allowed it. Both kinds start with the amount.
      if (key(ix.accounts?.[1]) !== wick) continue
      const data = firstBytes(ix.data, 9)
      if ((data[0] !== BURN && data[0] !== BURN_CHECKED) || data.length < 9) continue
      if (NOBODYS.has(ownerOf(key(ix.accounts?.[0])) ?? '')) {
        nobodys = true
        continue
      }
      raw += data.readBigUInt64LE(1)
      by ??= key(ix.accounts?.[2])
    }
  }

  if (raw === 0n && nobodys) return refuse('The $WICK in this transaction had been given up before: it was in an account that belongs to nobody. It takes a burn of your own.')
  if (raw === 0n || !by) return refuse('This transaction doesn’t burn any $WICK. Sending it to an address, even one called an incinerator, is not a burn.')
  if (named.size === 0) return refuse('This burn has no memo with a coin’s address, so there is no telling which coin it was for.')
  if (named.size > 1) return refuse('This burn’s memo names more than one address. It has to name your coin and nothing else.')
  if (!named.has(coin)) return refuse(`This burn was made for another coin: its memo names ${[...named][0]}.`)
  if (raw < needed(decimals)) return refuse(`This transaction burned ${shown(whole(raw, decimals))} $WICK. It takes ${shown(LISTING_BURN_WICK)} in one transaction.`)
  return { burn: { signature, mint: coin, amount: whole(raw, decimals), by, at: (tx.blockTime ?? 0) * 1000 }, problem: null }
}

export interface BurnParts {
  from: PublicKey
  wick: PublicKey
  /** The token program $WICK belongs to: new pump.fun coins are on Token-2022. */
  programId: PublicKey
  decimals: number
  /** The wallet's $WICK accounts and what is in them. */
  accounts: readonly { address: PublicKey; amount: bigint }[]
  coin: string
  /** Named in the burn so the server finds it by itself, whatever happens to the page. It gets nothing and signs nothing. */
  tag: PublicKey
  blockhash: string
}

/** Burns exactly the amount and says for which coin. Null when the accounts don't hold enough. */
export function burnTransaction(p: BurnParts): Transaction | null {
  const tx = new Transaction({ feePayer: p.from, recentBlockhash: p.blockhash })
  let left = needed(p.decimals)
  for (const { address, amount } of [...p.accounts].sort((a, b) => (b.amount > a.amount ? 1 : -1)).slice(0, MAX_ACCOUNTS)) {
    const part = amount < left ? amount : left
    if (part === 0n) break
    const ix = createBurnCheckedInstruction(address, p.wick, p.from, part, p.decimals, [], p.programId)
    if (tx.instructions.length === 0) ix.keys.push({ pubkey: p.tag, isSigner: false, isWritable: false })
    tx.add(ix)
    left -= part
  }
  if (left > 0n) return null
  return tx.add(new TransactionInstruction({ programId: MEMO_PROGRAM, keys: [], data: Buffer.from(p.coin, 'utf8') }))
}

export class BurnReader implements BurnSource {
  private readonly conn: Connection
  private readonly raw: RawRpc
  private readonly wick: PublicKey
  private info: { programId: PublicKey; decimals: number } | null = null

  constructor(rpcUrl: string, wick: string) {
    const withTimeout = (url: RequestInfo | URL, init?: RequestInit) => fetch(url, { ...init, signal: AbortSignal.timeout(RPC_TIMEOUT_MS) })
    this.conn = new Connection(rpcUrl, { commitment: 'confirmed', fetch: withTimeout as never, disableRetryOnRateLimit: true })
    this.raw = new RawRpc(rpcUrl)
    this.wick = new PublicKey(wick)
  }

  transaction(signature: string, early = false) {
    return this.raw.transaction(signature, early ? 'confirmed' : 'finalized')
  }

  async naming(address: string, coin: string) {
    // As many as one call lists. The address is public, and transactions that name it cost next to nothing: a few must not hide the burn.
    const rows = await this.raw.signatures(address, { limit: 1_000 })
    return rows.filter(r => r.err == null && (r.memo === undefined || r.memo?.includes(coin))).map(r => r.signature)
  }

  async decimals() {
    return (await this.mint()).decimals
  }

  private async mint() {
    if (this.info) return this.info
    const info = await this.conn.getAccountInfo(this.wick, 'confirmed')
    if (!info) throw new Error('the $WICK mint was not found')
    return (this.info = { programId: info.owner, decimals: unpackMint(this.wick, info, info.owner).decimals })
  }

  async build(from: string, coin: string, tag: string) {
    const owner = new PublicKey(from)
    const [{ programId, decimals }, found, lamports, { blockhash }] = await Promise.all([
      this.mint(),
      this.conn.getTokenAccountsByOwner(owner, { mint: this.wick }, 'confirmed'),
      this.conn.getBalance(owner, 'confirmed'),
      this.conn.getLatestBlockhash('confirmed'),
    ])
    const accounts = found.value.map(({ pubkey, account }) => ({ address: pubkey, amount: unpackAccount(pubkey, account, programId).amount }))
    const tx = burnTransaction({ from: owner, wick: this.wick, programId, decimals, accounts, coin, tag: new PublicKey(tag), blockhash })
    if (!tx) {
      const total = accounts.reduce((s, a) => s + a.amount, 0n)
      const held = whole(total, decimals)
      if (total >= needed(decimals)) return { transaction: null, problem: `This wallet’s ${shown(held)} $WICK are spread over more than ${MAX_ACCOUNTS} token accounts. Send them to yourself in one piece first.` }
      return { transaction: null, problem: `This wallet holds ${shown(held)} $WICK. Listing burns ${shown(LISTING_BURN_WICK)}.` }
    }
    if (lamports < FEE_LAMPORTS) return { transaction: null, problem: 'This wallet has no SOL for the network fee. It takes less than 0.001 SOL.' }
    return { transaction: tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString('base64'), problem: null }
  }
}
