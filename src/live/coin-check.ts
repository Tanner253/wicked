import { GLOBAL_PDA, PUMP_AMM_PROGRAM_ID, PUMP_FEE_CONFIG_PDA, PUMP_FEE_PROGRAM_ID, PUMP_SDK, bondingCurvePda, canonicalPumpPoolPda, feeSharingConfigPda, getPumpAmmProgram, hasCoinCreatorMigratedToSharingConfig, isSharingConfigEditable } from '@pump-fun/pump-sdk'
import { ExtensionType, NATIVE_MINT, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, getExtensionData, unpackMint } from '@solana/spl-token'
import { Connection, PublicKey, type AccountInfo } from '@solana/web3.js'
import { PUMP_PROGRAM } from '@/engine/pump/events'
import { text as plainText } from '@/lib/coin-profile'
import type { FeeTable, FeeTables } from '@/lib/look-back'
import { isProgram } from './parse'

/**
 * What the chain says about a coin somebody wants to list: whether it can fill
 * a pot at all, whose signature may choose its settings, and where its creator
 * fees go right now. It reads only, with no key involved, and takes nothing
 * from the browser but the address.
 */

export interface CoinFacts {
  mint: string
  /** From the coin's own on-chain details: anybody can write anything there. */
  name: string
  ticker: string
  /** Who alone can point the coin's creator fees somewhere: the fee split's admin, or the coin's creator while there is no split. */
  owner: string | null
  /** The coin's fee split on pump.fun, or null while it has none. */
  split: { shares: { address: string; bps: number }[]; locked: boolean } | null
  /** Why this coin can never be listed, in plain words. Null when it can. */
  problem: string | null
}

/** What listings need from the chain. Tests script it. */
export interface CoinSource {
  /** Throws when the RPC doesn't answer: that never reads as "no such coin". */
  coin(mint: string): Promise<CoinFacts>
  /** SOL a wallet holds. */
  sol(address: string): Promise<number>
  /** Tokens of one coin a wallet holds, over all its accounts. */
  bag(wallet: string, mint: string): Promise<number>
}

/** What pump.fun pays a coin's creator out of its trades. */
export interface CreatorPay {
  /** The pool the coin moves to when it graduates, whether or not it has. */
  pool: string
  tables: FeeTables
  /** The rate the creator chose for this coin, in hundredths of a percent, if they chose one. */
  own?: number
}

const RPC_TIMEOUT_MS = 8_000
/** pump.fun's fee tables for its pools. The kit only names the one for its curve. */
const POOL_FEE_CONFIG = PublicKey.findProgramAddressSync([Buffer.from('fee_config'), PUMP_AMM_PROGRAM_ID.toBuffer()], PUMP_FEE_PROGRAM_ID)[0]
/** Characters that take up room and show nothing. A name of these would leave a listing without one. */
const INVISIBLE = /[\p{Default_Ignorable_Code_Point}\u2800]/gu
const METADATA_PROGRAM = new PublicKey('metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s')
const metadataPda = (mint: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from('metadata'), METADATA_PROGRAM.toBuffer(), mint.toBuffer()], METADATA_PROGRAM)[0]

/** The name and symbol, written as length and text one after the other, padded with zero bytes in the older form. */
function named(data: Buffer, at: number): { name: string; symbol: string } | null {
  const read = () => {
    const length = data.readUInt32LE(at)
    if (length > 512 || at + 4 + length > data.length) throw new Error('not a name')
    const out = data.toString('utf8', at + 4, at + 4 + length).replaceAll('\0', '')
    at += 4 + length
    return out
  }
  try {
    return { name: read(), symbol: read() }
  } catch {
    return null
  }
}

/** Newer coins carry their details in the mint itself, older ones in a Metaplex account. */
function detailsOf(mint: PublicKey, info: AccountInfo<Buffer>, metaplex: AccountInfo<Buffer> | null) {
  if (info.owner.equals(TOKEN_2022_PROGRAM_ID)) {
    const inMint = getExtensionData(ExtensionType.TokenMetadata, unpackMint(mint, info, TOKEN_2022_PROGRAM_ID).tlvData)
    // The update authority and the mint come first, 32 bytes each.
    const got = inMint && named(inMint, 64)
    if (got) return got
  }
  // Here a byte for the kind of account comes before those two.
  return metaplex?.owner.equals(METADATA_PROGRAM) ? named(metaplex.data, 65) : null
}

export class CoinReader implements CoinSource {
  private readonly conn: Connection

  constructor(rpcUrl: string) {
    const withTimeout = (url: RequestInfo | URL, init?: RequestInit) => fetch(url, { ...init, signal: AbortSignal.timeout(RPC_TIMEOUT_MS) })
    this.conn = new Connection(rpcUrl, { commitment: 'confirmed', fetch: withTimeout as never, disableRetryOnRateLimit: true })
  }

  async sol(address: string) {
    return (await this.conn.getBalance(new PublicKey(address), 'confirmed')) / 1e9
  }

  async bag(wallet: string, mint: string) {
    const { value } = await this.conn.getParsedTokenAccountsByOwner(new PublicKey(wallet), { mint: new PublicKey(mint) }, 'confirmed')
    return value.reduce((sum, a) => sum + Number(a.account.data.parsed.info.tokenAmount.uiAmountString), 0)
  }

  /** Read fresh from pump.fun's own accounts, because it changes its tables now and then. */
  async pays(address: string): Promise<CreatorPay> {
    const mint = new PublicKey(address)
    const pool = canonicalPumpPoolPda(mint)
    const [curve, poolInfo, global, onCurve, inPool] = await this.conn.getMultipleAccountsInfo([bondingCurvePda(mint), pool, GLOBAL_PDA, PUMP_FEE_CONFIG_PDA, POOL_FEE_CONFIG], 'confirmed')
    if (!curve || !global || !onCurve || !inPool) throw new Error('pump.fun’s fee tables could not be read')
    const table = (info: AccountInfo<Buffer>): FeeTable =>
      PUMP_SDK.decodeFeeConfig(info)
        .feeTiers.map(t => ({ from: Number(t.marketCapLamportsThreshold.toString()) / 1e9, bps: t.fees.creatorFeeBps.toNumber() }))
        .sort((a, b) => a.from - b.from)
    // A coin that graduated is paid by what its pool says. Anybody can send SOL to a pool's address before there is one.
    const graduated = poolInfo?.owner.equals(PUMP_AMM_PROGRAM_ID)
    const chosen = graduated ? getPumpAmmProgram(this.conn).coder.accounts.decode<{ creatorFeeBps?: { toNumber(): number } }>('pool', poolInfo!.data) : PUMP_SDK.decodeBondingCurve(curve)
    const own = PUMP_SDK.decodeGlobal(global).creatorFeeConfigurable ? (chosen.creatorFeeBps?.toNumber() ?? 0) : 0
    return { pool: pool.toBase58(), tables: { curve: table(onCurve), pool: table(inPool) }, ...(own > 0 ? { own } : {}) }
  }

  async coin(address: string): Promise<CoinFacts> {
    const mint = new PublicKey(address)
    const [info, curveInfo, splitInfo, metaplex] = await this.conn.getMultipleAccountsInfo([mint, bondingCurvePda(mint), feeSharingConfigPda(mint), metadataPda(mint)], 'confirmed')
    const facts: CoinFacts = { mint: address, name: '', ticker: '', owner: null, split: null, problem: null }
    const refuse = (problem: string): CoinFacts => ({ ...facts, problem })

    if (!info || !(info.owner.equals(TOKEN_PROGRAM_ID) || info.owner.equals(TOKEN_2022_PROGRAM_ID)) || info.data.length < 82) {
      return refuse('There is no coin at this address. Check that it’s the coin’s address, not its pool’s or a wallet’s.')
    }
    const details = detailsOf(mint, info, metaplex)
    facts.name = plainText(details?.name.replace(INVISIBLE, ''), 40) ?? ''
    facts.ticker = (plainText(details?.symbol.replace(INVISIBLE, ''), 12) ?? '').replace(/^\$+/, '').toUpperCase()

    // Anybody can send SOL to the address a curve would have, so an account there says nothing by itself.
    if (!curveInfo || curveInfo.owner.toBase58() !== PUMP_PROGRAM) return refuse('This isn’t a pump.fun coin. Only pump.fun coins paired with SOL can fill a pot.')
    const curve = PUMP_SDK.decodeBondingCurve(curveInfo)
    if (curve.quoteMint && !curve.quoteMint.equals(NATIVE_MINT) && !curve.quoteMint.equals(PublicKey.default)) {
      return refuse('This coin isn’t paired with SOL. Only pump.fun coins paired with SOL can fill a pot.')
    }
    if (curve.isCashbackCoin) return refuse('This is a cashback coin: its fees go back to traders, so none can reach a pot.')
    if (curve.isHolderReward) return refuse('This is a holder-reward coin: pump.fun already pays its fees to holders, so none can reach a pot.')
    if (!facts.name || !facts.ticker) return refuse('This coin has no readable name and ticker on chain.')

    if (hasCoinCreatorMigratedToSharingConfig({ mint, creator: curve.creator })) {
      // The coin points at its split, so an answer without it comes from a node that is behind.
      if (!splitInfo) throw new Error('the coin’s fee split could not be read')
      const sharing = PUMP_SDK.decodeSharingConfig(splitInfo)
      facts.split = { shares: sharing.shareholders.map(s => ({ address: s.address.toBase58(), bps: s.shareBps })), locked: !isSharingConfigEditable({ sharingConfig: sharing }) }
      facts.owner = sharing.admin.toBase58()
    } else {
      facts.owner = curve.creator.toBase58()
    }
    // Coins from before pump.fun paid creators carry an empty creator: an address of zeros, which belongs to nobody.
    if (facts.owner === PublicKey.default.toBase58()) {
      facts.owner = null
      return refuse('This coin is from before pump.fun paid creators, so it has no creator fees to share.')
    }
    // Only a wallet can sign. A coin made through another platform can belong to that platform's program.
    if (isProgram(facts.owner)) return refuse('This coin’s creator fees belong to a program, not a wallet, so nobody can sign for it.')
    return facts
  }
}

/** The share of the coin's creator fees that goes to `wallet`, in hundredths of a percent. */
export const shareOf = (facts: Pick<CoinFacts, 'split'>, wallet: string): number =>
  facts.split?.shares.filter(s => s.address === wallet).reduce((sum, s) => sum + s.bps, 0) ?? 0
