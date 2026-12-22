import { PublicKey } from '@solana/web3.js'
import { describe, expect, it } from 'vitest'
import fixtures from '@/engine/pump/__fixtures__/events.json'
import { PUMP_PROGRAM, WSOL_MINT } from '@/engine/pump/events'
import realTransactions from './__fixtures__/transactions.json'
import { foldWallet } from './fold'
import { ingest } from './ingest'
import { officialPool, parseTransaction, type RawTransaction } from './parse'
import { MemoryStore } from './store'
import { ammEvent, curveEvent, fakeTx, newWallet as wallet } from './testing'

const REAL_MINT = '4BBnPCMP5Jd76sUreNEEQVCRq1VtseX3YVKXfoJTpump'
const REAL_SELLER = 'B16FRd1YUE6Ktfxej2vxauKVnTpYjGNoSkRfjdMntaap'
const curvePda = (mint: string) =>
  PublicKey.findProgramAddressSync([Buffer.from('bonding-curve'), new PublicKey(mint).toBytes()], new PublicKey(PUMP_PROGRAM))[0].toBase58()

describe('parseTransaction', () => {
  it('reads a real mainnet curve sale and leaves the bonding curve out', () => {
    const sold = 4_812_650_913_285n
    const events = parseTransaction(
      fakeTx({
        sig: fixtures.curveTrade.signature,
        mint: REAL_MINT,
        curve: [fixtures.curveTrade.data],
        balances: [
          { owner: REAL_SELLER, pre: sold + 1_000_000n, post: 1_000_000n },
          { owner: curvePda(REAL_MINT), pre: 10n ** 14n, post: 10n ** 14n + sold },
        ],
      }),
      REAL_MINT,
    )
    expect(events).toEqual([
      expect.objectContaining({ wallet: REAL_SELLER, kind: 'sell', tokens: 4_812_650.913285, sol: 0.171255251, venue: 'curve', pre: 4_812_651.913285, post: 1 }),
    ])
  })

  it('turns a send between wallets into out and in', () => {
    const [a, b] = [wallet(), wallet()]
    const events = parseTransaction(
      fakeTx({ mint: REAL_MINT, balances: [{ owner: a, pre: 100_000_000n, post: 40_000_000n }, { owner: b, pre: 0n, post: 60_000_000n }] }),
      REAL_MINT,
    )
    expect(events.map(e => [e.wallet, e.kind, e.tokens, e.post])).toEqual(
      // The parser orders wallets by code point, as Array.prototype.sort does.
      [[a, 'out', 60, 40], [b, 'in', 60, 60]].sort((x, y) => (String(x[0]) < String(y[0]) ? -1 : 1)),
    )
  })

  it('counts a buy delivered to someone else as a buy and a send', () => {
    const [buyer, friend] = [wallet(), wallet()]
    const events = parseTransaction(
      fakeTx({
        mint: REAL_MINT,
        curve: [curveEvent({ mint: REAL_MINT, user: buyer, isBuy: true, sol: 500_000_000n, tokens: 9_000_000_000n, ts: 1 })],
        balances: [{ owner: buyer, pre: 0n, post: 0n }, { owner: friend, pre: 0n, post: 9_000_000_000n }],
      }),
      REAL_MINT,
    )
    const kinds = Object.fromEntries(events.map(e => [`${e.wallet === buyer ? 'buyer' : 'friend'}:${e.kind}`, e.tokens]))
    expect(kinds).toEqual({ 'buyer:buy': 9000, 'buyer:out': 9000, 'friend:in': 9000 })
  })

  it('reads a real version 1 transaction, which most trades now are', () => {
    const real = realTransactions.v1Buy as RawTransaction & { version: unknown }
    expect(real.version).toBe(1)
    expect(parseTransaction(real, 'F4y6wyJ4BYSj4qHL6qkRor6opCeMYw2uxbAp5SEDpump')).toEqual([
      expect.objectContaining({ wallet: 'fH6L7ZNFeCDrJjPf39u2Qwp8CWac1b4h9hGYJR6jQAY', kind: 'buy', tokens: 29_507_777.921758, post: 29_507_777.921758, venue: 'curve' }),
    ])
  })

  it('orders events by their transaction’s place in the block when the source gives it', () => {
    const [a, b] = [wallet(), wallet()]
    const at = (place: object) => ({ ...fakeTx({ mint: REAL_MINT, balances: [{ owner: a, pre: 5n, post: 0n }, { owner: b, pre: 0n, post: 5n }] }), ...place })
    expect(parseTransaction(at({ transactionIndex: 414 }), REAL_MINT).map(e => e.ix)).toEqual([414_000, 414_001])
    expect(parseTransaction(at({ indexWithinBlock: 100 }), REAL_MINT).map(e => e.ix)).toEqual([100_000, 100_001])
    expect(parseTransaction(at({}), REAL_MINT).map(e => [e.ix, e.id.split(':')[1]])).toEqual([[0, '0'], [1, '1']])
  })

  it('leaves a trader with nothing when a routing program kept the tokens', () => {
    const mint = 'CajDcXd6rbCCemwX1XXVHyG2UYypFtoFDFo7imahpump'
    for (const [real, trade, balancing] of [[realTransactions.routedBuy, 'buy', 'out'], [realTransactions.routedSell, 'sell', 'in']] as const) {
      const events = parseTransaction(real as RawTransaction, mint)
      expect(events.map(e => e.kind)).toEqual([trade, balancing])
      expect(events[0].tokens).toBe(events[1].tokens)
      expect(events[0].wallet).toBe(events[1].wallet)
      const holder = foldWallet(events[0].wallet, events)
      expect(holder.balance).toBe(0)
      // The price of the trade still counts, but the trader is out: they hold nothing.
      expect(holder.movedOut || holder.sold).toBe(true)
    }
  })

  it('does not call rounding on a trader’s own transaction a transfer', () => {
    const buyer = wallet()
    const events = parseTransaction(
      fakeTx({
        mint: REAL_MINT,
        curve: [curveEvent({ mint: REAL_MINT, user: buyer, isBuy: true, sol: 1n, tokens: 9_000_000_000n, ts: 1 })],
        balances: [{ owner: buyer, pre: 0n, post: 8_999_999_999n }],
      }),
      REAL_MINT,
    )
    expect(events.map(e => e.kind)).toEqual(['buy'])
  })

  it('counts trades on the coin’s official pool, whatever else the transaction does', () => {
    const [bot, friend] = [wallet(), wallet()]
    const pool = officialPool(REAL_MINT)
    const at = 1_797_756_744
    // A volume bot: buys a million, sells almost all of it back at the same price, and one unit is donated to the pool.
    const events = parseTransaction(
      fakeTx({
        mint: REAL_MINT,
        amm: [
          ammEvent({ pool, user: bot, isBuy: true, sol: 400_000_000n, tokens: 1_000_000_000_000n, ts: at }),
          ammEvent({ pool, user: bot, isBuy: false, sol: 399_600_000n, tokens: 999_000_000_000n, ts: at }),
        ],
        balances: [
          { owner: bot, pre: 0n, post: 1_000_000_000n },
          { owner: friend, pre: 5n, post: 4n },
          { owner: pool, pre: 10n ** 15n, post: 10n ** 15n - 1_000_000_000n + 1n },
          { owner: pool, mint: WSOL_MINT, pre: 10n ** 12n, post: 10n ** 12n + 400_000n },
        ],
      }),
      REAL_MINT,
    )
    expect(events.map(e => [e.wallet === bot ? 'bot' : 'friend', e.kind])).toEqual([['bot', 'buy'], ['bot', 'sell'], ['friend', 'out']])
    for (const e of events.slice(0, 2)) expect(e.sol / e.tokens).toBeCloseTo(4e-7, 12)
  })

  it('never counts a trade on a pool somebody else opened: those tokens are just received or sent', () => {
    const [cheat, own] = [wallet(), PublicKey.findProgramAddressSync([Buffer.from('mine')], new PublicKey(PUMP_PROGRAM))[0].toBase58()]
    const paid = fakeTx({
      mint: REAL_MINT,
      amm: [ammEvent({ pool: own, user: cheat, isBuy: true, sol: 100_000_000_000n, tokens: 1_000_000_000_000n, ts: 1 })],
      balances: [
        { owner: cheat, pre: 0n, post: 1_000_000_000_000n },
        { owner: own, pre: 10n ** 13n, post: 9n * 10n ** 12n },
        { owner: own, mint: WSOL_MINT, pre: 0n, post: 100_000_000_000n },
      ],
    })
    const events = parseTransaction(paid, REAL_MINT)
    expect(events).toEqual([expect.objectContaining({ wallet: cheat, kind: 'in', tokens: 1_000_000, sol: 0 })])
    expect(foldWallet(cheat, events)).toMatchObject({ bought: 0, spent: 0, balance: 1_000_000 })
  })

  it('ignores failed transactions and other tokens', () => {
    const a = wallet()
    const balances = [{ owner: a, pre: 5n, post: 0n }]
    expect(parseTransaction(fakeTx({ mint: REAL_MINT, balances, err: { InstructionError: [0, 'Custom'] } }), REAL_MINT)).toEqual([])
    expect(parseTransaction(fakeTx({ mint: REAL_MINT, balances }), 'So11111111111111111111111111111111111111112')).toEqual([])
  })
})

describe('foldWallet', () => {
  const base = { sig: 's', venue: 'curve' as const, pre: null, post: null }
  it('builds the same holder whatever order events arrive in', () => {
    const w = wallet()
    const events = [
      { ...base, id: 'a', slot: 1, ix: 0, at: 1000, wallet: w, kind: 'buy' as const, tokens: 100, sol: 1 },
      { ...base, id: 'b', slot: 2, ix: 0, at: 2000, wallet: w, kind: 'buy' as const, tokens: 100, sol: 3 },
      { ...base, id: 'c', slot: 3, ix: 0, at: 3000, wallet: w, kind: 'in' as const, tokens: 50, sol: 0, post: 250 },
    ]
    const h = foldWallet(w, events)
    expect(foldWallet(w, [...events].reverse())).toEqual(h)
    expect(h).toMatchObject({ balance: 250, bought: 200, spent: 4, firstBuyAt: 1000, sold: false, movedOut: false, gotTransfer: true })
    expect(h.buys).toEqual([{ at: 1000, sol: 1 }, { at: 2000, sol: 3 }])
  })

  it('ends on the right balance when one block holds several of the wallet’s transactions', () => {
    const w = wallet()
    const buy = (sig: string, pre: number, tokens: number) => ({ id: `${sig}:0`, sig, slot: 7, ix: 0, at: 1000, wallet: w, kind: 'buy' as const, tokens, sol: 1, venue: 'curve' as const, pre, post: pre + tokens })
    const bundle = [buy('a', 0, 100), buy('b', 100, 50), buy('c', 150, 25)]
    for (const order of [[0, 1, 2], [2, 1, 0], [1, 2, 0], [1, 0, 2], [0, 2, 1], [2, 0, 1]]) {
      expect(foldWallet(w, order.map(i => bundle[i])).balance).toBe(175)
    }
    // Bought and sold back in one block, around tokens it already held.
    const held = { ...buy('h', 0, 40), slot: 5 }
    const back = { ...buy('s', 140, 100), kind: 'sell' as const, post: 40 }
    for (const events of [[held, buy('d', 40, 100), back], [back, held, buy('d', 40, 100)]]) expect(foldWallet(w, events).balance).toBe(40)
  })

  it('adds up what each transaction changed: a speck sent to a second token account doesn’t empty the first', () => {
    const w = wallet()
    const bought = { ...base, id: 'a:0', sig: 'a', slot: 1, ix: 0, at: 1, wallet: w, kind: 'buy' as const, tokens: 2_500_000, sol: 2, pre: 0, post: 2_500_000 }
    // The transaction only touched the new, empty account, so that is all it shows.
    const speck = { ...base, id: 'b:0', sig: 'b', slot: 2, ix: 0, at: 2, wallet: w, kind: 'in' as const, tokens: 0.000001, sol: 0, venue: null, pre: 0, post: 0.000001 }
    expect(foldWallet(w, [bought, speck])).toMatchObject({ balance: 2_500_000.000001, bought: 2_500_000, spent: 2, movedOut: false })
  })

  it('marks a wallet out for good after any sale', () => {
    const w = wallet()
    const h = foldWallet(w, [
      { ...base, id: 'a', slot: 1, ix: 0, at: 1, wallet: w, kind: 'buy', tokens: 10, sol: 1 },
      { ...base, id: 'b', slot: 2, ix: 0, at: 2, wallet: w, kind: 'sell', tokens: 1, sol: 0.1 },
      { ...base, id: 'c', slot: 3, ix: 0, at: 3, wallet: w, kind: 'buy', tokens: 10, sol: 1 },
    ])
    expect(h).toMatchObject({ sold: true, balance: 19, gone: 1 })
  })

  it('remembers how much ever left the wallet, not what moved between its own accounts', () => {
    const w = wallet()
    const buy = { ...base, id: 'a', sig: 'a', slot: 1, ix: 0, at: 1, wallet: w, kind: 'buy' as const, tokens: 10_000, sol: 1 }
    const out = (id: string, tokens: number, own = false) => ({ ...base, id, sig: id, slot: 2, ix: 0, at: 2, wallet: w, kind: 'out' as const, tokens, sol: 0, ...(own ? { own: true as const } : {}) })
    expect(foldWallet(w, [buy]).gone).toBe(0)
    expect(foldWallet(w, [buy, out('b', 9_000, true)])).toMatchObject({ movedOut: true, gone: 0 })
    expect(foldWallet(w, [buy, out('b', 4_000), out('c', 500)])).toMatchObject({ movedOut: true, gone: 4_500 })
  })
})

describe('ingest', () => {
  it('never makes a program’s account a holder, though its trades still set the price', async () => {
    const store = new MemoryStore()
    const vault = PublicKey.findProgramAddressSync([Buffer.from('vault')], new PublicKey(PUMP_PROGRAM))[0].toBase58()
    const buy = fakeTx({
      mint: REAL_MINT,
      curve: [curveEvent({ mint: REAL_MINT, user: vault, isBuy: true, sol: 2_000_000_000n, tokens: 50_000_000_000n, ts: 1 })],
      balances: [{ owner: vault, pre: 0n, post: 50_000_000_000n }],
    })
    expect(await ingest(store, [buy], REAL_MINT, 1_800_000_000_000)).toMatchObject({ events: 1, wallets: 0 })
    expect(await store.holders()).toEqual([])
    expect((await store.meta(0)).lastPrice).toBeCloseTo(2 / 50_000)
  })

  it('leaves a delivery without its results for the next poll', async () => {
    const store = new MemoryStore()
    const bare = { ...fakeTx({ sig: 'bare', mint: REAL_MINT, balances: [] }), meta: null }
    expect(await ingest(store, [bare], REAL_MINT)).toMatchObject({ transactions: 0, events: 0 })
    expect((await store.knownSignatures(['bare'])).size).toBe(0)
  })

  it('stores each event once and keeps volume exact on a retried webhook', async () => {
    const store = new MemoryStore()
    const buyer = wallet()
    const batch = [
      fakeTx({
        mint: REAL_MINT,
        curve: [curveEvent({ mint: REAL_MINT, user: buyer, isBuy: true, sol: 2_000_000_000n, tokens: 50_000_000_000n, ts: 1 })],
        balances: [{ owner: buyer, pre: 0n, post: 50_000_000_000n }],
      }),
    ]
    expect(await ingest(store, batch, REAL_MINT, 1_800_000_000_000)).toMatchObject({ events: 1, wallets: 1 })
    expect(await ingest(store, batch, REAL_MINT, 1_800_000_000_000)).toMatchObject({ events: 0 })
    const meta = await store.meta(0)
    expect(meta.volumeSol).toBe(2)
    expect(meta.lastPrice).toBeCloseTo(2 / 50_000)
    expect(await store.holders()).toEqual([expect.objectContaining({ wallet: buyer, balance: 50_000, bought: 50_000, spent: 2 })])
  })
})
