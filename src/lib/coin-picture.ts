import 'server-only'
import sharp from 'sharp'
import { artHost, lookupCoin } from './coin-profile'

/**
 * A coin's own picture for a share card, as a small PNG in a data: address.
 * Anyone can put any file behind a coin's picture, so it only comes from the
 * hosts the site shows pictures from, is limited in size, and is decoded and
 * drawn again here: nothing of the original file reaches the card.
 */

const MAX_BYTES = 5_000_000
/** Four thousand by four thousand: a decoded picture takes four bytes for each. */
const MAX_PIXELS = 16_000_000
const FORMATS: ReadonlySet<string> = new Set(['png', 'jpeg', 'webp', 'gif'])

export async function coinPicture(mint: string, size: number, get: typeof fetch = fetch): Promise<string | null> {
  const signal = AbortSignal.timeout(9_000)
  try {
    const found = await lookupCoin(mint, signal, get)
    const url = found.status === 'found' ? found.profile.image : null
    const file = url && (await download(url, signal, get))
    if (!file) return null
    const picture = sharp(file, { limitInputPixels: MAX_PIXELS })
    if (!FORMATS.has((await picture.metadata()).format ?? '')) return null
    const png = await picture.rotate().resize(size, size, { fit: 'cover' }).png().toBuffer()
    return `data:image/png;base64,${png.toString('base64')}`
  } catch {
    return null
  }
}

/** Follows at most two redirects, and only to hosts pictures may come from. */
async function download(from: string, signal: AbortSignal, get: typeof fetch): Promise<Buffer | null> {
  let url = from
  for (let hop = 0; hop < 3; hop++) {
    if (!artHost(url)) return null
    const res = await get(url, { signal, redirect: 'manual', credentials: 'omit', referrerPolicy: 'no-referrer' })
    const next = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null
    if (next) {
      await res.body?.cancel()
      url = new URL(next, url).href
      continue
    }
    if (!res.ok || !res.body) return null
    const parts: Uint8Array[] = []
    let bytes = 0
    for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
      bytes += part.length
      // Leaving the loop closes the connection.
      if (bytes > MAX_BYTES) return null
      parts.push(part)
    }
    return Buffer.concat(parts)
  }
  return null
}
