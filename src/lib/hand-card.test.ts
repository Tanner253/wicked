import { beforeEach, describe, expect, it, vi } from 'vitest'
import { worstDrop } from './hands'
import type { HandCard } from '@/live/hands-board'

const WALLET = 'BAvUrFA7Yv51TYhroyrfUkATq4QrPYTr7ukAaUs2Frnv'
const NOW = Date.UTC(2026, 11, 23, 9)
const MIN = 60_000
const state = vi.hoisted(() => ({ asked: 0, minutes: 744 }))
vi.mock('next/server', async original => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined }))
vi.mock('@/live/public', async original => ({ ...(await original<typeof import('@/live/public')>()), IS_LIVE: true, PRACTICE_RUN: false, LIVE_TOKEN: { slug: 'wick', mint: 'WICK', name: 'Wicked', ticker: 'WICK', tagline: '', seed: 0, ageMinutes: 0, hue: 0, platform: true } }))
vi.mock('@/live/listings-server', () => ({ getListings: async () => null, getListing: async () => null, listingRound: async () => null, listingReceipt: async () => null }))
vi.mock('@/live/server', () => ({
  getLive: async () => ({}),
  handCard: async (_: unknown, wallet: string): Promise<HandCard | null> => {
    state.asked++
    if (wallet !== WALLET) return null
    const since = NOW - state.minutes * MIN
    const from = since - state.minutes * MIN * 0.02
    const prices = Array.from({ length: 120 }, (_, i) => ({ at: from + ((NOW - from) * i) / 119, price: 1e-7 * (1.5 + Math.sin(i / 9) + i / 60) }))
    return { now: NOW, supply: 9e8, hand: { wallet, since, balance: 3e7 }, place: 1, count: 128, drop: worstDrop(prices, since), buys: [since, since + 90 * MIN].filter(at => at < NOW), from, prices }
  },
}))

const { drawHand, onTheLine } = await import('./hand-card')
const shot = async (wallet: string, slug = 'wick') => {
  const res = await drawHand(slug, wallet)
  const png = Buffer.from(await res.arrayBuffer())
  if (process.env.CARD_OUT) (await import('node:fs')).writeFileSync(`${process.env.CARD_OUT}/hand-${wallet.slice(0, 4)}-${state.minutes}.png`, png)
  return { res, size: [png.readUInt32BE(16), png.readUInt32BE(20)], png }
}

describe('the card of a wallet that never sold', () => {
  beforeEach(() => void Object.assign(state, { asked: 0, minutes: 744 }))

  it('is a full-size PNG, however long it has held, kept for minutes', async () => {
    for (const minutes of [3, 744, 4_000]) {
      state.minutes = minutes
      const { res, size } = await shot(WALLET)
      expect(res.headers.get('content-type')).toBe('image/png')
      expect(res.headers.get('cache-control')).toContain('s-maxage=300')
      expect(size).toEqual([1200, 630])
    }
  })

  it('keeps a first buy that came before any price, at the start of the line', () => {
    expect(onTheLine([100, 900], [{ at: 200, price: 1 }, { at: 1_000, price: 2 }])).toEqual([200, 900])
  })

  it('is one and the same picture for every wallet that isn’t on the board', async () => {
    const a = await shot('4Vc5R4YfL6gvGhXGmCAwF5xobeEqwgHxgtsW4sWfEF15')
    const b = await shot('7n6ZLMw5reZoFkhsjxVd5pjEw3d23EYpsZ7DTxCApump')
    expect(a.png.equals(b.png)).toBe(true)
    expect(a.png.equals((await shot(WALLET)).png)).toBe(false)
  })

  it('doesn’t look up what can’t be a wallet', async () => {
    const { size } = await shot('not-an-address')
    expect(size).toEqual([1200, 630])
    expect(state.asked).toBe(0)
  })
})
