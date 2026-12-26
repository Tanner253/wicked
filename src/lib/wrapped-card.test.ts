import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NAMES, type Kind, type Wrapped } from './wrapped'

const WALLET = 'BAvUrFA7Yv51TYhroyrfUkATq4QrPYTr7ukAaUs2Frnv'
const state = vi.hoisted(() => ({ asked: [] as (string | null)[], kind: 'top', live: true }))
vi.mock('next/server', async original => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined }))
vi.mock('@/live/public', async original => ({ ...(await original<typeof import('@/live/public')>()), LAUNCHED: true, LIVE_TOKEN: { slug: 'wick', mint: 'WICK', name: 'Wicked', ticker: 'WICK', tagline: '', seed: 0, ageMinutes: 0, hue: 0, platform: true } }))
vi.mock('@/live/server', () => ({
  getLive: async () => (state.live ? {} : null),
  wrapped: async (_: unknown, ticker: string, wallet: string | null): Promise<Wrapped> => {
    state.asked.push(wallet)
    const coin = { ticker, since: 0, until: 4e8, rounds: 400, volumeSol: 2407, holders: 124, neverSold: 43, pot: 2.5, paused: true, paid: { sol: 5.4359, times: 24, wallets: 55, amounts: [0.1] }, burned: { tokens: 8_034_638, times: 7 }, high: null, line: [[0, 1e-7]] as [number, number][] }
    if (wallet !== WALLET) return { coin, wallet: null, none: wallet ? 'never' : undefined }
    const paid = ['regular', 'comeback'].includes(state.kind) ? { sol: 1.234, times: 13, place: 1, wallets: 55, amounts: [0.1] } : null
    return { coin, wallet: { wallet, kind: state.kind as Kind, since: 0, heldMs: 4e8, rounds: 312, buys: 1234, sells: 0, spent: 1, marks: [], top: { share: 0.97, at: 1 }, drop: 78, held: true, place: 3, line: null, paid } }
  },
}))

const { drawWrapped } = await import('./wrapped-card')
const shot = async (wallet: string | null, name = wallet?.slice(0, 4) ?? 'coin') => {
  const res = await drawWrapped(wallet)
  const png = Buffer.from(await res.arrayBuffer())
  if (process.env.CARD_OUT) (await import('node:fs')).writeFileSync(`${process.env.CARD_OUT}/wrapped-${name}.png`, png)
  return { type: res.headers.get('content-type'), size: [png.readUInt32BE(16), png.readUInt32BE(20)], png }
}

describe('the card of a year', () => {
  beforeEach(() => void Object.assign(state, { asked: [], kind: 'top', live: true }))

  it('is a full-size PNG for every kind of holder', async () => {
    const seen = new Set<string>()
    for (const kind of Object.keys(NAMES)) {
      state.kind = kind
      const { type, size, png } = await shot(WALLET, kind)
      expect(type).toBe('image/png')
      expect(size).toEqual([1200, 630])
      seen.add(png.toString('base64'))
    }
    expect(seen.size).toBe(Object.keys(NAMES).length)
  })

  it('is the coin’s own for no wallet, for one that has no year, and for what is no address', async () => {
    const coin = await shot(null)
    expect(coin.size).toEqual([1200, 630])
    expect((await shot('4Vc5R4YfL6gvGhXGmCAwF5xobeEqwgHxgtsW4sWfEF15')).png.equals(coin.png)).toBe(true)
    expect((await shot('not-an-address')).png.equals(coin.png)).toBe(true)
    expect(state.asked).toEqual([null, '4Vc5R4YfL6gvGhXGmCAwF5xobeEqwgHxgtsW4sWfEF15', null])
  })
})
