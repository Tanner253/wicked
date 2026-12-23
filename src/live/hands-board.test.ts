import { describe, expect, it } from 'vitest'
import { Keypair } from '@solana/web3.js'
import { wickRules } from '@/engine/listing'
import { worstDrop } from '@/lib/hands'
import { firstRoundStart } from './clock'
import type { StoredHolder } from './fold'
import { boardOf, handOf } from './hands-board'
import { TOKEN_PROGRAM, tokenAccount } from './pda'
import { buildSnapshot } from './snapshot'
import { MemoryStore } from './store'

const MIN = 60_000
const START = firstRoundStart(1_800_000_000_000, 15)
const NOW = START + 100 * MIN
const key = () => Keypair.generate().publicKey.toBase58()

const holder = (wallet: string, minutes: number, more: Partial<StoredHolder> = {}): StoredHolder => ({
  wallet,
  balance: 40_000,
  bought: 40_000,
  spent: 1,
  firstBuyAt: START + minutes * MIN,
  sold: false,
  movedOut: false,
  gotTransfer: false,
  lastWinRound: null,
  recent: [],
  buys: [],
  slot: 1,
  n: 1,
  ...more,
})

async function setup() {
  const [early, late, sold, payer] = [key(), key(), key(), key()]
  const s = new MemoryStore()
  await s.meta(START)
  await s.setMeta({ potSol: 1, lastPrice: 0.00002, firstPrice: 0.00004 })
  await s.noteIngested(NOW)
  await s.saveHolders([holder(late, 60), holder(early, 10), holder(sold, 1, { sold: true }), holder(payer, 0)])
  await s.insertEvents(
    [0, 20, 40, 70].map((m, i) => ({ id: `t${i}:0`, sig: `t${i}`, slot: i + 1, ix: 0, at: START + m * MIN, wallet: 'someone', kind: 'buy' as const, tokens: 1_000, sol: [0.05, 0.03, 0.01, 0.02][i], venue: 'curve' as const, pre: null, post: 1_000 })),
  )
  const standing = await buildSnapshot(s, { mint: 'M', rules: wickRules(), now: NOW, payoutsOn: true, exclude: [payer] })
  return { s, standing, early, late }
}

describe('the diamond hands board', () => {
  it('lists who never sold, longest first, without the excluded', async () => {
    const { s, standing, early, late } = await setup()
    const board = await boardOf(s, standing)
    expect(board.hands.map(h => h.wallet)).toEqual([early, late])
    expect(board).toMatchObject({ now: NOW, count: 2, tokens: 80_000, minBalance: wickRules().minBalance })
    expect(standing.snapshot.neverSold).toBe(2)
    expect(JSON.parse(JSON.stringify(board))).toEqual(board)
  })

  it('leaves out an address only a program can sign for', async () => {
    const { s } = await setup()
    await s.saveHolders([holder(tokenAccount(key(), key(), TOKEN_PROGRAM), 5)])
    const board = await boardOf(s, await buildSnapshot(s, { mint: 'M', rules: wickRules(), now: NOW, payoutsOn: true, exclude: [] }))
    expect(board.count).toBe(3)
  })

  it('counts all of them, even when it lists fewer', async () => {
    const { s, standing } = await setup()
    const board = await boardOf(s, standing, 1)
    expect([board.hands.length, board.count, board.tokens]).toEqual([1, 2, 80_000])
  })

  it('knows one wallet’s place and buys for its card, and nothing about a wallet that isn’t on it', async () => {
    const { s, late } = await setup()
    await s.saveHolders([holder(late, 60, { buys: [{ at: START + 60 * MIN, sol: 1 }, { at: START + 65 * MIN, sol: 1 }] })])
    const standing = await buildSnapshot(s, { mint: 'M', rules: wickRules(), now: NOW, payoutsOn: true, exclude: [] })
    const card = await handOf(s, standing, late)
    expect(card).toMatchObject({ place: 3, count: 3, buys: [START + 60 * MIN, START + 65 * MIN] })
    // The same fall as on the board: from 0.00005 before it bought nothing counts, from 0.00001 it only rose.
    expect(card!.drop).toBeNull()
    expect(card!.prices[0]).toMatchObject({ at: card!.from, price: expect.closeTo(0.00001) })
    expect(await handOf(s, standing, key())).toBeNull()
  })

  it('measures a drop alike for the card and the board, and the same again later', async () => {
    const { s, standing, early } = await setup()
    const { prices, hands } = await boardOf(s, standing)
    const drop = worstDrop(prices, hands[0].since)
    expect(drop!.pct).toBeGreaterThan(50)
    expect((await handOf(s, standing, early))!.drop).toEqual(drop)
  })

  it('has the price from the first buy to now', async () => {
    const { s, standing } = await setup()
    const { prices } = await boardOf(s, standing)
    // The trade before the first of them bought gives the price going in.
    expect(prices.map(p => p.price)).toEqual([0.00005, 0.00003, 0.00001, 0.00002, 0.00002])
    expect(prices[0].at).toBeLessThan(START + 10 * MIN)
    expect(prices.at(-1)!.at).toBe(NOW)
  })
})
