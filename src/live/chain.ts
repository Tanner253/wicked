import { OnlinePumpSdk, PUMP_SDK, bondingCurvePda, feeSharingConfigPda, hasCoinCreatorMigratedToSharingConfig, isSharingConfigEditable } from '@pump-fun/pump-sdk'
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  NATIVE_MINT,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createBurnCheckedInstruction,
  createCloseAccountInstruction,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token'
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PACKET_DATA_SIZE,
  PublicKey,
  SYSVAR_CLOCK_PUBKEY,
  SystemProgram,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js'
import bs58 from 'bs58'
import type { Held } from './audit'
import type { SignatureInfo } from './backfill'
import { errorText } from './errors'
import type { RawTransaction } from './parse'
import { fetchEach, type Fetched } from './pool'
import type { Chain, SignedTx, TxState } from './settle'
import type { PendingTx } from './store'

/**
 * Solana for live mode. Server only: it holds the payout key.
 *
 * Every transaction is a v0 transaction signed once and sent as stored bytes,
 * so resending can never create a second payment. Sending rebroadcasts every
 * two seconds and checks the signature in between.
 *
 * An RPC URL is usually many nodes behind one address, and some lag. So an
 * answer that would lose or double-spend money is never taken from a node that
 * may be behind: balances are read at or after the newest slot seen, a missing
 * transaction is "not known yet" rather than zero, and a payout is called
 * expired only by a node that has passed the last block it could be in.
 */

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
/** Below this, a fee claim waits for more: its own network fee would be too big a part of it. */
const MIN_CLAIM_SOL = 0.01
/** Below this, closing a stray wrapped-SOL account isn't worth its place in the claim. */
const MIN_STRAY_SOL = 0.0005
/** What a token account holds, in base units. Both token programs keep it in the same place: 8 bytes, after the mint and the owner. */
const amountIn = (data: Uint8Array) => Buffer.from(data).readBigUInt64LE(64)
/** Most stray wrapped-SOL accounts one claim closes, if that many fit. */
const MAX_UNWRAP = 20
/** One signature, and the byte that counts them. */
const SIGNATURE_BYTES = 65
interface Probed {
  ixs: TransactionInstruction[]
  units: number
  /** SOL it would add to the payout wallet. */
  gain: number
}
/** At this much, a claim that can't be built is a fault to report, not just too little to bother with. */
const CLAIM_FAULT_SOL = 0.02
/** After this long nothing more is tried: the rest is left for the next round, so this one still has time. */
const CLAIM_MS = 10_000
/** How many blocks a transaction can still land in, and how far our node may trail the one that made it. */
const BLOCKHASH_BLOCKS = 150
const NODE_LAG_BLOCKS = 50
const RPC_TIMEOUT_MS = 12_000
const MEMO_PROGRAM = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr')
/** The only programs a buyback may call at the top level: compute budget, system, both token programs, token accounts, Jupiter v6. */
const SWAP_PROGRAMS: ReadonlySet<string> = new Set([
  ComputeBudgetProgram.programId.toBase58(),
  SystemProgram.programId.toBase58(),
  TOKEN_PROGRAM_ID.toBase58(),
  TOKEN_2022_PROGRAM_ID.toBase58(),
  ASSOCIATED_TOKEN_PROGRAM_ID.toBase58(),
  'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4',
])
const SYSTEM = SystemProgram.programId.toBase58()
/**
 * What it may ask of the programs that could give our accounts away. System:
 * transfer, to wrap the SOL. Tokens: count the wrapped SOL, then close that
 * account. Never assign, approve or a change of owner.
 */
const SWAP_INSTRUCTIONS: ReadonlyMap<string, ReadonlySet<number>> = new Map([
  [SYSTEM, new Set([2])],
  [TOKEN_PROGRAM_ID.toBase58(), new Set([9, 17])],
  [TOKEN_2022_PROGRAM_ID.toBase58(), new Set([9, 17])],
])
/** What a buyback may cost beyond the SOL it swaps: priority fee plus rent for a first token account. */
const SWAP_OVERHEAD_LAMPORTS = 5_000_000

export function parseSecretKey(secret: string): Keypair {
  const s = secret.trim()
  const bytes = s.startsWith('[') ? Uint8Array.from(JSON.parse(s) as number[]) : bs58.decode(s)
  if (bytes.length !== 64) throw new Error('PAYOUT_WALLET_PRIVATE_KEY must be a 64-byte secret key (base58 or a JSON array)')
  return Keypair.fromSecretKey(bytes)
}

export type FeeRoute =
  | { kind: 'creator'; graduated: boolean; curveFee: bigint }
  | { kind: 'shared'; config: PublicKey; shareBps: number; locked: boolean; graduated: boolean; curveFee: bigint }
  | { kind: 'none'; reason: string }

export interface SolanaChainOptions {
  rpcUrl: string
  /** As text from the environment, or the key itself for a listing's wallet, which is never written down as text. */
  secretKey: string | Keypair
  mint: string
  /** The coin buybacks buy and burn: $WICK, whichever coin the fees come from. The coin itself when unset. */
  burnMint?: string | null
  priorityMicroLamports: number
  jupiterUrl: string
  jupiterKey: string | null
}

export class SolanaChain implements Chain {
  readonly payer: string
  private readonly key: Keypair
  private readonly conn: Connection
  private readonly mint: PublicKey
  private readonly toBurn: PublicKey | null
  private readonly sdk: OnlinePumpSdk
  private readonly mintInfo = new Map<string, { programId: PublicKey; decimals: number }>()

  constructor(private readonly opts: SolanaChainOptions) {
    this.key = typeof opts.secretKey === 'string' ? parseSecretKey(opts.secretKey) : opts.secretKey
    this.payer = this.key.publicKey.toBase58()
    // web3.js has no timeout of its own: a hung RPC would hold the function until it is killed.
    const withTimeout = (url: RequestInfo | URL, init?: RequestInit) => fetch(url, { ...init, signal: AbortSignal.timeout(RPC_TIMEOUT_MS) })
    this.conn = new Connection(opts.rpcUrl, { commitment: 'confirmed', fetch: withTimeout as never })
    this.mint = new PublicKey(opts.mint)
    this.toBurn = opts.burnMint === null ? null : new PublicKey(opts.burnMint ?? opts.mint)
    this.sdk = new OnlinePumpSdk(this.conn)
  }

  /** Never falls back to the coin itself: a listing without $WICK to burn must not buy its own. */
  private get burnMint(): PublicKey {
    if (!this.toBurn) throw new Error('the coin that buybacks buy is not live')
    return this.toBurn
  }

  /** Newest slot any answer came from. A balance from before it would miss a claim that already landed. */
  private seenSlot = 0
  private saw(slot: number) {
    if (slot > this.seenSlot) this.seenSlot = slot
  }

  async walletSol() {
    const res = await this.notBefore(this.seenSlot, config => this.conn.getBalanceAndContext(this.key.publicKey, config))
    this.saw(res.context.slot)
    return res.value / 1e9
  }

  /** Reads from a node that has reached `slot`, waiting a few seconds for one that has. */
  private async notBefore<T>(slot: number, read: (config: { commitment: 'confirmed'; minContextSlot?: number }) => Promise<T>): Promise<T> {
    for (let i = 0; ; i++) {
      try {
        return await read({ commitment: 'confirmed', ...(slot > 0 ? { minContextSlot: slot } : {}) })
      } catch (err) {
        // This node is behind what we have already seen: ask again until one has caught up.
        if (i >= 8 || !/minimum context slot|-32016/i.test(err instanceof Error ? err.message : '')) throw err
        await sleep(500)
      }
    }
  }

  /** The coin's bonding curve, or null if there is none. An RPC error is thrown, never read as "none". */
  private async curve() {
    const info = await this.conn.getAccountInfo(bondingCurvePda(this.mint), 'confirmed')
    return info ? PUMP_SDK.decodeBondingCurve(info) : null
  }

  private creator: Promise<string | null> | null = null

  /** Read once per instance. An RPC error is thrown, and read again next time. */
  coinCreator(): Promise<string | null> {
    this.creator ??= this.curve().then(
      c => c?.creator.toBase58() ?? null,
      err => {
        this.creator = null
        throw err
      },
    )
    return this.creator
  }

  /**
   * How this coin's creator fees reach the payout wallet:
   * - `creator`: the payout wallet is the coin's creator and collects them;
   * - `shared`: the coin's fees go to a pump.fun fee-sharing config that gives
   *   the payout wallet a share. The coin's creator keeps their own key.
   */
  async feeRoute(): Promise<FeeRoute> {
    const curve = await this.curve()
    if (!curve) return { kind: 'none', reason: 'bonding curve not found' }
    if (curve.isCashbackCoin || curve.isHolderReward) return { kind: 'none', reason: 'the coin pays its fees as cashback or holder rewards' }
    if (curve.quoteMint && !curve.quoteMint.equals(NATIVE_MINT) && !curve.quoteMint.equals(PublicKey.default)) {
      return { kind: 'none', reason: 'the coin is not quoted in SOL' }
    }
    if (hasCoinCreatorMigratedToSharingConfig({ mint: this.mint, creator: curve.creator })) {
      const config = feeSharingConfigPda(this.mint)
      const info = await this.conn.getAccountInfo(config, 'confirmed')
      if (!info) return { kind: 'none', reason: 'fee-sharing config not found' }
      const sharing = PUMP_SDK.decodeSharingConfig(info)
      const ours = sharing.shareholders.find(h => h.address.equals(this.key.publicKey))
      if (!ours) return { kind: 'none', reason: 'the payout wallet is not in the coin\'s fee split' }
      return { kind: 'shared', config, shareBps: ours.shareBps, locked: !isSharingConfigEditable({ sharingConfig: sharing }), graduated: curve.complete, curveFee: BigInt(curve.creatorFee.toString()) }
    }
    if (!curve.creator.equals(this.key.publicKey)) return { kind: 'none', reason: 'the payout wallet is neither the coin\'s creator nor in its fee split' }
    return { kind: 'creator', graduated: curve.complete, curveFee: BigInt(curve.creatorFee.toString()) }
  }

  async pendingFeesSol() {
    return (await this.feesWaiting()).claimable
  }

  /** Creator fees that haven't reached the wallet: what a claim would bring, or what is still too little to claim. One of the two is 0. */
  async feesWaiting() {
    const route = await this.feeRoute()
    if (route.kind === 'none') return { claimable: 0, small: 0 }
    const owner = route.kind === 'shared' ? route.config : this.key.publicKey
    let lamports = BigInt((await this.sdk.getCreatorVaultBalanceBothPrograms(owner)).toString())
    // Fees from newer curve trades wait on the curve itself until swept.
    if (!route.graduated) lamports += route.curveFee
    if (route.kind === 'shared') lamports = (lamports * BigInt(route.shareBps)) / 10_000n
    const sol = Number(lamports) / 1e9
    // Too little to claim yet, so no pot may count on it. After graduation the pool's own bucket isn't in this number, so it says less than there is.
    return !route.graduated && sol < MIN_CLAIM_SOL ? { claimable: 0, small: sol } : { claimable: sol, small: 0 }
  }

  /** Null when there is too little to claim. Throws when fees are waiting but no claim would go through. */
  async buildClaim(): Promise<(SignedTx & { fault?: string }) | null> {
    const route = await this.feeRoute()
    if (route.kind === 'none') throw new Error(`no creator fees can reach the payout wallet: ${route.reason}`)
    // On the curve the estimate is complete; after graduation the pool's own
    // fee bucket isn't in it, so the simulation below decides instead.
    const pending = await this.pendingFeesSol()
    if (!route.graduated && pending < MIN_CLAIM_SOL) return null
    const payer = this.key.publicKey
    const claims: (() => Promise<TransactionInstruction[]>)[] =
      route.kind === 'shared'
        ? // Pays every shareholder its share; the payout wallet measures its own.
          [async () => (await this.sdk.buildDistributeCreatorFeesInstructions(this.mint, { payer, quoteMint: NATIVE_MINT })).instructions]
        : [true, false].map(sweep => async () => [
            ...(sweep
              ? [
                  route.graduated
                    ? await PUMP_SDK.sweepPoolCreatorFeeInstruction({ payer, mint: this.mint, coinCreator: payer, quoteMint: NATIVE_MINT })
                    : await PUMP_SDK.sweepCreatorFeeInstruction({ payer, mint: this.mint, creator: payer, quoteMint: NATIVE_MINT }),
                ]
              : []),
            ...(await this.sdk.collectCoinCreatorFeeInstructions(payer, payer)),
          ])
    // Somebody else put the stray accounts there, so nothing about them may stop the claim: not one that fails, not
    // so many that they don't fit beside it.
    const strays = route.graduated ? await this.unwrapStray(route.kind === 'creator').catch(() => []) : []
    const stopAt = Date.now() + CLAIM_MS
    let [fault, error]: [string | null, unknown] = [null, null]
    const probe = async (build: () => Promise<TransactionInstruction[]>) => {
      try {
        if (Date.now() > stopAt) throw new Error('the RPC is too slow')
        const ixs = await build()
        const got = ixs.length > 0 ? await this.probe(ixs) : null
        if (typeof got !== 'string') return got
        fault = got
      } catch (err) {
        fault = errorText((error = err))
      }
      return null
    }
    if (strays.length > 0) {
      for (const claim of claims) {
        const got = await probe(async () => {
          const ixs = await claim()
          const room = this.fitting(ixs, strays)
          return room.length > 0 ? [...ixs, ...room] : []
        })
        if (got && got.gain >= MIN_CLAIM_SOL) return this.signProbed(got)
      }
    }
    // One at a time: what brings more goes first, and the rest waits for the next round.
    const alone: Probed[] = []
    for (const claim of claims) {
      const got = await probe(claim)
      if (got) {
        alone.push(got)
        break
      }
    }
    // A stray that can be closed must not hide that the fees can't be claimed.
    // Neither must a claim that goes through but leaves them where they are, like a creator's collect whose sweep was refused.
    const brings = Math.max(0, ...alone.map(x => x.gain))
    const unclaimed = brings < MIN_CLAIM_SOL && pending >= CLAIM_FAULT_SOL ? `${pending.toFixed(4)} SOL of fees could not be claimed: ${fault ?? `the claim would bring ${brings.toFixed(4)} SOL`}` : null
    const unwrapped = strays.length > 0 ? await probe(async () => this.fitting([], strays)) : null
    if (unwrapped) alone.push(unwrapped)
    const best = alone.sort((x, y) => y.gain - x.gain)[0]
    if (best && best.gain >= MIN_CLAIM_SOL) return { ...(await this.signProbed(best)), ...(unclaimed && { fault: unclaimed }) }
    if (unclaimed) throw new Error(unclaimed)
    if (!best && error) throw error
    return null
  }

  /**
   * Closes the payout wallet's other wrapped-SOL accounts, largest first, which
   * turns what they hold into SOL. Whoever releases a graduated coin's fees
   * chooses the account they land in, as long as this wallet owns it. A
   * creator's claim unwraps the usual one itself.
   */
  private async unwrapStray(claimTakesUsual: boolean): Promise<TransactionInstruction[]> {
    const payer = this.key.publicKey
    const usual = getAssociatedTokenAddressSync(NATIVE_MINT, payer)
    const { value } = await this.conn.getTokenAccountsByOwner(payer, { mint: NATIVE_MINT }, 'confirmed')
    return value
      .filter(v => !claimTakesUsual || !v.pubkey.equals(usual))
      .map(v => ({ account: v.pubkey, amount: amountIn(v.account.data) }))
      .filter(v => v.amount >= BigInt(Math.round(MIN_STRAY_SOL * 1e9)))
      .sort((a, b) => (a.amount < b.amount ? 1 : -1))
      .slice(0, MAX_UNWRAP)
      .map(v => createCloseAccountInstruction(v.account, payer, payer))
  }

  /** As many of `extra`, from the front, as still fit in one transaction with `ixs`. */
  private fitting(ixs: TransactionInstruction[], extra: TransactionInstruction[]) {
    const fits = (n: number) => {
      try {
        return this.message([...ixs, ...extra.slice(0, n)], 0, PublicKey.default.toBase58()).serialize().length + SIGNATURE_BYTES <= PACKET_DATA_SIZE
      } catch {
        // It is so far over that it can't even be written down.
        return false
      }
    }
    let n = extra.length
    while (n > 0 && !fits(n)) n--
    return extra.slice(0, n)
  }

  /** Simulates a claim: the SOL it would bring in, or the reason, as text, if it would fail. */
  private async probe(ixs: TransactionInstruction[]): Promise<Probed | string> {
    const before = await this.walletSol()
    const { tx } = await this.compile(ixs, 400_000)
    const sim = await this.simulate(tx)
    if (sim.err) return `simulation failed: ${JSON.stringify(sim.err)}`
    // An RPC that doesn't say what it would bring gets the benefit of the doubt.
    return { ixs, units: sim.units ?? 200_000, gain: sim.lamports == null ? MIN_CLAIM_SOL : sim.lamports / 1e9 - before }
  }

  private signProbed({ ixs, units }: Probed) {
    return this.sign(ixs, units * 1.3 + 5_000)
  }

  /**
   * What a transaction would do, and the payout wallet after it: its lamports, whether it is still a plain wallet, and what one of its token accounts holds.
   * It runs on a node that has caught up with the balance it is compared to: one that hasn't seen the latest claim
   * would make it look as if the transaction took that SOL. Such a node may not know the newest blockhash either, so the node uses its own.
   */
  private async simulate(tx: VersionedTransaction, tokenAccount?: PublicKey) {
    const { value } = await this.notBefore(this.seenSlot, config =>
      this.conn.simulateTransaction(tx, {
        ...config,
        sigVerify: false,
        replaceRecentBlockhash: true,
        accounts: { encoding: 'base64', addresses: [this.payer, ...(tokenAccount ? [tokenAccount.toBase58()] : [])] },
      }),
    )
    const [after, tokens] = value.accounts ?? []
    return {
      err: value.err,
      units: value.unitsConsumed ?? null,
      lamports: after?.lamports ?? null,
      plain: after != null && after.owner === SystemProgram.programId.toBase58() && !after.data[0],
      /** What `tokenAccount` holds after it, in base units. */
      tokens: tokens ? amountIn(Buffer.from(tokens.data[0], 'base64')) : 0n,
    }
  }

  /** One transaction for everyone, with the round's receipt fingerprint in its memo. */
  buildPayout(transfers: readonly { to: string; lamports: number }[], memo: string) {
    const ixs = transfers.map(t =>
      SystemProgram.transfer({ fromPubkey: this.key.publicKey, toPubkey: new PublicKey(t.to), lamports: BigInt(t.lamports) }),
    )
    ixs.push(new TransactionInstruction({ programId: MEMO_PROGRAM, keys: [], data: Buffer.from(memo, 'utf8') }))
    return this.sign(ixs, 1_000 + 600 * transfers.length + MEMO_UNITS)
  }

  /** Runs a signed transaction on the chain's current state without sending it. */
  async rehearse(tx: SignedTx) {
    return this.simulate(VersionedTransaction.deserialize(Buffer.from(tx.raw, 'base64')))
  }

  async cannotReceive(wallets: readonly string[]) {
    const infos = await this.conn.getMultipleAccountsInfo(wallets.map(w => new PublicKey(w)), 'confirmed')
    return new Set(wallets.filter((_, i) => infos[i]?.executable))
  }

  async buildBuyback(lamports: number, minTokens = 0): Promise<SignedTx> {
    const headers: Record<string, string> = this.opts.jupiterKey ? { 'x-api-key': this.opts.jupiterKey } : {}
    const signal = () => AbortSignal.timeout(RPC_TIMEOUT_MS)
    const params = new URLSearchParams({
      inputMint: NATIVE_MINT.toBase58(),
      outputMint: this.burnMint.toBase58(),
      amount: String(lamports),
      slippageBps: '500',
      restrictIntermediateTokens: 'true',
    })
    const quote = await json(await fetch(`${this.opts.jupiterUrl}/quote?${params}`, { headers, signal: signal() }))
    // A buyback is never urgent: spend at most 2% of it on priority.
    const maxLamports = Math.min(1_000_000, Math.max(50_000, Math.floor(lamports * 0.02)))
    const swap = (await json(
      await fetch(`${this.opts.jupiterUrl}/swap`, {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({
          quoteResponse: quote,
          userPublicKey: this.payer,
          wrapAndUnwrapSol: true,
          dynamicComputeUnitLimit: true,
          prioritizationFeeLamports: { priorityLevelWithMaxLamports: { maxLamports, priorityLevel: 'medium' } },
        }),
        signal: signal(),
      }),
    )) as { swapTransaction?: string }
    if (!swap.swapTransaction) throw new Error('Jupiter returned no swap transaction')
    const tx = VersionedTransaction.deserialize(Buffer.from(swap.swapTransaction, 'base64'))
    await this.checkSwap(tx, lamports, minTokens)
    // Jupiter says when its transaction expires too, but if that were wrong a buyback that still lands could be
    // made again. No transaction outlives the newest block by more than this, so our own node sets the time.
    const lastValidBlockHeight = (await this.conn.getBlockHeight('confirmed')) + BLOCKHASH_BLOCKS + NODE_LAG_BLOCKS
    tx.sign([this.key])
    return { sig: bs58.encode(tx.signatures[0]), raw: Buffer.from(tx.serialize()).toString('base64'), lastValidBlockHeight }
  }

  /**
   * Jupiter writes this transaction and the payout key signs it, so it is
   * checked first: our wallet pays and is the only signer, it does only what a
   * swap needs, and a simulation takes no more SOL than the swap, brings at
   * least `minTokens`, and leaves the wallet ours.
   */
  private async checkSwap(tx: VersionedTransaction, lamports: number, minTokens: number) {
    const fault = swapFault(tx, this.payer)
    if (fault) throw new Error(`buyback refused: ${fault}`)
    const { programId, decimals } = await this.tokenMint(this.burnMint)
    const account = getAssociatedTokenAddressSync(this.burnMint, this.key.publicKey, false, programId)
    const [before, held] = await Promise.all([this.walletSol(), this.conn.getAccountInfo(account, 'confirmed')])
    const sim = await this.simulate(tx, account)
    if (sim.err) throw new Error(`the buyback would fail: ${JSON.stringify(sim.err)}`)
    if (sim.lamports == null) throw new Error('the buyback could not be checked')
    if (!sim.plain) throw new Error('buyback refused: it would hand the payout wallet to a program')
    const spent = before * 1e9 - sim.lamports
    if (spent > lamports + SWAP_OVERHEAD_LAMPORTS) throw new Error(`buyback refused: it would take ${(spent / 1e9).toFixed(4)} SOL to swap ${(lamports / 1e9).toFixed(4)}`)
    const bought = Number(sim.tokens - (held ? amountIn(held.data) : 0n)) / 10 ** decimals
    if (bought <= 0 || bought < minTokens) throw new Error(`buyback refused: it would bring ${bought} tokens for ${(lamports / 1e9).toFixed(4)} SOL, and at least ${Math.ceil(minTokens)} were expected`)
  }

  async buildBurn(tokens: number): Promise<SignedTx> {
    const { programId, decimals } = await this.tokenMint(this.burnMint)
    const ata = getAssociatedTokenAddressSync(this.burnMint, this.key.publicKey, false, programId)
    const held = BigInt((await this.conn.getTokenAccountBalance(ata, 'confirmed')).value.amount)
    const wanted = BigInt(Math.floor(tokens * 10 ** decimals))
    // Never more than the buybacks bought, never more than the wallet holds.
    const amount = wanted < held ? wanted : held
    if (amount <= 0n) throw new Error('nothing to burn')
    return this.sign([createBurnCheckedInstruction(ata, this.burnMint, this.key.publicKey, amount, decimals, [], programId)], 20_000)
  }

  /**
   * Only the chain ends a transaction: its own result, or proof it can no longer
   * land. An RPC refusing to pass it on proves nothing. That node may just be
   * behind, and another instance may have sent the same bytes already, so
   * signing a new payout then could pay a round twice.
   */
  async send(tx: PendingTx, timeoutMs: number): Promise<TxState> {
    const bytes = Buffer.from(tx.raw, 'base64')
    const deadline = Date.now() + timeoutMs
    let lastSend = 0
    for (let check = 0; ; check++) {
      const { context, value } = await this.conn.getSignatureStatuses([tx.sig], { searchTransactionHistory: check === 0 })
      const state = settled(value[0])
      if (state) {
        this.saw(context.slot)
        return state
      }
      if (!value[0] && check % 5 === 0) {
        const late = await this.expiredOrLanded(tx)
        if (late) return late
      }
      if (!value[0] && Date.now() - lastSend > 2_000) {
        // Without the RPC's own trial run: it was simulated when it was built, or will say why it failed on chain.
        await this.conn.sendRawTransaction(bytes, { skipPreflight: true, maxRetries: 0 }).catch(() => {})
        lastSend = Date.now()
      }
      if (Date.now() > deadline) return 'pending'
      await sleep(400)
    }
  }

  /**
   * 'expired' only on proof: the finalized chain is past the last block the
   * transaction could be in, and a node that has reached that point has no
   * record of it. Anything less could pay a round twice.
   */
  private async expiredOrLanded(tx: PendingTx): Promise<TxState | null> {
    const epoch = await this.conn.getEpochInfo('finalized')
    if (!((epoch.blockHeight ?? 0) > tx.lastValidBlockHeight)) return null
    const { context, value } = await this.conn.getSignatureStatuses([tx.sig], { searchTransactionHistory: true })
    if (value[0]) return settled(value[0])
    return context.slot >= epoch.absoluteSlot ? 'expired' : null
  }

  private async confirmed(sig: string) {
    // The signature is confirmed, but the node asked may not have the details yet.
    for (let i = 0; i < 5; i++) {
      const tx = await this.conn.getTransaction(sig, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 })
      if (tx?.meta) {
        this.saw(tx.slot)
        return tx
      }
      await sleep(600)
    }
    return null
  }

  async solReceived(sig: string) {
    const tx = await this.confirmed(sig)
    if (!tx?.meta) return null
    if (tx.meta.err) return 0
    const keys = tx.transaction.message.getAccountKeys({ accountKeysFromLookups: tx.meta.loadedAddresses })
    for (let i = 0; i < keys.length; i++) {
      if (keys.get(i)?.equals(this.key.publicKey)) {
        // The payout wallet pays the fee; add it back to get what arrived.
        const fee = i === 0 ? tx.meta.fee : 0
        return (tx.meta.postBalances[i] - tx.meta.preBalances[i] + fee) / 1e9
      }
    }
    return 0
  }

  async tokensReceived(sig: string) {
    const tx = await this.confirmed(sig)
    if (!tx?.meta) return null
    if (tx.meta.err) return 0
    const mint = this.burnMint.toBase58()
    const sum = (list: typeof tx.meta.postTokenBalances) =>
      (list ?? []).filter(b => b.mint === mint && b.owner === this.payer).reduce((s, b) => s + BigInt(b.uiTokenAmount.amount), 0n)
    const { decimals } = await this.tokenMint(this.burnMint)
    return Number(sum(tx.meta.postTokenBalances) - sum(tx.meta.preTokenBalances)) / 10 ** decimals
  }

  async tokenBalances(wallets: readonly string[], atLeast: number): Promise<Map<string, Held>> {
    const { decimals } = await this.tokenMint(this.mint)
    const read = wallets.map(async (w): Promise<[string, Held]> => {
      const res = await this.notBefore(atLeast, config => this.conn.getTokenAccountsByOwner(new PublicKey(w), { mint: this.mint }, config))
      const raw = res.value.reduce((sum, { account }) => sum + amountIn(account.data), 0n)
      const accounts = res.value.filter(v => amountIn(v.account.data) > 0n).map(v => v.pubkey.toBase58())
      return [w, { amount: Number(raw) / 10 ** decimals, accounts, slot: res.context.slot }]
    })
    // One that can't be read is left out: it must not hold up the others.
    return new Map((await Promise.allSettled(read)).flatMap(x => (x.status === 'fulfilled' ? [x.value] : [])))
  }

  private async tokenMint(mint: PublicKey) {
    const known = this.mintInfo.get(mint.toBase58())
    if (known) return known
    const info = await this.conn.getParsedAccountInfo(mint, 'confirmed')
    const data = info.value?.data as { parsed?: { info?: { decimals?: number } } } | undefined
    if (!info.value || data?.parsed?.info?.decimals == null) throw new Error('token mint not found')
    const found = { programId: info.value.owner, decimals: data.parsed.info.decimals }
    this.mintInfo.set(mint.toBase58(), found)
    return found
  }

  private async compile(ixs: TransactionInstruction[], units: number) {
    const { blockhash, lastValidBlockHeight } = await this.conn.getLatestBlockhash('confirmed')
    const tx = new VersionedTransaction(this.message(ixs, units, blockhash))
    tx.sign([this.key])
    return { tx, lastValidBlockHeight }
  }

  private message(ixs: TransactionInstruction[], units: number, blockhash: string) {
    return new TransactionMessage({
      payerKey: this.key.publicKey,
      recentBlockhash: blockhash,
      instructions: [
        ComputeBudgetProgram.setComputeUnitLimit({ units: Math.ceil(units) }),
        ComputeBudgetProgram.setComputeUnitPrice({ microLamports: this.opts.priorityMicroLamports }),
        ...ixs,
      ],
    }).compileToV0Message()
  }

  private async sign(ixs: TransactionInstruction[], units: number): Promise<SignedTx> {
    const { tx, lastValidBlockHeight } = await this.compile(ixs, units)
    return { sig: bs58.encode(tx.signatures[0]), raw: Buffer.from(tx.serialize()).toString('base64'), lastValidBlockHeight }
  }
}

/** Compute the memo needs: about 37,000 for a receipt fingerprint, measured on mainnet (rehearsal.test.ts), with room to spare. */
const MEMO_UNITS = 60_000

/** A final outcome, or null while there is none. Only a confirmed result counts: a processed one can still be on a fork that is dropped. */
function settled(status: { err: unknown; confirmationStatus?: string } | null): TxState | null {
  if (status?.confirmationStatus !== 'confirmed' && status?.confirmationStatus !== 'finalized') return null
  return status.err ? 'failed' : 'confirmed'
}

/** Why a swap transaction written by someone else must not be signed, or null if it may be. */
export function swapFault(tx: VersionedTransaction, payer: string): string | null {
  const { message } = tx
  if (message.staticAccountKeys[0]?.toBase58() !== payer) return 'the payout wallet is not the fee payer'
  if (message.header.numRequiredSignatures !== 1) return 'it needs another signer'
  for (const ix of message.compiledInstructions) {
    // A program is always a static key, never one from a lookup table.
    const program = message.staticAccountKeys[ix.programIdIndex]?.toBase58() ?? 'unknown'
    if (!SWAP_PROGRAMS.has(program)) return `it calls ${program}`
    const allowed = SWAP_INSTRUCTIONS.get(program)
    // The System Program counts its instructions in four bytes, the token programs in one.
    const code = program === SYSTEM && ix.data.length >= 4 ? Buffer.from(ix.data).readUInt32LE(0) : ix.data[0]
    if (allowed && !allowed.has(code)) return `it asks ${program} for instruction ${code}`
  }
  return null
}

async function json(res: Response): Promise<unknown> {
  // Only the host: the RPC URL holds the API key.
  if (!res.ok) throw new Error(`${new URL(res.url || 'https://rpc').host} answered ${res.status}`)
  return res.json()
}

/**
 * Plain JSON-RPC for the backfill. It needs transactions in the exact JSON
 * shape webhooks deliver, which web3.js would turn into its own classes.
 */
export class RawRpc {
  private id = 0
  /** Until when rows are fetched one by one, because the RPC refused the bulk call, and what it said. */
  private singleUntil = 0
  private bulkFault: string | null = null
  private bulkWorked = false
  /** One lot is fetched one by one at a time, however many are asked for at once. */
  private lane: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly url: string,
    /** Rows fetched at once when they are fetched one by one. */
    private readonly concurrency = 12,
  ) {}

  /** How transactions are being fetched, for the status page. `null` until the bulk call was tried. */
  get bulk(): { works: boolean | null; fault: string | null } {
    return { works: this.bulkFault ? false : this.bulkWorked || null, fault: this.bulkFault }
  }

  /** One call, tried again when the RPC is rate-limiting or briefly down. */
  private async call<T>(method: string, params: unknown[], timeoutMs = RPC_TIMEOUT_MS): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(this.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: ++this.id, method, params }),
        signal: AbortSignal.timeout(timeoutMs),
      })
      if ((res.status === 429 || res.status >= 500) && attempt < 4) {
        const asked = Number(res.headers.get('retry-after')) * 1000
        await sleep(Math.min(5_000, asked || 400 * 2 ** attempt))
        continue
      }
      const body = (await json(res)) as { result?: T; error?: { code?: number; message: string } }
      // -32016: this node is behind the slot we asked for. -32020: it doesn't know the row to list from yet.
      // Another node, or a moment, fixes either.
      if ((body.error?.code === -32016 || body.error?.code === -32020) && attempt < 12) {
        await sleep(500)
        continue
      }
      if (body.error) throw new Error(`${method}: ${body.error.message}`)
      return body.result as T
    }
  }

  /** SOL a wallet holds. */
  async balance(address: string): Promise<number> {
    return (await this.call<{ value: number }>('getBalance', [address, { commitment: 'confirmed' }])).value / 1e9
  }

  /** Solana's own clock on the node that answered: its slot, and that slot's time. */
  async tip() {
    const res = await this.call<{ context: { slot: number }; value: { data: [string, string] } | null }>('getAccountInfo', [
      SYSVAR_CLOCK_PUBKEY.toBase58(),
      { encoding: 'base64', commitment: 'confirmed' },
    ])
    if (!res.value) throw new Error('the Solana clock could not be read')
    // slot, epoch start, epoch, leader epoch, then the unix time: five 8-byte numbers.
    return { slot: res.context.slot, at: Number(Buffer.from(res.value.data[0], 'base64').readBigInt64LE(32)) * 1000 }
  }

  signatures(address: string, opts: { before?: string; until?: string; limit: number; minContextSlot?: number }) {
    return this.call<{ signature: string; err: unknown; slot: number; blockTime?: number | null; memo?: string | null }[]>('getSignaturesForAddress', [address, { ...opts, commitment: 'confirmed' }])
  }

  /**
   * Most pump.fun trades are version 1 transactions now, and an RPC refuses to
   * show one to a client that doesn't say it understands them. The parts the
   * parser reads are the same in every version so far.
   */
  async transaction(signature: string, commitment: 'confirmed' | 'finalized' = 'confirmed') {
    const tx = await this.call<RawTransaction | null>('getTransaction', [signature, { encoding: 'json', maxSupportedTransactionVersion: 1, commitment }])
    // Without its results it says nothing about balances: as good as not shown yet.
    return tx?.meta ? tx : null
  }

  /**
   * Listed rows of one address, many at a time.
   *
   * Helius's getTransactionsForAddress returns up to a thousand whole
   * transactions for the price of a hundred single ones, and is asked for the
   * slots the rows span. It only ever saves work: the rows decide what there is,
   * and any it leaves out are fetched one by one. So are all of them on an RPC
   * (or a plan) that doesn't have it, which is tried again a minute later.
   */
  async transactions(address: string, rows: readonly SignatureInfo[], stopAt: number): Promise<Fetched> {
    const found = await this.inBulk(address, rows)
    const left = rows.filter(r => !found.has(r.signature))
    if (left.length === 0) return { found, tried: rows.length }
    const run = this.lane.then(() => fetchEach(left, sig => this.transaction(sig), this.concurrency, stopAt))
    this.lane = run.catch(() => undefined)
    const rest = await run
    for (const [sig, tx] of rest.found) found.set(sig, tx)
    return { found, tried: rest.tried === left.length ? rows.length : rows.indexOf(left[rest.tried]) }
  }

  async supply(mint: string): Promise<number> {
    const res = await this.call<{ value: { amount: string; decimals: number } }>('getTokenSupply', [mint, { commitment: 'confirmed' }])
    return Number(res.value.amount) / 10 ** res.value.decimals
  }

  /** The first transactions that name an address, without walking back through all the later ones. */
  async oldest(address: string, limit: number): Promise<RawTransaction[]> {
    const res = await this.call<{ data: RawTransaction[] }>(
      'getTransactionsForAddress',
      [address, { transactionDetails: 'full', encoding: 'json', maxSupportedTransactionVersion: 1, commitment: 'confirmed', sortOrder: 'asc', limit, filters: { status: 'succeeded' } }],
      BULK_TIMEOUT_MS,
    )
    return res.data.filter(tx => tx.meta)
  }

  private async inBulk(address: string, rows: readonly SignatureInfo[]): Promise<Map<string, RawTransaction>> {
    const found = new Map<string, RawTransaction>()
    const slots = rows.map(r => r.slot)
    if (rows.length < BULK_FROM || Date.now() < this.singleUntil || !slots.every(s => s != null)) return found
    const wanted = new Set(rows.map(r => r.signature))
    const range = { gte: Math.min(...slots), lte: Math.max(...slots) }
    try {
      let paginationToken: string | null = null
      for (let page = 0; page < BULK_PAGES && found.size < wanted.size; page++) {
        const res: { data: RawTransaction[]; paginationToken?: string | null } = await this.call(
          'getTransactionsForAddress',
          [
            address,
            {
              transactionDetails: 'full',
              encoding: 'json',
              maxSupportedTransactionVersion: 1,
              commitment: 'confirmed',
              sortOrder: 'asc',
              limit: BULK_LIMIT,
              filters: { slot: range, status: 'succeeded' },
              ...(paginationToken && { paginationToken }),
            },
          ],
          BULK_TIMEOUT_MS,
        )
        for (const tx of res.data) {
          const sig = tx.transaction?.signatures?.[0]
          if (sig && tx.meta && wanted.has(sig)) found.set(sig, tx)
        }
        paginationToken = res.paginationToken ?? null
        if (!paginationToken) break
      }
      this.bulkWorked = true
      this.bulkFault = null
    } catch (err) {
      this.singleUntil = Date.now() + BULK_AGAIN_MS
      this.bulkFault = errorText(err)
    }
    return found
  }
}

/** From this many rows the bulk call, at ten credits a hundred, is no dearer than single ones. */
const BULK_FROM = 10
const BULK_LIMIT = 1000
/** Rows share their first and last slot with others, so a full lot can take a second page. More than this and something is off. */
const BULK_PAGES = 4
/** A thousand transactions are some ten megabytes. */
const BULK_TIMEOUT_MS = 30_000
const BULK_AGAIN_MS = 60_000
