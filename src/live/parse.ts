import { decodeInstructionData, PUMP_AMM_PROGRAM, PUMP_PROGRAM, WSOL_MINT, type PumpEvent } from '@/engine/pump/events'
import type { Venue } from '@/engine/types'
import { addressBytes, onCurve, programAddress } from './pda'

/**
 * Turns one confirmed Solana transaction into ledger events for our token.
 *
 * The input is the JSON shape `getTransaction` returns and Helius "raw"
 * webhooks deliver. Two sources are combined:
 *
 * - pump.fun and PumpSwap trade events, which name the real trader and the
 *   exact amounts (decoded in engine/pump/events.ts);
 * - the transaction's own token balance changes, which catch everything the
 *   trade events don't explain: wallet-to-wallet sends, tokens bought for
 *   someone else, airdrops.
 *
 * Only the coin's own markets count as trades: its bonding curve, and the one
 * PumpSwap pool pump.fun itself opens when the coin graduates. Anyone can open
 * another pool for the coin and trade with themselves at any price, so tokens
 * that move through one are transfers here, never buys or sells.
 *
 * For each wallet, whatever part of its balance change its own trades don't
 * explain is a transfer: out if it lost tokens, in if it gained them. Tokens
 * that leave one of its token accounts for another of its own count as both:
 * from a second account they could go anywhere without the coin's own list
 * showing it, so holding means leaving them where they were bought. Program
 * accounts (the bonding curve, pools, vaults) are off the ed25519 curve. Their
 * transfers are skipped and ingest never makes them holders.
 */

export type EventKind = 'buy' | 'sell' | 'in' | 'out'

export interface LedgerEvent {
  /** `${signature}:${n}`, unique per event. */
  id: string
  sig: string
  slot: number
  /** Order within the slot: the transaction's place in its block (when the source gave it) times 1000, plus the event's place in the transaction. */
  ix: number
  /** Unix ms. */
  at: number
  wallet: string
  kind: EventKind
  /** Display units. */
  tokens: number
  /** SOL paid or received, for buys and sells. */
  sol: number
  venue: Venue | null
  /** The wallet's token balance before and after this transaction, when the transaction shows it. */
  pre: number | null
  post: number | null
  /**
   * Buys only, once the hold window of the buy's lot has closed: the token's
   * time-weighted average price over that window (live/mature.ts). Stored on
   * the event so every refold of the wallet comes out the same.
   */
  cap?: number
  /** `out` only: it went to another token account of the same wallet. */
  own?: true
}

interface RawInstruction {
  programIdIndex?: number
  programId?: string
  /** The accounts it was given: places in the transaction's key list, or addresses if the RPC wrote them out. */
  accounts?: (number | string)[]
  data?: string
}

interface RawTokenBalance {
  accountIndex: number
  mint: string
  owner?: string
  uiTokenAmount: { amount: string; decimals: number }
}

export interface RawTransaction {
  slot: number
  /** Place in the block, as RPC nodes report it. */
  transactionIndex?: number | null
  /** The same, as Helius webhooks report it. */
  indexWithinBlock?: number | null
  blockTime?: number | null
  meta: {
    err: unknown
    fee?: number
    preBalances?: number[]
    postBalances?: number[]
    innerInstructions?: { index: number; instructions: RawInstruction[] }[] | null
    preTokenBalances?: RawTokenBalance[] | null
    postTokenBalances?: RawTokenBalance[] | null
    loadedAddresses?: { writable?: string[]; readonly?: string[] } | null
  } | null
  transaction: {
    signatures: string[]
    message: {
      header?: { numRequiredSignatures: number }
      accountKeys: (string | { pubkey: string })[]
      instructions?: RawInstruction[]
    }
  }
}

export function signatureOf(tx: RawTransaction): string | null {
  return tx.transaction?.signatures?.[0] ?? null
}

export function accountKeys(tx: RawTransaction): string[] {
  const keys = tx.transaction.message.accountKeys.map(k => (typeof k === 'string' ? k : k.pubkey))
  const loaded = tx.meta?.loadedAddresses
  return [...keys, ...(loaded?.writable ?? []), ...(loaded?.readonly ?? [])]
}

const onCurveCache = new Map<string, boolean>()

/** True for wallets a person can sign with; false for program-derived accounts. */
export function isWallet(address: string): boolean {
  let hit = onCurveCache.get(address)
  if (hit === undefined) {
    try {
      hit = onCurve(addressBytes(address))
    } catch {
      hit = false
    }
    if (onCurveCache.size > 50_000) onCurveCache.clear()
    onCurveCache.set(address, hit)
  }
  return hit
}

/** True for an address only a program can sign for: a pool, a multisig, a trading bot's vault. */
export const isProgram = (address: string) => address.length >= 32 && !isWallet(address)

/** Every pump.fun / PumpSwap event in the transaction, in execution order. */
function pumpEvents(tx: RawTransaction, keys: string[]): PumpEvent[] {
  const out: PumpEvent[] = []
  const visit = (ix: RawInstruction) => {
    const program = ix.programId ?? (ix.programIdIndex != null ? keys[ix.programIdIndex] : undefined)
    if ((program !== PUMP_PROGRAM && program !== PUMP_AMM_PROGRAM) || !ix.data) return
    const event = decodeInstructionData(ix.data)
    if (event) out.push(event)
  }
  // Events are self-invoked inner instructions, listed under their top-level instruction.
  const inner = [...(tx.meta?.innerInstructions ?? [])].sort((a, b) => a.index - b.index)
  for (const group of inner) group.instructions.forEach(visit)
  return out
}

/** SOL the coin's creator earned from the trades in a transaction. */
export function creatorFeesIn(tx: RawTransaction, mint: string): number {
  if (!tx.meta || tx.meta.err != null) return 0
  const fees = pumpEvents(tx, accountKeys(tx)).map(e => (toTrade(e, mint) ? e.creatorFee : 0n))
  return Number(fees.reduce((a, b) => a + b, 0n)) / 1e9
}

/** Sum of each owner's balance of `mint` in base units. */
function balancesByOwner(list: RawTokenBalance[] | null | undefined, mint: string): Map<string, bigint> {
  const map = new Map<string, bigint>()
  for (const b of list ?? []) {
    if (b.mint !== mint || !b.owner) continue
    map.set(b.owner, (map.get(b.owner) ?? 0n) + BigInt(b.uiTokenAmount.amount))
  }
  return map
}

const poolCache = new Map<string, string>()
const seed = (text: string) => new TextEncoder().encode(text)

/** The coin's official PumpSwap pool. Only pump.fun's own program can open it, always with the coin as base and SOL as quote. */
export function officialPool(mint: string): string {
  let pool = poolCache.get(mint)
  if (!pool) {
    // Pool number 0, opened by the address pump.fun derives for this coin alone.
    const opener = programAddress([seed('pool-authority'), addressBytes(mint)], PUMP_PROGRAM)
    pool = programAddress([seed('pool'), Uint8Array.of(0, 0), addressBytes(opener), addressBytes(mint), addressBytes(WSOL_MINT)], PUMP_AMM_PROGRAM)
    poolCache.set(mint, pool)
  }
  return pool
}

/**
 * Whether the coin began in this transaction: true if nobody held any before it
 * and somebody did after, false if somebody already did, null if it moved none.
 * Tokens only ever come from a holder or from being created, so true is proof.
 */
export function beganIn(tx: RawTransaction, mint: string): boolean | null {
  const held = (list: RawTokenBalance[] | null | undefined) => (list ?? []).some(b => b.mint === mint && BigInt(b.uiTokenAmount.amount) > 0n)
  if (held(tx.meta?.preTokenBalances)) return false
  return held(tx.meta?.postTokenBalances) ? true : null
}

/** The wallets that signed a transaction, the one that paid for it first. */
export function signersOf(tx: RawTransaction): string[] {
  return accountKeys(tx).slice(0, tx.transaction.message.header?.numRequiredSignatures ?? 1)
}

interface Trade {
  wallet: string
  side: 'buy' | 'sell'
  /** Base units. */
  raw: bigint
  sol: number
  venue: Venue
  at: number
}

function toTrade(event: PumpEvent, mint: string): Trade | null {
  if (event.kind === 'curve') {
    if (event.mint !== mint) return null
    return {
      wallet: event.user,
      side: event.isBuy ? 'buy' : 'sell',
      raw: event.tokenAmount,
      sol: Number(event.solAmount) / 1e9,
      venue: 'curve',
      at: event.timestamp * 1000,
    }
  }
  if (event.pool !== officialPool(mint)) return null
  return {
    wallet: event.user,
    side: event.isBaseBuy ? 'buy' : 'sell',
    raw: event.baseAmount,
    sol: Number(event.quoteAmount) / 1e9,
    venue: 'amm',
    at: event.timestamp * 1000,
  }
}

/** For each owner, how much went out of its token accounts, added up account by account. One that changed hands was emptied by its old owner. */
function leftAccounts(tx: RawTransaction, mint: string): Map<string, bigint> {
  const after = new Map((tx.meta?.postTokenBalances ?? []).filter(b => b.mint === mint).map(b => [b.accountIndex, b]))
  const left = new Map<string, bigint>()
  for (const b of tx.meta?.preTokenBalances ?? []) {
    if (b.mint !== mint || !b.owner) continue
    const now = after.get(b.accountIndex)
    const lost = BigInt(b.uiTokenAmount.amount) - (now && now.owner === b.owner ? BigInt(now.uiTokenAmount.amount) : 0n)
    if (lost > 0n) left.set(b.owner, (left.get(b.owner) ?? 0n) + lost)
  }
  return left
}

export function parseTransaction(tx: RawTransaction, mint: string): LedgerEvent[] {
  const sig = signatureOf(tx)
  if (!sig || !tx.meta || tx.meta.err != null) return []
  const keys = accountKeys(tx)
  const pre = balancesByOwner(tx.meta.preTokenBalances, mint)
  const post = balancesByOwner(tx.meta.postTokenBalances, mint)
  const decimals =
    [...(tx.meta.postTokenBalances ?? []), ...(tx.meta.preTokenBalances ?? [])].find(b => b.mint === mint)?.uiTokenAmount.decimals ?? 6
  const scale = 10 ** decimals
  const units = (raw: bigint) => Number(raw) / scale
  const blockAt = tx.blockTime ? tx.blockTime * 1000 : null

  const events: LedgerEvent[] = []
  const explained = new Map<string, bigint>()
  const sold = new Map<string, bigint>()
  const place = (tx.transactionIndex ?? tx.indexWithinBlock ?? 0) * 1000
  const push = (e: Omit<LedgerEvent, 'id' | 'sig' | 'slot' | 'ix' | 'pre' | 'post'>) => {
    const n = events.length
    const listed = pre.has(e.wallet) || post.has(e.wallet)
    const [before, after] = [pre, post].map(side => (listed ? units(side.get(e.wallet) ?? 0n) : null))
    events.push({ ...e, id: `${sig}:${n}`, sig, slot: tx.slot, ix: place + n, pre: before, post: after })
  }

  for (const event of pumpEvents(tx, keys)) {
    const trade = toTrade(event, mint)
    if (!trade || !(trade.raw > 0n)) continue
    explained.set(trade.wallet, (explained.get(trade.wallet) ?? 0n) + (trade.side === 'buy' ? trade.raw : -trade.raw))
    if (trade.side === 'sell') sold.set(trade.wallet, (sold.get(trade.wallet) ?? 0n) + trade.raw)
    push({ at: blockAt ?? trade.at, wallet: trade.wallet, kind: trade.side, tokens: units(trade.raw), sol: trade.sol, venue: trade.venue })
  }

  // Every token account a transaction touches is listed with its balances, so a
  // trader who isn't listed kept nothing: a routing program bought into its own
  // vault, or the tokens were passed on in the same transaction. Counting only
  // the trade would leave them holding tokens they never had.
  const left = leftAccounts(tx, mint)
  const owners = new Set([...pre.keys(), ...post.keys(), ...explained.keys()])
  for (const owner of [...owners].sort()) {
    const delta = (post.get(owner) ?? 0n) - (pre.get(owner) ?? 0n)
    const traded = explained.get(owner) ?? 0n
    let residual = delta - traded
    if (!isWallet(owner)) continue
    // A trader's own transaction can be off by rounding. Within 0.1% of what
    // they traded, that is not a transfer: calling it one would disqualify them.
    const abs = (x: bigint) => (x < 0n ? -x : x)
    const rounding = (x: bigint, of: bigint) => of !== 0n && abs(x) * 1000n <= abs(of)
    if (rounding(residual, traded)) residual = 0n
    const move = (kind: 'in' | 'out', raw: bigint, own?: true) => push({ at: blockAt ?? Date.now(), wallet: owner, kind, tokens: units(raw), sol: 0, venue: null, ...(own && { own }) })
    // What left its accounts beyond what it sold. It didn't all leave the wallet, or residual would say so.
    const moved = (left.get(owner) ?? 0n) - (sold.get(owner) ?? 0n)
    const inside = residual >= 0n && moved > 0n && !rounding(moved, sold.get(owner) ?? 0n) ? moved : 0n
    if (inside > 0n) move('out', inside, true)
    if (residual + inside > 0n) move('in', residual + inside)
    else if (residual < 0n) move('out', -residual)
  }
  return events
}
