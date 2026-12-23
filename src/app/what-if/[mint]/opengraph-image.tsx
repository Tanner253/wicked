import { drawFlyer } from '@/lib/flyer-card'
import { OG_SIZE } from '@/lib/og'

export const alt = 'A flyer that says LOST: about how much a coin’s last day of creator fees would have put aside for its holders on Wicked.'
export const size = OG_SIZE
export const contentType = 'image/png'
export const maxDuration = 30

export default async function FlyerCard({ params }: { params: Promise<{ mint: string }> }) {
  return drawFlyer((await params).mint)
}
