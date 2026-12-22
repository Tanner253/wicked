import { OG_SIZE } from '@/lib/og'
import { roundCard } from '@/lib/round-card'

export const alt = 'A Wicked payout card: the hour before the payout, who was paid, how far under water they were, and how much.'
export const size = OG_SIZE
export const contentType = 'image/png'

export default async function RoundCard({ params }: { params: Promise<{ slug: string; round: string }> }) {
  const { slug, round } = await params
  return roundCard(slug, Number(round))
}
