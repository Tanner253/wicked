import { afterEach, describe, expect, it, vi } from 'vitest'
import { wickRules } from '@/engine/listing'

const live = vi.hoisted(() => ({ on: true, pot: 0.09, results: [] as unknown[], until: undefined as number | undefined }))
vi.mock('next/server', async original => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined }))
vi.mock('@/live/public', async original => ({ ...(await original<typeof import('@/live/public')>()), IS_LIVE: true, LIVE_TOKEN: { slug: 'wick', mint: 'WICK', name: 'Wicked', ticker: 'WICK', tagline: '', seed: 0, ageMinutes: 0, hue: 0, platform: true } }))
vi.mock('@/live/listings-server', () => ({ getListings: async () => null, getListing: async () => null, listingRound: async () => null, listingReceipt: async () => null }))
vi.mock('@/live/server', () => ({
  getLive: async () => (live.on ? {} : null),
  snapshot: async () => {
    if (live.pot < 0) throw new Error('no database')
    return { serverNow: Date.UTC(2026, 11, 22, 23, 20), start: Date.UTC(2026, 11, 22, 16), rules: wickRules(), pot: live.pot, results: live.results, until: live.until }
  },
}))

const { GET } = await import('./route')
const get = (slug = 'wick', query = '') => GET(new Request(`https://x.test/t/${slug}/pot-card${query}`) as never, { params: Promise.resolve({ slug }) })

afterEach(() => void Object.assign(live, { on: true, pot: 0.09, results: [], until: undefined }))

describe('the picture of the pot', () => {
  it('is a PNG, drawn at most once a minute', async () => {
    for (const [pot, until] of [[0], [0.09], [0.31], [1.03, 4.1e-7], [0.1, 4.1e-7]]) {
      Object.assign(live, { pot, until })
      const res = await get()
      expect(res.status).toBe(200)
      expect(res.headers.get('content-type')).toBe('image/png')
      expect(res.headers.get('cache-control')).toContain('s-maxage=60')
      const png = Buffer.from(await res.arrayBuffer())
      expect(png.subarray(1, 4).toString()).toBe('PNG')
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630])
    }
  })

  it('has one address, so nobody can make it draw more often', async () => {
    expect((await get('wick', '?1')).status).toBe(400)
  })

  it('says so when there is no live pot, and keeps no error it can recover from', async () => {
    expect((await get('nobody')).status).toBe(404)
    live.on = false
    expect((await get()).status).toBe(404)
    Object.assign(live, { on: true, pot: -1 })
    const res = await get()
    expect(res.status).toBe(503)
    expect(res.headers.get('cache-control')).toBe('no-store')
  })
})
