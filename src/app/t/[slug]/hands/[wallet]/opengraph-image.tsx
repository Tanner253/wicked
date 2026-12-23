import { drawHand } from '@/lib/hand-card'
import { OG_SIZE } from '@/lib/og'

export const alt = 'A wallet that never sold: how long it has held, the price it held through, and its place on the board.'
export const size = OG_SIZE
export const contentType = 'image/png'

export default async function HandCard({ params }: { params: Promise<{ slug: string; wallet: string }> }) {
  const { slug, wallet } = await params
  return drawHand(slug, wallet)
}
