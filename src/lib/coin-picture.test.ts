import sharp from 'sharp'
import { describe, expect, it, vi } from 'vitest'
import { newWallet } from '@/live/testing'
import { coinPicture } from './coin-picture'

vi.mock('server-only', () => ({}))

const MINT = newWallet()
const PICTURE = 'https://cdn.dexscreener.com/cms/images/coin'
const png = (width: number, height = width) => sharp({ create: { width, height, channels: 3, background: '#ff8800' } }).png().toBuffer()

/** The token lists name `url` as the coin's picture; what is behind each address is up to the test. */
function web(files: Record<string, () => Response>, url = PICTURE) {
  const asked: string[] = []
  const get = (async (input: string) => {
    if (input.startsWith('https://api.dexscreener.com/')) return Response.json([{ chainId: 'solana', dexId: 'pumpfun', baseToken: { address: MINT, name: 'Sunk', symbol: 'SUNK' }, info: { imageUrl: url } }])
    if (input.startsWith('https://lite-api.jup.ag/')) return Response.json([])
    asked.push(input)
    return files[input]?.() ?? new Response(null, { status: 404 })
  }) as unknown as typeof fetch
  return { asked, get }
}
const moved = (to: string) => () => new Response(null, { status: 302, headers: { location: to } })
const body = (data: Buffer | string) => () => new Response(typeof data === 'string' ? data : new Uint8Array(data))

describe('a coin’s picture for its share card', () => {
  it('is drawn again as a small square PNG, whatever it was', async () => {
    for (const file of [await png(900, 300), await sharp(await png(50)).webp().toBuffer(), await sharp(await png(50)).jpeg().toBuffer(), await sharp(await png(50)).gif().toBuffer()]) {
      const got = (await coinPicture(MINT, 64, web({ [PICTURE]: body(file) }).get))!
      expect(got.startsWith('data:image/png;base64,')).toBe(true)
      expect(await sharp(Buffer.from(got.split(',')[1], 'base64')).metadata()).toMatchObject({ format: 'png', width: 64, height: 64 })
    }
  })

  it('never comes from another host, also not after a redirect', async () => {
    const file = await png(10)
    const inside = 'http://169.254.169.254/latest'
    for (const to of [inside, 'https://evil.example/x.png', 'https://cdn.dexscreener.com.evil.example/x.png', 'http://cdn.dexscreener.com/x.png']) {
      const { asked, get } = web({ [PICTURE]: moved(to), [to]: body(file) })
      expect(await coinPicture(MINT, 64, get)).toBeNull()
      expect(asked).toEqual([PICTURE])
    }
    // arweave.net sends every file on to a name of its own under itself.
    const home = 'https://arweave.net/abc'
    const own = 'https://xyz.arweave.net/abc'
    expect(await coinPicture(MINT, 64, web({ [home]: moved(own), [own]: body(file) }, home).get)).not.toBeNull()
  })

  it('is left out when it is a drawing, a page, too big, a loop, or not there', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><image href="http://169.254.169.254/"/></svg>'
    for (const file of [body(svg), body('<html>'), body(Buffer.alloc(6_000_000)), body(await png(9_000, 9_000)), moved(PICTURE), () => new Response(null, { status: 500 })]) {
      expect(await coinPicture(MINT, 64, web({ [PICTURE]: file }).get)).toBeNull()
    }
    expect(await coinPicture(MINT, 64, (async () => Promise.reject(new Error('offline'))) as unknown as typeof fetch)).toBeNull()
  })
})
