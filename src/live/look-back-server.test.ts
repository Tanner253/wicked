import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CoinFacts, CreatorPay } from './coin-check'

const COIN = '3Uy5Cjyp687zxnt3uYi1uBPRJeteU1scDQTWksJkpump'
const POOL = '7wqKtk5EXDjkMeHMV2BxiMvki4HDFf8Rt34ebUW251jh'
const NOW = 1_800_000_000_000

const chain = vi.hoisted(() => ({ facts: {} as Partial<CoinFacts>, pay: {} as Partial<CreatorPay>, asked: 0, shut: null as { why: string; status: number } | null, listed: undefined as { name: string; ticker: string } | undefined }))
vi.mock('next/cache', () => ({ cacheLife: () => undefined }))
vi.mock('@/data/listed', () => ({ findListing: async () => chain.listed }))
vi.mock('./listings-config', () => ({ listingsConfig: () => ({ base: { rpcUrl: 'http://127.0.0.1:1' } }), shut: () => chain.shut }))
vi.mock('./coin-check', () => ({
  CoinReader: class {
    async coin(mint: string) {
      chain.asked++
      return { mint, name: 'Sunk Cost', ticker: 'SUNK', owner: 'someone', split: null, problem: null, ...chain.facts }
    }
    async pays() {
      return { pool: POOL, tables: { curve: [{ from: 0, bps: 30 }], pool: [{ from: 0, bps: 100 }] }, ...chain.pay }
    }
  },
}))

const { lookBack } = await import('./look-back-server')

const market = [{
  chainId: 'solana', dexId: 'pumpswap', pairAddress: POOL, baseToken: { address: COIN }, quoteToken: { address: 'So11111111111111111111111111111111111111112' },
  priceNative: '0.000001', priceUsd: '0.00005', marketCap: 50_000, volume: { h24: 25_000 }, pairCreatedAt: NOW - 86_400_000 * 3,
}]
const dex = vi.fn<typeof fetch>()

beforeEach(() => {
  Object.assign(chain, { facts: {}, pay: {}, asked: 0, shut: null, listed: undefined })
  // Each test in a minute of its own.
  vi.useFakeTimers({ now: NOW + 60_000 * Math.floor(Math.random() * 1e6), toFake: ['Date'] })
  vi.stubGlobal('fetch', dex.mockReset().mockImplementation(async () => Response.json(market)))
})

describe('looking back at a coin', () => {
  it('adds up its day', async () => {
    const look = await lookBack(COIN)
    expect(look).toMatchObject({ ticker: 'SUNK', page: null, problem: null, day: { hours: 24 } })
    expect(look.day!.feesSol).toBeCloseTo(5)
    expect(look.day!.holdersSol).toBeCloseTo(4.4)
    chain.pay = { own: 50 }
    expect((await lookBack(COIN)).day!.feesSol).toBeCloseTo(2.5)
  })

  it.each([
    ['one that can never be listed', { facts: { problem: 'This is a cashback coin.' } }, /cashback/],
    ['one whose fee split is locked', { facts: { split: { shares: [], locked: true } } }, /locked/],
    ['one the operator turned away', { shut: { why: 'This coin can’t be listed here.', status: 403 } }, /can’t be listed/],
  ])('makes no flyer for %s', async (_, over, why) => {
    Object.assign(chain, over)
    expect(await lookBack(COIN)).toMatchObject({ day: null, problem: expect.stringMatching(why) })
    expect(dex).not.toHaveBeenCalled()
  })

  it('never puts a copy of our coin on a flyer, not even its name', async () => {
    chain.facts = { name: 'Wicked', ticker: 'WICK' }
    expect(await lookBack(COIN)).toMatchObject({ name: '', ticker: '', day: null, problem: expect.stringMatching(/looks like/) })
  })

  it('sends a coin that is already here to its own page', async () => {
    chain.listed = { name: 'Sunk Cost', ticker: 'SUNK' }
    expect(await lookBack(COIN)).toMatchObject({ page: `/t/${COIN}`, day: null, problem: null })
    expect(chain.asked).toBe(0)
  })

  it('says "couldn’t look" when DexScreener is down, and "no market" only when it says so', async () => {
    dex.mockImplementation(async () => new Response('', { status: 429 }))
    await expect(lookBack(COIN)).rejects.toThrow('HTTP 429')
    dex.mockImplementation(async () => Response.json([]))
    expect(await lookBack(COIN)).toMatchObject({ day: null, problem: null })
  })

  it('stops asking the chain when somebody tries coin after coin', async () => {
    const tries = await Promise.allSettled(Array.from({ length: 80 }, () => lookBack(COIN)))
    expect(tries.filter(t => t.status === 'fulfilled')).toHaveLength(60)
    expect(chain.asked).toBe(60)
    vi.setSystemTime(Date.now() + 60_000)
    await expect(lookBack(COIN)).resolves.toMatchObject({ ticker: 'SUNK' })
  })
})
