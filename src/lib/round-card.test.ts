import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LiveRound } from '@/live/server'

const seen = vi.hoisted(() => ({ asked: [] as [number, number][], paid: 10 }))
vi.mock('next/server', async original => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined }))
vi.mock('@/live/public', async original => ({ ...(await original<typeof import('@/live/public')>()), IS_LIVE: true, PRACTICE_RUN: false, LIVE_TOKEN: { slug: 'wick', mint: 'WICK', name: 'Wicked', ticker: 'WICK', tagline: '', seed: 0, ageMinutes: 0, hue: 0, platform: true } }))
vi.mock('@/live/listings-server', () => ({ getListings: async () => null, getListing: async () => null, listingRound: async () => null, listingReceipt: async () => null }))
vi.mock('@/live/server', () => ({
  liveRound: async (n: number, place = 1): Promise<LiveRound | null> => {
    seen.asked.push([n, place])
    if (n !== 40) return null
    const at = Date.UTC(2026, 11, 23, 1)
    const prices = Array.from({ length: 60 }, (_, i) => ({ at: at - (60 - i) * 60_000, price: 1e-7 * (1 - i / 130) }))
    const winners = Array.from({ length: seen.paid }, (_, i) => ({ wallet: `Wa11et${i}`.padEnd(43, String(i)), place: i + 1, sol: 0.07 / (i + 1), drawdownPct: -50 + i, balance: 1_000_000 }))
    const result = { round: n, at, status: seen.paid ? 'paid' : 'rollover', potBefore: 0.27, winners, split: { burn: 0.02, platform: 0.01, carry: 0 } }
    return { result: result as unknown as LiveRound['result'], prices, from: at - 3_600_000, payoutPrice: 5.5e-8, buys: [at - 50 * 60_000] }
  },
}))

const { GET } = await import('@/app/t/[slug]/payouts/[round]/card/[place]/route')
const { roundCard } = await import('./round-card')
const card = (place: string, round = '40', query = '') =>
  GET(new Request(`https://x.test/t/wick/payouts/${round}/card/${place}${query}`), { params: Promise.resolve({ slug: 'wick', round, place }) })

afterEach(() => void Object.assign(seen, { asked: [], paid: 10 }))

describe('the card of one payout', () => {
  it('is drawn for the place it was asked for, and kept for good', async () => {
    const pictures = []
    for (const place of ['1', '4', '10']) {
      const res = await card(place)
      expect(res.status).toBe(200)
      expect(res.headers.get('cache-control')).toContain('immutable')
      pictures.push(Buffer.from(await res.arrayBuffer()).toString('base64'))
    }
    expect(seen.asked).toEqual([[40, 1], [40, 4], [40, 10]])
    expect(new Set(pictures).size).toBe(3)
  })

  it('has nothing for a place nobody was paid', async () => {
    seen.paid = 3
    const res = await card('7')
    expect(res.status).toBe(404)
    expect(res.headers.get('cache-control')).not.toContain('immutable')
  })

  it('looks nothing up for an address that can be no card', async () => {
    for (const res of await Promise.all([card('0'), card('11'), card('01'), card('x'), card('1', '0'), card('1', '1e3'), card('1', '40', '?a')])) expect(res.status).toBe(404)
    expect(seen.asked).toEqual([])
  })

  it('draws the round itself: everyone it paid, just the one, or nobody', async () => {
    const picture = async (place?: number) => Buffer.from(await (await roundCard('wick', 40, place)).arrayBuffer()).toString('base64')
    expect(await picture()).not.toBe(await picture(1))
    seen.paid = 1
    expect(await picture()).toBe(await picture(1))
    seen.paid = 0
    expect((await roundCard('wick', 40)).status).toBe(200)
  })
})
