/**
 * Getting a picture into a post, not just an address. X's own link can only
 * carry words, so on a phone the picture goes through the phone's share sheet,
 * and on a computer it is put on the clipboard, to be pasted into the post the
 * link opens. Where neither works the link still does, and its preview card
 * shows the picture.
 */

export type HowShared = 'sheet' | 'copied' | 'link'

/** Can this browser hand over a picture with the words? */
export function sharesPictures(picture: Blob): boolean {
  if (typeof navigator === 'undefined' || !navigator.canShare || !matchMedia('(pointer: coarse)').matches) return false
  return navigator.canShare({ files: [fileOf(picture)] })
}

const fileOf = (picture: Blob) => new File([picture], 'wicked.png', { type: 'image/png' })

/**
 * Call it straight from the click, with the picture already made: browsers
 * allow neither way a moment later. After "sheet" the post is on its way (or
 * was called off). After the other two, open the link.
 */
export async function sharePicture(picture: Blob, text: string, url: string): Promise<HowShared> {
  if (sharesPictures(picture)) {
    try {
      // Some apps drop the address when there is a picture, unless it is part of the words.
      await navigator.share({ files: [fileOf(picture)], text: `${text} ${url}` })
    } catch (err) {
      // Closing the sheet is an answer. Anything else is a phone that won't.
      if (!(err instanceof DOMException) || err.name !== 'AbortError') return 'link'
    }
    return 'sheet'
  }
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': picture })])
    return 'copied'
  } catch {
    return 'link'
  }
}
