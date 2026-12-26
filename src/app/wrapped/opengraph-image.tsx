import { OG_SIZE } from '@/lib/og'
import { drawWrapped } from '@/lib/wrapped-card'

export const alt = 'Wicked Wrapped: the coin’s year in three numbers, and a stick of dynamite with a bow around it.'
export const size = OG_SIZE
export const contentType = 'image/png'

export default async function WrappedCard() {
  return drawWrapped(null)
}
