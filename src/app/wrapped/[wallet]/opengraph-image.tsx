import { OG_SIZE } from '@/lib/og'
import { drawWrapped } from '@/lib/wrapped-card'

export const alt = 'Wicked Wrapped: a wallet’s year on $WICK, what kind of holder it was, and its numbers.'
export const size = OG_SIZE
export const contentType = 'image/png'

export default async function WalletWrappedCard({ params }: { params: Promise<{ wallet: string }> }) {
  return drawWrapped((await params).wallet)
}
