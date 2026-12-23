import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, createBurnInstruction, createTransferCheckedInstruction } from '@solana/spl-token'
import { ComputeBudgetProgram, PublicKey, SystemProgram, Transaction } from '@solana/web3.js'
import { describe, expect, it, vi } from 'vitest'
import { LISTING_BURN_WICK } from '@/engine/listing'
import { signatureIn } from './address'
import { BurnReader, burnTransaction, readBurn, type BurnParts } from './burn-check'
import { WICK, burnIx, landed, memo } from './listings-testing'
import { newSig, newWallet } from './testing'

/** Which transactions count as burning $WICK for a coin. Built with Solana's own instruction code, read back as an RPC shows them. */

const COIN = newWallet()
const read = (...args: Parameters<typeof landed>) => readBurn(landed(...args), WICK, 6, COIN)

describe('a burn', () => {
  it.each([
    ['Token-2022', TOKEN_2022_PROGRAM_ID],
    ['the older token program', TOKEN_PROGRAM_ID],
  ])('counts on %s, and says who burned how much', (_, program) => {
    const by = newWallet()
    const sig = newSig()
    expect(read([burnIx(10_000, { by, program }), memo(COIN)], { sig })).toMatchObject({ burn: { signature: sig, mint: COIN, amount: 10_000, by }, problem: null })
  })

  it('counts when it is made without the check, in parts, or by another program', () => {
    const plain = createBurnInstruction(new PublicKey(newWallet()), new PublicKey(WICK), new PublicKey(newWallet()), 10_000_000_000n, [], TOKEN_2022_PROGRAM_ID)
    expect(read([plain, memo(COIN)]).burn?.amount).toBe(10_000)
    expect(read([burnIx(6_000), memo(COIN), burnIx(4_000)]).burn?.amount).toBe(10_000)
    expect(read([burnIx(12_345.5), memo(COIN)], { inner: true }).burn?.amount).toBe(12_345.5)
    expect(read([burnIx(10_000), memo(`listing https://pump.fun/coin/${COIN} on Wicked`)]).burn).not.toBeNull()
  })

  it.each([
    ['too little', [burnIx(9_999.999999), memo(COIN)], /burned 9,999.999999 \$WICK. It takes 10,000/],
    ['another token', [burnIx(10_000, { mint: newWallet() }), memo(COIN)], /doesn’t burn any \$WICK/],
    ['nothing at all', [memo(COIN)], /doesn’t burn any/],
    ['a transfer to an “incinerator”', [createTransferCheckedInstruction(new PublicKey(newWallet()), new PublicKey(WICK), new PublicKey('1nc1nerator11111111111111111111111111111111'), new PublicKey(newWallet()), 10_000_000_000n, 6, [], TOKEN_2022_PROGRAM_ID), memo(COIN)], /incinerator, is not a burn/],
    ['no memo', [burnIx(10_000)], /no memo/],
    ['a memo without an address', [burnIx(10_000), memo('list my coin please')], /no memo with a coin’s address/],
    ['another coin’s memo', [burnIx(10_000), memo('So11111111111111111111111111111111111111112')], /another coin: its memo names So1111/],
    ['a memo for two coins', [burnIx(10_000), memo(`${COIN} ${newWallet()}`)], /more than one address/],
    ['two memos for two coins', [burnIx(10_000), memo(COIN), memo(newWallet())], /more than one address/],
  ])('is refused with a plain reason: %s', (_, ixs, why) => {
    const got = read(ixs)
    expect(got.burn).toBeNull()
    expect(got.problem).toMatch(why)
  })

  it('is refused when the transaction failed, whatever it says it did', () => {
    expect(read([burnIx(10_000), memo(COIN)], { err: { InstructionError: [0, 'Custom'] } }).problem).toMatch(/failed/)
  })

  it('is refused when the tokens had been given up already: anybody can burn those', () => {
    for (const owner of ['1nc1nerator11111111111111111111111111111111', '11111111111111111111111111111111', newWallet()]) {
      const tx = landed([burnIx(10_000), memo(COIN)])
      tx.meta!.preTokenBalances = [{ accountIndex: 0, mint: WICK, owner, uiTokenAmount: { amount: '10000000000', decimals: 6 } }]
      const got = readBurn(tx, WICK, 6, COIN)
      if (owner.includes('1111111111')) expect(got.problem).toMatch(/belongs to nobody/)
      else expect(got.burn).not.toBeNull()
    }
  })

  it('is read in no time however much junk is packed around it', () => {
    const junk = 'z'.repeat(13_980)
    const tx = landed([burnIx(10_000), memo(COIN)])
    const [token, note] = tx.transaction.message.instructions!
    tx.meta!.innerInstructions = [{ index: 0, instructions: Array.from({ length: 60 }, (_, i) => ({ ...(i % 2 ? token : note), data: junk })) }]
    const from = performance.now()
    expect(readBurn(tx, WICK, 6, COIN).burn?.amount).toBe(10_000)
    expect(performance.now() - from).toBeLessThan(3_000)
  })

  it('isn’t faked by a program that isn’t the token program', () => {
    const fake = burnIx(10_000)
    fake.programId = SystemProgram.programId
    expect(read([fake, memo(COIN)]).burn).toBeNull()
  })
})

describe('the transaction a wallet is asked to sign', () => {
  const parts = (over: Partial<BurnParts> = {}): BurnParts => ({
    from: new PublicKey(newWallet()), wick: new PublicKey(WICK), programId: TOKEN_2022_PROGRAM_ID, decimals: 6, coin: COIN, tag: new PublicKey(newWallet()), blockhash: newWallet(),
    accounts: [{ address: new PublicKey(newWallet()), amount: 50_000_000_000n }], ...over,
  })
  const again = (tx: Transaction) => Transaction.from(tx.serialize({ requireAllSignatures: false, verifySignatures: false }))

  it('burns exactly the amount, names the coin and the payout wallet, and does nothing else', () => {
    const p = parts()
    const tx = again(burnTransaction(p)!)
    expect(tx.instructions.map(i => i.programId.toBase58())).toEqual([TOKEN_2022_PROGRAM_ID.toBase58(), 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'])
    expect(readBurn(landed(tx.instructions), WICK, 6, COIN).burn).toMatchObject({ amount: LISTING_BURN_WICK, by: p.from.toBase58() })
    // Only the wallet itself signs, and the payout wallet can't be changed by it.
    expect(tx.signatures.map(s => s.publicKey.toBase58())).toEqual([p.from.toBase58()])
    expect(tx.instructions[0].keys.find(k => k.pubkey.equals(p.tag))).toMatchObject({ isSigner: false, isWritable: false })
  })

  it('draws on several accounts when one isn’t enough, and is not made when all of them aren’t', () => {
    const accounts = [3_000, 6_000, 0, 2_500].map(n => ({ address: new PublicKey(newWallet()), amount: BigInt(n) * 1_000_000n }))
    const tx = again(burnTransaction(parts({ accounts }))!)
    expect(tx.instructions).toHaveLength(4)
    expect(readBurn(landed(tx.instructions), WICK, 6, COIN).burn?.amount).toBe(10_000)
    expect(burnTransaction(parts({ accounts: accounts.slice(0, 1) }))).toBeNull()
    expect(burnTransaction(parts({ accounts: [] }))).toBeNull()
  })

  it('still counts after a wallet adds its own priority fee', () => {
    const tx = burnTransaction(parts())!
    expect(readBurn(landed([ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 9 }), ...tx.instructions]), WICK, 6, COIN).burn).not.toBeNull()
  })
})

describe('looking for a coin’s burn', () => {
  it('goes by the memo, over as many transactions as one call lists, so cheap ones can’t bury it', async () => {
    const rows = [
      ...Array.from({ length: 400 }, () => ({ signature: newSig(), err: { InstructionError: [0, 'Custom'] }, slot: 9, memo: `[44] ${COIN}` })),
      ...Array.from({ length: 400 }, () => ({ signature: newSig(), err: null, slot: 8, memo: null })),
      { signature: 'the burn', err: null, slot: 7, memo: `[44] ${COIN}` },
      { signature: 'another coin’s', err: null, slot: 6, memo: `[44] ${newWallet()}` },
    ]
    const asked: { method: string; params: [string, { limit: number }] }[] = []
    vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
      asked.push(JSON.parse(String(init.body)))
      return Response.json({ jsonrpc: '2.0', id: 1, result: rows })
    })
    try {
      expect(await new BurnReader('http://127.0.0.1:1', WICK).naming('WALLET', COIN)).toEqual(['the burn'])
      expect(asked).toHaveLength(1)
      expect(asked[0]).toMatchObject({ method: 'getSignaturesForAddress', params: ['WALLET', { limit: 1_000 }] })
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('what somebody pastes', () => {
  it('is a transaction when it holds a signature, alone or in a link', () => {
    const sig = newSig()
    for (const text of [sig, ` ${sig}\n`, `https://solscan.io/tx/${sig}`, `https://explorer.solana.com/tx/${sig}?cluster=mainnet-beta`]) expect(signatureIn(text)).toBe(sig)
    for (const text of ['', 'hello', newWallet(), `https://solscan.io/account/${newWallet()}`, 'x'.repeat(100_000), `${sig}abcdefg`]) expect(signatureIn(text)).toBeNull()
  })
})
