import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PaidWallet } from './paid-wallet'

const WALLET = 'BAvUrFA7Yv51TYhroyrfUkATq4QrPYTr7ukAaUs2Frnv'
const state = vi.hoisted(() => ({ asked: 0, payouts: 3 }))
vi.mock('next/server', async original => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined }))
vi.mock('@/live/public', async original => ({ ...(await original<typeof import('@/live/public')>()), IS_LIVE: true, PRACTICE_RUN: false, LIVE_TOKEN: { slug: 'wick', mint: 'WICK', name: 'Wicked', ticker: 'WICK', tagline: '', seed: 0, ageMinutes: 0, hue: 0, platform: true } }))
vi.mock('@/live/listings-server', () => ({ getListings: async () => null, getListing: async () => null, listingRound: async () => null, listingReceipt: async () => null }))
vi.mock('@/live/server', () => ({
  getLive: async () => ({}),
  paidTo: async (_: unknown, wallet: string): Promise<PaidWallet | null> => {
    state.asked++
    if (wallet !== WALLET) return null
    const rounds = Array.from({ length: state.payouts }, (_, i) => ({ round: 94 - i * 11, at: 1e12 - i * 1e7, place: 1 + (i % 3), of: 10, sol: [0.064, 0.29, 0.2, 1.42][i % 4], drawdownPct: -31, sig: 'x' }))
    return { wallet, sol: rounds.reduce((s, r) => s + r.sol, 0), place: 1, wallets: 48, neverSold: true, rounds, now: 1e12 }
  },
}))

const { drawPaid } = await import('./paid-card')
const shot = async (wallet: string, slug = 'wick') => {
  const res = await drawPaid(slug, wallet)
  const png = Buffer.from(await res.arrayBuffer())
  if (process.env.CARD_OUT) (await import('node:fs')).writeFileSync(`${process.env.CARD_OUT}/paid-${wallet.slice(0, 4)}-${state.payouts}.png`, png)
  return { res, size: [png.readUInt32BE(16), png.readUInt32BE(20)], png }
}

describe('the card of a wallet that was paid', () => {
  beforeEach(() => void Object.assign(state, { asked: 0, payouts: 3 }))

  it('is a full-size PNG, whether it was paid once or many times', async () => {
    for (const payouts of [1, 3, 8, 14]) {
      state.payouts = payouts
      const { res, size } = await shot(WALLET)
      expect(res.headers.get('content-type')).toBe('image/png')
      expect(size).toEqual([1200, 630])
    }
  })

  it('is one and the same picture for every wallet that was never paid', async () => {
    const a = await shot('4Vc5R4YfL6gvGhXGmCAwF5xobeEqwgHxgtsW4sWfEF15')
    const b = await shot('7n6ZLMw5reZoFkhsjxVd5pjEw3d23EYpsZ7DTxCApump')
    expect(a.png.equals(b.png)).toBe(true)
    expect(a.png.equals((await shot(WALLET)).png)).toBe(false)
  })

  it('doesn’t look up what can’t be a wallet', async () => {
    expect((await shot('not-an-address')).size).toEqual([1200, 630])
    expect(state.asked).toBe(0)
  })
})
