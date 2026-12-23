import { OG_SIZE } from '@/lib/og'
import { drawPaid } from '@/lib/paid-card'

export const alt = 'What the pot has paid one wallet: the total, how often, and a stick of dynamite for each payout.'
export const size = OG_SIZE
export const contentType = 'image/png'

export default async function PaidCard({ params }: { params: Promise<{ slug: string; wallet: string }> }) {
  const { slug, wallet } = await params
  return drawPaid(slug, wallet)
}
