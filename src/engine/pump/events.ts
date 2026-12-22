import bs58 from 'bs58'
import type { Trade } from '../types'

/**
 * Decoders for the events pump.fun and PumpSwap emit on every trade.
 *
 * Both programs use Anchor's emit_cpi: each trade carries a self-invoked inner
 * instruction whose data is EVENT_IX_TAG + event discriminator + Borsh payload.
 * These events name the real trader and the exact amounts, which is what lets
 * the ledger skip per-wallet history lookups entirely.
 *
 * Only the leading fields are read. pump.fun has appended fields to these
 * events more than once (see pump-public-docs#54), and a prefix decode keeps
 * working when that happens again.
 *
 * Offsets are checked against real mainnet transactions in events.test.ts.
 */

export const PUMP_PROGRAM = '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P'
export const PUMP_AMM_PROGRAM = 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA'
export const WSOL_MINT = 'So11111111111111111111111111111111111111112'

const EVENT_IX_TAG = [0xe4, 0x45, 0xa5, 0x2e, 0x51, 0xcb, 0x9a, 0x1d]
const DISC = {
  curveTrade: [189, 219, 127, 211, 78, 230, 97, 238],
  ammBuy: [103, 244, 82, 31, 44, 245, 119, 119],
  ammSell: [62, 47, 55, 10, 165, 3, 220, 42],
} as const

export interface CurveTradeEvent {
  kind: 'curve'
  mint: string
  user: string
  isBuy: boolean
  /** Lamports. */
  solAmount: bigint
  /** Token base units. */
  tokenAmount: bigint
  /** Unix seconds. */
  timestamp: number
  /** Lamports of this trade that went to the coin's creator. 0 in events from before pump.fun reported it. */
  creatorFee: bigint
}

export interface AmmTradeEvent {
  kind: 'amm'
  /** True for the pool's buy instruction, which buys the pool's BASE token. */
  isBaseBuy: boolean
  pool: string
  user: string
  /** Base token received (buy) or spent (sell). */
  baseAmount: bigint
  /** Quote token spent (buy) or received (sell), before fees. */
  quoteAmount: bigint
  /** Quote token the user actually paid or received, after fees. */
  userQuoteAmount: bigint
  timestamp: number
  /** Quote base units that went to the coin's creator. 0 when the event doesn't say. */
  creatorFee: bigint
}

export type PumpEvent = CurveTradeEvent | AmmTradeEvent

const CURVE_MIN = 8 + 32 + 8 + 8 + 1 + 32 + 8
const AMM_MIN = 8 + 8 + 13 * 8 + 32 + 32
/** Where the creator's cut sits, if the event is long enough to have it. */
const CURVE_CREATOR_FEE = 8 + 209
const AMM_CREATOR_FEE = 8 + 112 + 7 * 32 + 8

/** Decode an inner-instruction payload (with the emit_cpi tag) or a bare event (without it). */
export function decodePumpEvent(data: Uint8Array): PumpEvent | null {
  const body = startsWith(data, EVENT_IX_TAG, 0) ? data.subarray(8) : data
  const view = new DataView(body.buffer, body.byteOffset, body.byteLength)
  const u64 = (o: number) => view.getBigUint64(o, true)
  const i64 = (o: number) => Number(view.getBigInt64(o, true))
  const key = (o: number) => bs58.encode(body.subarray(o, o + 32))
  const feeAt = (o: number) => (body.length >= o + 8 ? u64(o) : 0n)

  if (startsWith(body, DISC.curveTrade, 0)) {
    if (body.length < CURVE_MIN) return null
    const p = 8
    return {
      kind: 'curve',
      mint: key(p),
      solAmount: u64(p + 32),
      tokenAmount: u64(p + 40),
      isBuy: body[p + 48] === 1,
      user: key(p + 49),
      timestamp: i64(p + 81),
      creatorFee: feeAt(CURVE_CREATOR_FEE),
    }
  }

  const isBuy = startsWith(body, DISC.ammBuy, 0)
  if (isBuy || startsWith(body, DISC.ammSell, 0)) {
    if (body.length < AMM_MIN) return null
    const p = 8
    return {
      kind: 'amm',
      isBaseBuy: isBuy,
      timestamp: i64(p),
      baseAmount: u64(p + 8),
      quoteAmount: u64(p + 56),
      userQuoteAmount: u64(p + 104),
      pool: key(p + 112),
      user: key(p + 144),
      creatorFee: feeAt(AMM_CREATOR_FEE),
    }
  }
  return null
}

export function decodeInstructionData(base58Data: string): PumpEvent | null {
  try {
    return decodePumpEvent(bs58.decode(base58Data))
  } catch {
    return null
  }
}

/** What the ledger needs to know about one listed token. */
export interface Market {
  mint: string
  /** Token decimals; pump.fun mints use 6. */
  decimals: number
  /**
   * PumpSwap pools that trade this token, and which side the token sits on.
   * Pools are not all oriented the same way: some hold WSOL as the base.
   */
  pools: Record<string, { tokenSide: 'base' | 'quote'; quoteDecimals: number }>
}

const SOL_DECIMALS = 9

/**
 * Turn a decoded event into a ledger trade for `market`, or null if it is for
 * another token or pool. The amounts are what the trader actually got or gave
 * for the token; fees are excluded wherever the event allows.
 */
export function toTrade(event: PumpEvent, market: Market, id: string): Trade | null {
  const tokens = (raw: bigint) => Number(raw) / 10 ** market.decimals
  if (event.kind === 'curve') {
    if (event.mint !== market.mint) return null
    return {
      id,
      wallet: event.user,
      side: event.isBuy ? 'buy' : 'sell',
      tokens: tokens(event.tokenAmount),
      sol: Number(event.solAmount) / 10 ** SOL_DECIMALS,
      at: event.timestamp * 1000,
      venue: 'curve',
    }
  }

  const pool = market.pools[event.pool]
  if (!pool) return null
  const other = (raw: bigint, decimals: number) => Number(raw) / 10 ** decimals
  if (pool.tokenSide === 'base') {
    // The token is the base: a pool "buy" buys the token with SOL.
    return {
      id,
      wallet: event.user,
      side: event.isBaseBuy ? 'buy' : 'sell',
      tokens: tokens(event.baseAmount),
      sol: other(event.quoteAmount, pool.quoteDecimals),
      at: event.timestamp * 1000,
      venue: 'amm',
    }
  }
  // The token is the quote and WSOL the base: a pool "buy" spends the token to
  // buy SOL, so it is a SELL of our token, and the other way round.
  return {
    id,
    wallet: event.user,
    side: event.isBaseBuy ? 'sell' : 'buy',
    tokens: tokens(event.isBaseBuy ? event.quoteAmount : event.userQuoteAmount),
    sol: other(event.baseAmount, SOL_DECIMALS),
    at: event.timestamp * 1000,
    venue: 'amm',
  }
}

function startsWith(data: Uint8Array, prefix: readonly number[], offset: number): boolean {
  if (data.length < offset + prefix.length) return false
  for (let i = 0; i < prefix.length; i++) if (data[offset + i] !== prefix[i]) return false
  return true
}
