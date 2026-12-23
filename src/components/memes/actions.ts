import { memeFileName, memeFull, type Meme } from '@/data/memes'

/** Full pictures already fetched, so a second tap is instant and costs no download. */
const loaded = new Map<string, Promise<Blob>>()

export function loadMeme(meme: Meme): Promise<Blob> {
  const url = memeFull(meme)
  let blob = loaded.get(url)
  if (!blob) {
    blob = fetch(url).then(r => (r.ok ? r.blob() : Promise.reject(new Error(`HTTP ${r.status}`))))
    loaded.set(url, blob)
    blob.catch(() => loaded.delete(url))
  }
  return blob
}

export type Device = 'computer' | 'touch' | 'share'

/**
 * 'share' is a phone or tablet that can pass a picture to the system share
 * sheet. 'touch' is one that can't, like the browsers inside X and Telegram,
 * where copying and saving often fail too but press and hold works.
 */
export function thisDevice(): Device {
  if (!matchMedia('(pointer: coarse)').matches) return 'computer'
  return navigator.canShare?.({ files: [new File([''], 'meme.png', { type: 'image/png' })] }) ? 'share' : 'touch'
}

export const canCopyImages = () => typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard?.write === 'function'

/**
 * Clipboards only take PNG, so photos are redrawn as one in the browser. Not
 * with canvas.toBlob: Chrome puts that off until the page is idle, and with the
 * burning fuse in the header a copy took seven seconds. This takes under one.
 */
async function asPng(meme: Meme): Promise<Blob> {
  const blob = await loadMeme(meme)
  if (blob.type === 'image/png') return blob
  const bitmap = await createImageBitmap(blob)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0)
  bitmap.close()
  const text = atob(canvas.toDataURL('image/png').split(',')[1] ?? '')
  if (!text) throw new Error('No picture')
  const bytes = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i)
  return new Blob([bytes], { type: 'image/png' })
}

/** The clipboard gets the promise, not the finished picture: Safari refuses a copy that starts after a wait. */
export function copyMeme(meme: Meme): Promise<void> {
  return navigator.clipboard.write([new ClipboardItem({ 'image/png': asPng(meme) })])
}

/**
 * Only the file is shared: with a link or text beside it, several apps drop the
 * picture. 'again' means the picture took so long that the tap ran out.
 */
export async function shareMeme(meme: Meme): Promise<'shared' | 'cancelled' | 'again' | 'failed'> {
  try {
    const blob = await loadMeme(meme)
    await navigator.share({ files: [new File([blob], memeFileName(meme), { type: blob.type })] })
    return 'shared'
  } catch (e) {
    const name = e instanceof Error ? e.name : ''
    return name === 'AbortError' ? 'cancelled' : name === 'NotAllowedError' ? 'again' : 'failed'
  }
}
