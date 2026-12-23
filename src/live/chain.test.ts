import { createServer, type Server } from 'node:http'
import { receiptMemo } from '@/engine/receipt'
import { AddressLookupTableAccount, Keypair, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction } from '@solana/web3.js'
import { AuthorityType, createApproveInstruction, createCloseAccountInstruction, createSetAuthorityInstruction, createSyncNativeInstruction, getAssociatedTokenAddressSync, decodeBurnCheckedInstruction, TOKEN_2022_PROGRAM_ID } from '@solana/spl-token'
import bs58 from 'bs58'
import { PUMP_SDK } from '@pump-fun/pump-sdk'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RawRpc, SolanaChain, swapFault } from './chain'

/**
 * The chain client against a scripted RPC on localhost, for the answers that
 * decide whether money is sent twice or lost: lagging nodes, dropped
 * transactions, missing details and rate limits.
 */

type Handler = (params: unknown[], call: number) => unknown
let server: Server | null = null
const calls: Record<string, number> = {}

class RpcError {
  constructor(
    readonly code: number,
    readonly message: string,
  ) {}
}

async function rpc(handlers: Record<string, Handler>, http?: (n: number) => number): Promise<string> {
  for (const k of Object.keys(calls)) delete calls[k]
  let n = 0
  server = createServer((req, res) => {
    let body = ''
    req.on('data', c => (body += c))
    req.on('end', () => {
      const status = http?.(++n) ?? 200
      if (status !== 200) return res.writeHead(status).end('busy')
      const { id, method, params } = JSON.parse(body) as { id: number; method: string; params: unknown[] }
      calls[method] = (calls[method] ?? 0) + 1
      const out = method in handlers ? handlers[method](params, calls[method]) : new RpcError(-32601, `no ${method}`)
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(out instanceof RpcError ? { jsonrpc: '2.0', id, error: { code: out.code, message: out.message } } : { jsonrpc: '2.0', id, result: out }))
    })
  })
  await new Promise<void>(r => server!.listen(0, '127.0.0.1', r))
  return `http://127.0.0.1:${(server.address() as { port: number }).port}/v2/SECRETKEY?api-key=SECRET`
}

/** Drops open connections too: waiting for them to idle out takes seconds. */
const stop = () =>
  new Promise<void>(r => {
    if (!server) return r()
    server.close(() => r())
    server.closeAllConnections()
    server = null
  })
afterEach(stop)
afterEach(() => void vi.restoreAllMocks())

const key = Keypair.generate()
const chainAt = (rpcUrl: string) =>
  new SolanaChain({ rpcUrl, secretKey: bs58.encode(key.secretKey), mint: 'So11111111111111111111111111111111111111112', priorityMicroLamports: 1, jupiterUrl: 'http://127.0.0.1:1', jupiterKey: null })

const SIG = bs58.encode(new Uint8Array(64).fill(7))
const TX = { sig: SIG, raw: Buffer.from('tx').toString('base64'), lastValidBlockHeight: 1_000, sentAt: 0 }
const status = (confirmationStatus: string, err: unknown = null) => ({ slot: 5, confirmations: 1, err, confirmationStatus })
const statuses = (slot: number, value: unknown) => ({ context: { slot }, value: [value] })
const epoch = (blockHeight: number, absoluteSlot: number) => ({ epoch: 1, slotIndex: 1, slotsInEpoch: 432_000, absoluteSlot, blockHeight, transactionCount: 1 })

describe('send', () => {
  it('counts only a confirmed result: a processed failure may be on a fork that is dropped', async () => {
    const url = await rpc({
      getSignatureStatuses: (_, n) => statuses(10, n < 3 ? status('processed', { InstructionError: [0, 'x'] }) : status('confirmed')),
      sendTransaction: () => SIG,
      getEpochInfo: () => epoch(500, 9),
    })
    expect(await chainAt(url).send(TX, 5_000)).toBe('confirmed')
  })

  it('never takes an RPC refusing to send as the end: another instance may have sent the same bytes', async () => {
    const url = await rpc({
      getSignatureStatuses: () => statuses(10, null),
      sendTransaction: () => new RpcError(-32002, 'Transaction simulation failed: insufficient lamports'),
      getEpochInfo: () => epoch(500, 9),
    })
    expect(await chainAt(url).send(TX, 1_000)).toBe('pending')
    await stop()
    // Failing on chain is an end.
    const failed = await rpc({ getSignatureStatuses: () => statuses(10, status('confirmed', { InstructionError: [0, 'x'] })), sendTransaction: () => SIG, getEpochInfo: () => epoch(500, 9) })
    expect(await chainAt(failed).send(TX, 1_000)).toBe('failed')
  })

  it('expires only on a node that has passed its last block, never on one that lags', async () => {
    const lagging = await rpc({
      getSignatureStatuses: () => statuses(1_900, null),
      sendTransaction: () => SIG,
      getEpochInfo: () => epoch(1_001, 2_000),
    })
    expect(await chainAt(lagging).send(TX, 1_000)).toBe('pending')
    await stop()

    const early = await rpc({ getSignatureStatuses: () => statuses(3_000, null), sendTransaction: () => SIG, getEpochInfo: () => epoch(1_000, 2_000) })
    expect(await chainAt(early).send(TX, 1_000)).toBe('pending')
    await stop()

    const proven = await rpc({ getSignatureStatuses: () => statuses(2_000, null), sendTransaction: () => SIG, getEpochInfo: () => epoch(1_001, 2_000) })
    expect(await chainAt(proven).send(TX, 1_000)).toBe('expired')
    await stop()

    // It had landed all along; only the search through history finds it.
    const landed = await rpc({ getSignatureStatuses: (_, n) => statuses(2_000, n > 1 ? status('finalized') : null), sendTransaction: () => SIG, getEpochInfo: () => epoch(1_001, 2_000) })
    expect(await chainAt(landed).send(TX, 1_000)).toBe('confirmed')
  })
})

describe('a payout', () => {
  it('fits in one transaction with ten winners, the platform and the receipt', async () => {
    const url = await rpc({ getLatestBlockhash: () => ({ context: { slot: 1 }, value: { blockhash: Keypair.generate().publicKey.toBase58(), lastValidBlockHeight: 9 } }) })
    const transfers = Array.from({ length: 11 }, () => ({ to: Keypair.generate().publicKey.toBase58(), lamports: 90_000_000_000 }))
    const { raw } = await chainAt(url).buildPayout(transfers, receiptMemo(999_999, 'f'.repeat(64)))
    // The largest transaction Solana takes.
    expect(Buffer.from(raw, 'base64').length).toBeLessThanOrEqual(1_232)
  })
})

describe('reading the chain', () => {
  it('asks again when a node is behind what was already seen, instead of trusting its balance', async () => {
    const asked: unknown[] = []
    const url = await rpc({
      getBalance: (params, n) => {
        asked.push((params[1] as { minContextSlot?: number }).minContextSlot)
        if (n === 1) return { context: { slot: 100 }, value: 1e9 }
        return n < 4 ? new RpcError(-32016, 'Minimum context slot has not been reached') : { context: { slot: 101 }, value: 3e9 }
      },
    })
    const chain = chainAt(url)
    expect(await chain.walletSol()).toBe(1)
    expect(await chain.walletSol()).toBe(3)
    expect(asked).toEqual([undefined, 100, 100, 100])
  })

  it('tries a transaction out on a node that has seen the balance it is compared to', async () => {
    const asked: unknown[] = []
    const url = await rpc({
      getBalance: () => ({ context: { slot: 100 }, value: 1e9 }),
      getLatestBlockhash: () => ({ context: { slot: 100 }, value: { blockhash: Keypair.generate().publicKey.toBase58(), lastValidBlockHeight: 9 } }),
      simulateTransaction: (params, n) => {
        const { minContextSlot, replaceRecentBlockhash, sigVerify, commitment } = params[1] as Record<string, unknown>
        asked.push({ minContextSlot, replaceRecentBlockhash, sigVerify, commitment })
        if (n < 3) return new RpcError(-32016, 'Minimum context slot has not been reached')
        return { context: { slot: 101 }, value: { err: null, logs: [], unitsConsumed: 150, accounts: [{ lamports: 9e8, owner: SystemProgram.programId.toBase58(), data: ['', 'base64'], executable: false, rentEpoch: 0 }] } }
      },
    })
    const chain = chainAt(url)
    await chain.walletSol()
    const tx = await chain.buildPayout([{ to: Keypair.generate().publicKey.toBase58(), lamports: 1e8 }], 'memo')
    expect(await chain.rehearse(tx)).toMatchObject({ err: null, lamports: 9e8, plain: true })
    expect(asked).toEqual(Array(3).fill({ minContextSlot: 100, replaceRecentBlockhash: true, sigVerify: false, commitment: 'confirmed' }))
  })

  it('lists the token accounts a wallet holds tokens in, from a node that has seen its last trade', async () => {
    const [mint, a, b] = [new PublicKey('So11111111111111111111111111111111111111112'), Keypair.generate().publicKey, Keypair.generate().publicKey]
    const held = (amount: bigint) => {
      const data = Buffer.alloc(165)
      data.writeBigUInt64LE(amount, 64)
      return { account: { data: [data.toString('base64'), 'base64'], executable: false, lamports: 1, owner: SystemProgram.programId.toBase58(), rentEpoch: 0, space: 165 } }
    }
    const asked: unknown[] = []
    const url = await rpc({
      getAccountInfo: () => ({ context: { slot: 1 }, value: { data: { program: 'spl-token', parsed: { type: 'mint', info: { decimals: 6 } }, space: 82 }, executable: false, lamports: 1, owner: mint.toBase58(), rentEpoch: 0, space: 82 } }),
      getTokenAccountsByOwner: (params, n) => {
        asked.push((params[2] as { minContextSlot?: number }).minContextSlot)
        return n === 1 ? new RpcError(-32016, 'Minimum context slot has not been reached') : { context: { slot: 92 }, value: [{ pubkey: a.toBase58(), ...held(2_500_000_000_000n) }, { pubkey: b.toBase58(), ...held(0n) }] }
      },
    })
    const wallet = Keypair.generate().publicKey.toBase58()
    expect((await chainAt(url).tokenBalances([wallet], 90)).get(wallet)).toEqual({ amount: 2_500_000, accounts: [a.toBase58()], slot: 92 })
    expect(asked).toEqual([90, 90])
  })

  it('leaves out a wallet it cannot read, and still reads the others', async () => {
    const [good, bad] = [Keypair.generate(), Keypair.generate()].map(k => k.publicKey.toBase58())
    const url = await rpc({
      getAccountInfo: () => ({ context: { slot: 1 }, value: { data: { program: 'spl-token-2022', parsed: { type: 'mint', info: { decimals: 6 } }, space: 82 }, executable: false, lamports: 1, owner: TOKEN_2022_PROGRAM_ID.toBase58(), rentEpoch: 0, space: 82 } }),
      getTokenAccountsByOwner: params => (params[0] === bad ? new RpcError(-32000, 'the answer is too large') : { context: { slot: 92 }, value: [] }),
    })
    expect([...(await chainAt(url).tokenBalances([bad, good], 90)).keys()]).toEqual([good])
  })

  it('says a transaction it cannot see yet is unknown, not worth nothing', async () => {
    const url = await rpc({ getTransaction: () => null })
    expect(await chainAt(url).solReceived(SIG)).toBeNull()
  }, 10_000)

  it('throws when the coin’s creator cannot be read, and reads it again next time', async () => {
    const url = await rpc({ getAccountInfo: (_, n) => (n === 1 ? new RpcError(-32000, 'node is unhealthy') : { context: { slot: 1 }, value: null }) })
    const chain = chainAt(url)
    await expect(chain.coinCreator()).rejects.toThrow(/unhealthy/)
    expect(await chain.coinCreator()).toBeNull()
  })

  it('counts fees towards the pot only once there is enough to claim', async () => {
    const pending = (sol: number, graduated = false) => {
      const chain = chainAt('http://127.0.0.1:1')
      Object.assign(chain, { feeRoute: async () => ({ kind: 'shared', config: key.publicKey, shareBps: 10_000, graduated, curveFee: 0n }) })
      Object.assign((chain as unknown as { sdk: object }).sdk, { getCreatorVaultBalanceBothPrograms: async () => ({ toString: () => String(Math.round(sol * 1e9)) }) })
      return chain.feesWaiting().then(async both => (expect(await chain.pendingFeesSol()).toBe(both.claimable), both))
    }
    expect(await pending(0.0099)).toEqual({ claimable: 0, small: 0.0099 })
    expect(await pending(0.01)).toEqual({ claimable: 0.01, small: 0 })
    // After graduation the pool's own bucket isn't in the number, so a small one is still shown.
    expect(await pending(0.004, true)).toEqual({ claimable: 0.004, small: 0 })
  })

  it('finds the addresses that cannot be sent SOL', async () => {
    const [a, b, c] = [Keypair.generate(), Keypair.generate(), Keypair.generate()].map(k => k.publicKey.toBase58())
    const account = (executable: boolean) => ({ data: ['', 'base64'], executable, lamports: 1, owner: SystemProgram.programId.toBase58(), rentEpoch: 0, space: 0 })
    const url = await rpc({ getMultipleAccounts: () => ({ context: { slot: 1 }, value: [account(false), account(true), null] }) })
    expect([...(await chainAt(url).cannotReceive([a, b, c]))]).toEqual([b])
  })
})

describe('a listing’s burn share', () => {
  it('burns $WICK, never the listed coin, with a key that was never text', async () => {
    const [coin, wick, wallet] = [Keypair.generate(), Keypair.generate(), Keypair.generate()]
    const asked: string[] = []
    const row = (mint: Keypair, amount: string) => ({ accountIndex: 1, mint: mint.publicKey.toBase58(), owner: wallet.publicKey.toBase58(), uiTokenAmount: { amount, decimals: 6, uiAmount: null, uiAmountString: '' } })
    const url = await rpc({
      getAccountInfo: params => {
        asked.push(params[0] as string)
        return { context: { slot: 1 }, value: { data: { program: 'spl-token-2022', parsed: { type: 'mint', info: { decimals: 6 } }, space: 82 }, executable: false, lamports: 1, owner: TOKEN_2022_PROGRAM_ID.toBase58(), rentEpoch: 0, space: 82 } }
      },
      getTokenAccountBalance: () => ({ context: { slot: 1 }, value: { amount: '5000000', decimals: 6, uiAmount: 5, uiAmountString: '5' } }),
      getLatestBlockhash: () => ({ context: { slot: 1 }, value: { blockhash: Keypair.generate().publicKey.toBase58(), lastValidBlockHeight: 9 } }),
      getTransaction: () => ({
        slot: 5, blockTime: 1, version: 'legacy',
        transaction: { signatures: [SIG], message: { accountKeys: [wallet.publicKey.toBase58()], header: { numRequiredSignatures: 1, numReadonlySignedAccounts: 0, numReadonlyUnsignedAccounts: 0 }, instructions: [], recentBlockhash: SIG } },
        meta: { err: null, fee: 5_000, preBalances: [10], postBalances: [5], preTokenBalances: [row(coin, '0')], postTokenBalances: [row(coin, '7000000'), row(wick, '3000000')], logMessages: [], innerInstructions: [] },
      }),
    })
    const chain = new SolanaChain({ rpcUrl: url, secretKey: wallet, mint: coin.publicKey.toBase58(), burnMint: wick.publicKey.toBase58(), priorityMicroLamports: 1, jupiterUrl: 'http://127.0.0.1:1', jupiterKey: null })
    expect(chain.payer).toBe(wallet.publicKey.toBase58())
    expect(await chain.tokensReceived(SIG)).toBe(3)
    const { raw } = await chain.buildBurn(3)
    const message = TransactionMessage.decompile(VersionedTransaction.deserialize(Buffer.from(raw, 'base64')).message)
    const burn = decodeBurnCheckedInstruction(message.instructions.at(-1)!, TOKEN_2022_PROGRAM_ID)
    expect([burn.keys.mint.pubkey.toBase58(), burn.data.amount]).toEqual([wick.publicKey.toBase58(), 3_000_000n])
    expect(asked).toEqual([wick.publicKey.toBase58()])
  })
})

describe('fees released into another account of the payout wallet', () => {
  it('closes the ones worth closing, largest first, and leaves its usual account to the claim', async () => {
    const mint = new PublicKey('So11111111111111111111111111111111111111112')
    const usual = getAssociatedTokenAddressSync(mint, key.publicKey)
    const accounts = [usual, ...Array.from({ length: 8 }, () => Keypair.generate().publicKey)]
    const sol = [9, 0.1, 0.0001, 0.3, 0.2, 0.4, 0.5, 0.6, 0]
    const url = await rpc({
      getTokenAccountsByOwner: () => ({
        context: { slot: 1 },
        value: accounts.map((a, i) => {
          const data = Buffer.alloc(165)
          data.writeBigUInt64LE(BigInt(Math.round(sol[i] * 1e9)), 64)
          return { pubkey: a.toBase58(), account: { data: [data.toString('base64'), 'base64'], executable: false, lamports: 1, owner: TOKEN_2022_PROGRAM_ID.toBase58(), rentEpoch: 0, space: 165 } }
        }),
      }),
    })
    const ixs = await (chainAt(url) as unknown as { unwrapStray(claimTakesUsual: boolean): Promise<TransactionInstruction[]> }).unwrapStray(true)
    expect(ixs.map(ix => sol[accounts.findIndex(a => a.equals(ix.keys[0].pubkey))])).toEqual([0.6, 0.5, 0.4, 0.3, 0.2, 0.1])
    // The SOL goes to the payout wallet, and only it signs.
    expect(ixs.every(ix => ix.data[0] === 9 && ix.keys[1].pubkey.equals(key.publicKey) && ix.keys.filter(k => k.isSigner).every(k => k.pubkey.equals(key.publicKey)))).toBe(true)
  })

  it('closes small ones too: twenty of them add up', async () => {
    const data = Buffer.alloc(165)
    data.writeBigUInt64LE(9_000_000n, 64)
    const value = Array.from({ length: 20 }, () => ({ pubkey: Keypair.generate().publicKey, account: { data } }))
    const chain = chainAt('http://127.0.0.1:1') as unknown as { conn: object; unwrapStray(claimTakesUsual: boolean): Promise<TransactionInstruction[]> }
    Object.assign(chain.conn, { getTokenAccountsByOwner: async () => ({ context: { slot: 1 }, value }) })
    expect(await chain.unwrapStray(true)).toHaveLength(20)
  })

  /** What a creator-wallet claim does with `pending` SOL waiting, when a sweep and a plain collect would bring these. A string is a refusal. */
  const creatorClaim = async (pending: number, sweep: number | string, collect: number | string) => {
    const chain = chainAt('http://127.0.0.1:1')
    const step = (n: number) => new TransactionInstruction({ programId: Keypair.generate().publicKey, keys: [], data: Buffer.from([n]) })
    vi.spyOn(PUMP_SDK, 'sweepCreatorFeeInstruction').mockResolvedValue(step(1))
    Object.assign((chain as unknown as { sdk: object }).sdk, { collectCoinCreatorFeeInstructions: async () => [step(2)] })
    Object.assign(chain, {
      feeRoute: async () => ({ kind: 'creator', graduated: false }),
      pendingFeesSol: async () => pending,
      probe: async (ixs: TransactionInstruction[]) => {
        const got = ixs.length === 2 ? sweep : collect
        return typeof got === 'string' ? got : { ixs, units: 1, gain: got }
      },
      signProbed: async () => ({ sig: 'S', raw: '', lastValidBlockHeight: 1 }),
    })
    return chain.buildClaim()
  }

  it('says so when a creator’s collect goes through but the fees stay on the curve', async () => {
    await expect(creatorClaim(0.5, 'simulation failed: refused', 0)).rejects.toThrow('0.5000 SOL of fees could not be claimed: simulation failed: refused')
    expect(await creatorClaim(0.5, 0.5, 0)).toEqual({ sig: 'S', raw: '', lastValidBlockHeight: 1 })
    // Under 0.01 SOL a claim waits for more; just under a fault's size, a claim that brings nothing isn't one.
    expect(await creatorClaim(0.0099, 0.0099, 0)).toBeNull()
    expect(await creatorClaim(0.0101, 0.0101, 0)).not.toBeNull()
    expect(await creatorClaim(0.019, 'refused', 0)).toBeNull()
  })

  /** A claim on the fee-split route naming `size` accounts and bringing `fees`, with stray accounts of 0.1 SOL each. `pending` is only an estimate. */
  const claim = async (o: { size: number; fees: number; pending?: number; strays?: number; list?: () => unknown; refuse?: (closes: number, claims: number) => boolean }) => {
    const chain = chainAt('http://127.0.0.1:1')
    const strays = Array.from({ length: o.strays ?? 5 }, () => Keypair.generate().publicKey)
    const data = Buffer.alloc(165)
    data.writeBigUInt64LE(100_000_000n, 64)
    const count = (tx: VersionedTransaction) => {
      const closes = tx.message.compiledInstructions.filter(ix => ix.data.length === 1 && ix.data[0] === 9).length
      return [closes, tx.message.compiledInstructions.filter(ix => ix.data.length === 3).length]
    }
    let tried = 0
    const inner = chain as unknown as { conn: object; sdk: object }
    Object.assign(chain, { feeRoute: async () => ({ kind: 'shared', graduated: true }), pendingFeesSol: async () => o.pending ?? 0, walletSol: async () => 1 })
    Object.assign(inner.sdk, {
      buildDistributeCreatorFeesInstructions: async () => ({
        instructions: [new TransactionInstruction({ programId: Keypair.generate().publicKey, keys: Array.from({ length: o.size }, () => ({ pubkey: Keypair.generate().publicKey, isSigner: false, isWritable: true })), data: Buffer.from([1, 2, 3]) })],
      }),
    })
    Object.assign(inner.conn, {
      getTokenAccountsByOwner: async () => o.list?.() ?? { context: { slot: 1 }, value: strays.map(pubkey => ({ pubkey, account: { data } })) },
      getLatestBlockhash: async () => ({ blockhash: Keypair.generate().publicKey.toBase58(), lastValidBlockHeight: 1 }),
      simulateTransaction: async (tx: VersionedTransaction) => {
        tried++
        if (tx.serialize().length > 1232) throw new Error('VersionedTransaction too large')
        const [closes, claims] = count(tx)
        return { value: { err: o.refuse?.(closes, claims) ? 'refused' : null, unitsConsumed: 1, accounts: [{ lamports: 1e9 * (1 + claims * o.fees + closes * 0.1), owner: SystemProgram.programId.toBase58(), data: ['', 'base64'] }] } }
      },
    })
    const tx = await chain.buildClaim()
    const [closes, claims] = tx ? count(VersionedTransaction.deserialize(Buffer.from(tx.raw, 'base64'))) : [0, 0]
    return { closes, claims, tried, ...(tx?.fault && { fault: tx.fault }) }
  }

  it('closes them in the claim itself when they fit', async () => {
    expect(await claim({ size: 5, fees: 1 })).toEqual({ closes: 5, claims: 1, tried: 1 })
    // As many as fit, if there are more.
    const { closes, claims, tried } = await claim({ size: 5, fees: 1, strays: 60 })
    expect({ claims, tried }).toEqual({ claims: 1, tried: 1 })
    expect(closes).toBeGreaterThan(15)
  })

  it('takes what really brings more when they don’t fit together, whatever the estimate says', async () => {
    for (const pending of [0, 1]) {
      expect(await claim({ size: 30, fees: 1, pending })).toMatchObject({ closes: 0, claims: 1 })
      expect(await claim({ size: 30, fees: 0.1, pending })).toMatchObject({ closes: 5, claims: 0 })
    }
  })

  it('claims all the same when one of them fails, or the RPC won’t list them', async () => {
    expect(await claim({ size: 5, fees: 0.1, refuse: closes => closes > 0 })).toMatchObject({ closes: 0, claims: 1 })
    const list = () => {
      throw new Error('too many accounts')
    }
    expect(await claim({ size: 5, fees: 1, list })).toEqual({ closes: 0, claims: 1, tried: 1 })
  })

  it('closes them alone when there is nothing else to claim, and says why when nothing works', async () => {
    expect(await claim({ size: 5, fees: 1, refuse: (_, claims) => claims > 0 })).toEqual({ closes: 5, claims: 0, tried: 3 })
    // With fees waiting, the claim still counts as broken.
    expect(await claim({ size: 5, fees: 1, pending: 1, refuse: (_, claims) => claims > 0 })).toMatchObject({ closes: 5, claims: 0, fault: expect.stringContaining('1.0000 SOL of fees could not be claimed') })
    await expect(claim({ size: 5, fees: 1, pending: 1, refuse: () => true })).rejects.toThrow('1.0000 SOL of fees could not be claimed')
    expect(await claim({ size: 5, fees: 0, strays: 0 })).toEqual({ closes: 0, claims: 0, tried: 1 })
  })
})

describe('RawRpc', () => {
  it('waits for a node that knows the row to list from, and never takes a transaction without its results', async () => {
    const url = await rpc({
      getSignaturesForAddress: (_, n) => (n < 3 ? new RpcError(-32020, 'Transaction history is not available') : []),
      getTransaction: () => ({ slot: 1, transaction: { signatures: ['x'], message: {} }, meta: null }),
    })
    expect(await new RawRpc(url).signatures('a', { before: 'x', limit: 1 })).toEqual([])
    expect(await new RawRpc(url).transaction('x')).toBeNull()
  })

  it('waits out rate limits, and a node that is behind the slot it needs', async () => {
    const url = await rpc({ getSignaturesForAddress: (_, n) => (n === 1 ? new RpcError(-32016, 'Minimum context slot has not been reached') : [{ signature: 's', err: null, slot: 1 }]) }, n => (n === 1 ? 429 : 200))
    expect(await new RawRpc(url).signatures('M', { limit: 1, minContextSlot: 9 })).toHaveLength(1)
  })

  it('never puts the RPC key in an error', async () => {
    const url = await rpc({}, () => 403)
    const err = await new RawRpc(url).transaction('s').catch(e => e as Error)
    expect(String(err)).toMatch(/127\.0\.0\.1:\d+ answered 403/)
    expect(String(err)).not.toMatch(/SECRET/)
  })

  const row = (i: number, err: unknown = null) => ({ signature: `s${i}`, err, slot: 100 + Math.floor(i / 10), blockTime: 1 })
  const full = (i: number) => ({ slot: 100 + Math.floor(i / 10), transactionIndex: i, blockTime: 1, meta: { err: null }, transaction: { signatures: [`s${i}`], message: { accountKeys: [] } } })
  const soon = () => Date.now() + 5_000

  it('fetches a lot of rows in one call, a page at a time, and only what that leaves out one by one', async () => {
    const asked: { filters: unknown; paginationToken?: string }[] = []
    const url = await rpc({
      getTransactionsForAddress: ([address, o]) => {
        expect(address).toBe('MINT')
        asked.push(o as (typeof asked)[number])
        // Row 7 isn't indexed yet, and slot 100 also holds a transaction nobody asked for.
        return asked.length === 1 ? { data: [full(99), ...Array.from({ length: 15 }, (_, i) => full(i)).filter((_, i) => i !== 7)], paginationToken: '101:14' } : { data: Array.from({ length: 15 }, (_, i) => full(i + 15)), paginationToken: null }
      },
      getTransaction: ([sig]) => full(Number(String(sig).slice(1))),
    })
    const rows = Array.from({ length: 30 }, (_, i) => row(29 - i))
    const client = new RawRpc(url)
    const { found, tried } = await client.transactions('MINT', rows, soon())
    expect(tried).toBe(30)
    expect([...found.keys()].sort()).toEqual(rows.map(r => r.signature).sort())
    expect(calls).toMatchObject({ getTransactionsForAddress: 2, getTransaction: 1 })
    expect(asked).toEqual([expect.objectContaining({ filters: { slot: { gte: 100, lte: 102 }, status: 'succeeded' }, maxSupportedTransactionVersion: 1 }), expect.objectContaining({ paginationToken: '101:14' })])
    expect(client.bulk).toEqual({ works: true, fault: null })
    // A handful is cheaper one by one.
    await client.transactions('MINT', rows.slice(0, 5), soon())
    expect(calls).toMatchObject({ getTransactionsForAddress: 2, getTransaction: 6 })
  })

  it('fetches one by one on a plan without the bulk call, says so, and leaves what there was no time for', async () => {
    const url = await rpc({ getTransaction: ([sig]) => (sig === 's3' ? null : full(Number(String(sig).slice(1)))) })
    const client = new RawRpc(url, 4)
    const rows = Array.from({ length: 12 }, (_, i) => row(i))
    const { found, tried } = await client.transactions('MINT', rows, soon())
    expect([tried, found.size, found.has('s3')]).toEqual([12, 11, false])
    expect(client.bulk).toEqual({ works: false, fault: expect.stringContaining('no getTransactionsForAddress') })
    // It isn't asked again straight away.
    await client.transactions('MINT', rows, soon())
    expect(calls).toMatchObject({ getTransactionsForAddress: 1, getTransaction: 24 })
    expect(await client.transactions('MINT', rows, Date.now() - 1)).toEqual({ found: new Map(), tried: 0 })
  })

  it('reads Solana’s own clock', async () => {
    const data = Buffer.alloc(40)
    data.writeBigUInt64LE(77n, 0)
    data.writeBigInt64LE(1_800_000_123n, 32)
    const url = await rpc({ getAccountInfo: () => ({ context: { slot: 77 }, value: { data: [data.toString('base64'), 'base64'] } }) })
    expect(await new RawRpc(url).tip()).toEqual({ slot: 77, at: 1_800_000_123_000 })
  })
})

describe('swapFault', () => {
  const JUP = new PublicKey('JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4')
  const build = (payer: PublicKey, ixs: TransactionInstruction[], tables: AddressLookupTableAccount[] = []) =>
    new VersionedTransaction(new TransactionMessage({ payerKey: payer, recentBlockhash: PublicKey.default.toBase58(), instructions: ixs }).compileToV0Message(tables))
  const swap = new TransactionInstruction({ programId: JUP, keys: [{ pubkey: key.publicKey, isSigner: true, isWritable: true }], data: Buffer.from([1]) })
  const other = Keypair.generate().publicKey

  it('accepts a swap our wallet pays for, and refuses anything else', () => {
    const me = key.publicKey.toBase58()
    expect(swapFault(build(key.publicKey, [swap]), me)).toBeNull()
    expect(swapFault(build(other, [swap]), me)).toMatch(/not the fee payer/)
    expect(swapFault(build(key.publicKey, [swap, new TransactionInstruction({ programId: JUP, keys: [{ pubkey: other, isSigner: true, isWritable: false }], data: Buffer.alloc(0) })]), me)).toMatch(/another signer/)
    expect(swapFault(build(key.publicKey, [swap, new TransactionInstruction({ programId: other, keys: [], data: Buffer.alloc(0) })]), me)).toBe(`it calls ${other.toBase58()}`)
  })

  it('accepts wrapping and unwrapping the SOL, never handing over an account', () => {
    const me = key.publicKey.toBase58()
    const fault = (...ixs: TransactionInstruction[]) => swapFault(build(key.publicKey, [swap, ...ixs]), me)
    const account = Keypair.generate().publicKey
    expect(fault(SystemProgram.transfer({ fromPubkey: key.publicKey, toPubkey: account, lamports: 5 }), createSyncNativeInstruction(account), createCloseAccountInstruction(account, key.publicKey, key.publicKey))).toBeNull()
    expect(fault(SystemProgram.assign({ accountPubkey: key.publicKey, programId: other }))).toMatch(/instruction 1$/)
    expect(fault(createApproveInstruction(account, other, key.publicKey, 5))).toMatch(/instruction 4$/)
    expect(fault(createSetAuthorityInstruction(account, key.publicKey, AuthorityType.AccountOwner, other, [], TOKEN_2022_PROGRAM_ID))).toMatch(/instruction 6$/)
    expect(fault(new TransactionInstruction({ programId: SystemProgram.programId, keys: [], data: Buffer.alloc(0) }))).toMatch(/instruction/)
  })
})
