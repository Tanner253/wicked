import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LiveSnapshot } from '@/live/snapshot'
import { DEFAULT_RULES } from '@/engine/rules'

/** One feed for the site's own coin, one per listing being looked at, one for the lists. */

const LISTED = '4BBnPCMP5Jd76sUreNEEQVCRq1VtseX3YVKXfoJTpump'
const asked: string[] = []
let failing = false

const snap = (mint: string) =>
  ({ v: 1, mint, serverNow: Date.now(), start: Date.now() - 60_000, rules: DEFAULT_RULES, pot: 1, price: 1, startPrice: 1, holders: [], trades: [], prices: [], results: [], stage: null }) as unknown as LiveSnapshot
const token = { slug: LISTED, mint: LISTED, name: 'Sunk Cost', ticker: 'SUNK', hue: 1 }

let where: (slug: string) => string
async function load(launched = true) {
  vi.resetModules()
  vi.doMock('@/live/public', () => ({ LAUNCHED: launched, LIVE_TOKEN: { slug: 'wick', mint: 'WICK', name: 'Wicked', ticker: 'WICK' } }))
  const { LiveUniverse, apiOf } = await import('./live-universe')
  where = apiOf
  return new LiveUniverse()
}

beforeEach(() => {
  vi.useFakeTimers()
  asked.length = 0
  failing = false
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url)
    if (failing) return new Response('{}', { status: 503 })
    if (url === '/api/live/listings') return Response.json({ listings: [{ token, snapshot: snap(LISTED) }] })
    return Response.json(url === '/api/live/state' ? snap('WICK') : { ...snap(LISTED), token })
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.doUnmock('@/live/public')
})

describe('the live feeds', () => {
  it('slow down when nobody touches the page, but not while it is on a stream', async () => {
    const u = await load()
    const stop = u.subscribe(() => undefined)
    /** How often it asks in ten minutes, an hour after anybody touched anything. */
    const pace = async () => {
      await vi.advanceTimersByTimeAsync(60 * 60_000)
      asked.length = 0
      await vi.advanceTimersByTimeAsync(10 * 60_000)
      return asked.filter(url => url === '/api/live/state').length
    }
    const left = await pace()
    expect(left).toBeGreaterThan(5)
    expect(left).toBeLessThan(15)

    const release = u.broadcast()
    expect(await pace()).toBeGreaterThan(30)

    release()
    expect(await pace()).toBeLessThan(15)
    stop()
  })

  it('ask only about the site’s own coin until something else is looked at', async () => {
    const u = await load()
    const stop = u.subscribe(() => undefined)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(u.listings().map(l => l.token.slug)).toEqual(['wick'])
    expect(new Set(asked)).toEqual(new Set(['/api/live/state']))
    stop()
  })

  it('follow a listing while it is watched, from its own address, and stop after', async () => {
    const u = await load()
    const stop = u.subscribe(() => undefined)
    const release = u.watch(LISTED)!
    await vi.advanceTimersByTimeAsync(1_000)
    const { market } = u.listing(LISTED)!
    expect(market.walletUrl!('W')).toBe(`/api/live/coin/${LISTED}/wallet/W`)
    expect(u.listing('wick')!.market.walletUrl!('W')).toBe('/api/live/wallet/W')
    // The strip above the header speaks about the coin on the page.
    expect([u.looking().symbol, u.looking().slug]).toEqual(['SUNK', LISTED])
    // Its payouts and its never-sold board are its own, never $WICK's.
    expect([where(LISTED), where('wick')]).toEqual([`/api/live/coin/${LISTED}`, '/api/live'])
    release()
    expect(u.looking().symbol).toBe('WICK')
    asked.length = 0
    await vi.advanceTimersByTimeAsync(120_000)
    expect(asked.filter(a => a.includes(LISTED))).toEqual([])
    stop()
  })

  it('fill the lists with one request for all of them, and keep the last answer when one fails', async () => {
    const u = await load()
    const stop = u.subscribe(() => undefined)
    const release = u.watchAll()!
    await vi.advanceTimersByTimeAsync(1_000)
    expect(u.listings().map(l => l.token.slug)).toEqual(['wick', LISTED])
    expect(asked.filter(a => a === '/api/live/listings')).toHaveLength(1)
    failing = true
    await vi.advanceTimersByTimeAsync(31_000)
    expect(u.listings().map(l => l.token.slug)).toEqual(['wick', LISTED])
    release()
    asked.length = 0
    await vi.advanceTimersByTimeAsync(120_000)
    expect(asked).not.toContain('/api/live/listings')
    stop()
  })

  it('ask nothing for a made-up address, or before $WICK is live', async () => {
    const u = await load()
    expect([u.watch('wick'), u.watch('../x'), u.watch('nope')]).toEqual([undefined, undefined, undefined])
    const early = await load(false)
    expect([early.watch(LISTED), early.watchAll()]).toEqual([undefined, undefined])
    expect(asked).toEqual([])
  })
})
