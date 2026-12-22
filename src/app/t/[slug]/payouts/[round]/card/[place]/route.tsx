import { SETTING_OPTIONS } from '@/engine/listing'
import { roundCard } from '@/lib/round-card'

/** One winner's own payout card, by the place it was paid: what "Share it on X" brings along. */
export async function GET(req: Request, { params }: RouteContext<'/t/[slug]/payouts/[round]/card/[place]'>) {
  const { slug, round, place } = await params
  // One address per card, or the same picture could be drawn over and over.
  if (new URL(req.url).search || !/^[1-9]\d{0,6}$/.test(round) || !/^[1-9]\d?$/.test(place) || Number(place) > Math.max(...SETTING_OPTIONS.winners)) {
    return Response.json({ error: 'no such card' }, { status: 404, headers: { 'Cache-Control': 'public, s-maxage=3600' } })
  }
  return roundCard(slug, Number(round), Number(place))
}
