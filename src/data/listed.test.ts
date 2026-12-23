import { describe, expect, it, vi } from 'vitest'

const MINT = 'BAvUrFA7Yv51TYhroyrfUkATq4QrPYTr7ukAaUs2Frnv'
const db = vi.hoisted(() => ({ down: false, token: null as { slug: string } | null }))
vi.mock('next/cache', () => ({ cacheLife: () => undefined }))
vi.mock('@/live/listings-server', () => ({
  getListings: async () => {
    if (db.down) throw new Error('the database doesn’t answer')
    return { token: async () => db.token }
  },
  getListing: async () => null,
  listingRound: async () => null,
  listingReceipt: async () => null,
}))

const { findListing } = await import('./listed')

describe('another project’s coin', () => {
  it('is only "not here" when that was looked up', async () => {
    expect(await findListing(MINT)).toBeUndefined()
    db.token = { slug: MINT }
    expect(await findListing(MINT)).toEqual({ slug: MINT })
    db.down = true
    await expect(findListing(MINT)).rejects.toThrow('not looked up')
    // What can't be an address is never asked about.
    expect(await findListing('nope')).toBeUndefined()
  })
})
