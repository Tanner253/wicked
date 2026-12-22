import { describe, expect, it } from 'vitest'
import bs58 from 'bs58'
import { DEFAULT_RULES } from '@/engine/rules'
import { receiptMemo, type Receipt } from '@/engine/receipt'
import type { Holder } from '@/engine/types'
import { foldWallet } from './fold'
import { parseTransaction, signatureOf, type RawTransaction } from './parse'
import { TOKEN_2022_PROGRAM, tokenAccount } from './pda'
import { MAX_READ, PAGE, matchHolder, proveOnChain, type ChainReader, type Proof } from './proof'
import { curveEvent, fakeTx, newWallet } from './testing'

const MINT = '4BBnPCMP5Jd76sUreNEEQVCRq1VtseX3YVKXfoJTpump'
const PAYER = newWallet()
const END = 1_800_000_000_000
const MEMO = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'
const SHA = 'ab'.repeat(32)

let slot = 1
const trade = (wallet: string, isBuy: boolean, tokens: number, sol: number, at: number, pre: number): RawTransaction => {
  const [raw, had] = [BigInt(Math.round(tokens * 1e6)), BigInt(Math.round(pre * 1e6))]
  return fakeTx({ slot: ++slot, at, mint: MINT, curve: [curveEvent({ mint: MINT, user: wallet, isBuy, sol: BigInt(Math.round(sol * 1e9)), tokens: raw, ts: at / 1000 })], balances: [{ owner: wallet, pre: had, post: isBuy ? had + raw : had - raw }] })
}
const send = (from: string, to: string, tokens: number, at: number, pre: number): RawTransaction =>
  fakeTx({ slot: ++slot, at, mint: MINT, balances: [{ owner: from, pre: BigInt(pre * 1e6), post: BigInt((pre - tokens) * 1e6) }, { owner: to, pre: 0n, post: BigInt(tokens * 1e6) }] })

/** What the site would have on record for a wallet with these transactions. */
const holderOf = (wallet: string, txs: RawTransaction[]): Holder => foldWallet(wallet, txs.flatMap(t => parseTransaction(t, MINT)))

function world() {
  const [a, b, seller] = [newWallet(), newWallet(), newWallet()]
  const txs = new Map<string, RawTransaction[]>([
    [a, [trade(a, true, 1e6, 0.5, END - 3e6, 0), trade(a, true, 5e5, 0.2, END - 2e6, 1e6)]],
    [b, [trade(b, true, 2e6, 0.9, END - 25e5, 0)]],
    [seller, [trade(seller, true, 1e6, 0.9, END - 3e6, 0), trade(seller, false, 1e5, 0.01, END - 1e6, 1e6)]],
  ])
  const receipt: Receipt = {
    v: 1, token: MINT, round: 9, endsAt: END, rules: DEFAULT_RULES, pot: 1, minPot: 0.01, price: 1e-7, prices: [], judged: 3, eligible: 2,
    line: [a, b].map(w => holderOf(w, txs.get(w)!)), passedOver: [holderOf(seller, txs.get(seller)!)], passedOverCount: 1, dropped: [],
    winners: [{ wallet: a, sol: 0.1234567891 }, { wallet: b, sol: 0.05 }], split: { payout: 0, burn: 0, platform: 0, carry: 0 },
  }
  const keys = [PAYER, a, b, MEMO]
  const payout: RawTransaction = {
    slot: ++slot, blockTime: END / 1000 + 20,
    meta: { err: null, preBalances: [9e9, 1e9, 2e9, 1], postBalances: [8e9, 1e9 + 123_456_789, 2e9 + 5e7, 1], innerInstructions: [], preTokenBalances: [], postTokenBalances: [] },
    transaction: { signatures: ['payout'], message: { header: { numRequiredSignatures: 1 }, accountKeys: keys, instructions: [{ programIdIndex: 3, data: bs58.encode(new TextEncoder().encode(receiptMemo(9, SHA))) }] } },
  }
  const chain: ChainReader = {
    transaction: async sig => (sig === 'payout' ? payout : ([...txs.values()].flat().find(t => signatureOf(t) === sig) ?? null)),
    signatures: async account => {
      const owner = [...txs.keys()].find(w => tokenAccount(w, MINT, TOKEN_2022_PROGRAM) === account)
      return owner ? txs.get(owner)!.map(t => ({ signature: signatureOf(t)! })).reverse() : []
    },
  }
  const run = async (over: Partial<Parameters<typeof proveOnChain>[0]> = {}) => {
    const out: Proof[] = []
    await proveOnChain({ receipt, sha: SHA, sig: 'payout', payer: PAYER, chain, onProof: p => out.push(p), ...over })
    return Object.fromEntries(out.map(p => [p.wallet === a ? 'a' : p.wallet === b ? 'b' : p.wallet === seller ? 'seller' : p.id, p.ok]))
  }
  return { a, b, seller, txs, receipt, payout, chain, run }
}

describe('checking a round against the chain', () => {
  it('agrees with an honest receipt', async () => {
    expect(await world().run()).toEqual({ paid: true, memo: true, a: true, b: true, seller: true })
  })
  it('catches a payout that sent less, came from elsewhere, failed, or carries another receipt', async () => {
    const less = world()
    less.payout.meta!.postBalances![2] -= 10
    expect(await less.run()).toMatchObject({ paid: false, memo: true })
    expect(await world().run({ payer: newWallet() })).toMatchObject({ paid: false })
    const failed = world()
    failed.payout.meta!.err = { x: 1 }
    expect(await failed.run()).toMatchObject({ paid: false })
    expect(await world().run({ sha: 'cd'.repeat(32) })).toMatchObject({ paid: true, memo: false })
  })
  it('catches a receipt that hides a sale or a send, makes a loss bigger, or makes up a holder', async () => {
    const sale = world()
    sale.txs.get(sale.a)!.push(trade(sale.a, false, 1, 0.000001, END - 1e6, 15e5))
    expect(await sale.run()).toMatchObject({ a: false, b: true })
    const sent = world()
    sent.txs.get(sent.b)!.push(send(sent.b, newWallet(), 5, END - 1e6, 2e6))
    expect(await sent.run()).toMatchObject({ a: true, b: false })
    const padded = world()
    padded.receipt.line[0] = { ...padded.receipt.line[0], spent: padded.receipt.line[0].spent + 0.01 }
    expect(await padded.run()).toMatchObject({ a: false })
    const early = world()
    early.receipt.line[1] = { ...early.receipt.line[1], firstBuyAt: END - 9e6 }
    expect(await early.run()).toMatchObject({ b: false })
    const made = world()
    made.txs.set(made.a, [])
    expect(await made.run()).toMatchObject({ a: false })
    const framed = world()
    framed.txs.get(framed.seller)!.pop()
    expect(await framed.run()).toMatchObject({ a: true, seller: false })
  })
  it('says it does not know, never that it is fine, when the node shows too little', async () => {
    const w = world()
    const unread = { paid: null, a: null, b: null, seller: null }
    expect(await w.run({ chain: { transaction: async () => null, signatures: w.chain.signatures } })).toEqual(unread)
    expect(await w.run({ chain: { transaction: () => Promise.reject(new Error('down')), signatures: () => Promise.reject(new Error('down')) } })).toEqual(unread)
    for (const n of [PAGE, MAX_READ + 1]) {
      const rows = Array.from({ length: n }, (_, i) => ({ signature: `s${i}` }))
      expect(await w.run({ chain: { transaction: w.chain.transaction, signatures: async () => rows } })).toMatchObject({ paid: true, a: null })
    }
  })
  it('allows for a buy between 0:00 and the moment the round was worked out, and ignores what came later', () => {
    const w = newWallet()
    const txs = [trade(w, true, 1e6, 0.5, END - 3e6, 0), trade(w, true, 1e5, 0.01, END + 5e3, 1e6), trade(w, false, 1e6, 0.1, END + 9e5, 11e5)]
    const events = txs.flatMap(t => parseTransaction(t, MINT))
    expect(matchHolder(holderOf(w, txs.slice(0, 1)), events, END)).toBe(true)
    expect(matchHolder(holderOf(w, txs.slice(0, 2)), events, END)).toBe(true)
    // Known at 0:00, so a receipt without it is wrong.
    expect(matchHolder(holderOf(w, txs.slice(0, 1)), events, END + 6e3)).toBe(false)
  })
})
