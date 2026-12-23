import { ImageResponse } from 'next/og'
import { connection } from 'next/server'
import { findListing } from '@/data/listed'
import { rulesFor, splitLabel } from '@/engine/listing'
import { getListings } from '@/live/listings-server'
import { LAUNCHED } from '@/live/public'
import { coinPicture } from '@/lib/coin-picture'
import { OG, OG_SIZE, OgFrame, ogArt, ogFonts } from '@/lib/og'
import { SITE_URL } from '@/lib/site'

/**
 * The share card of another project's coin: its own picture, its ticker and
 * how its pot pays. No pot size on it, because X keeps a card for days.
 */
export const maxDuration = 30

export async function GET(req: Request, { params }: RouteContext<'/t/[slug]/card'>) {
  await connection()
  // Every other address would be a new picture to draw, and the CDN keeps this one.
  if (new URL(req.url).search) return new Response('no query parameters', { status: 400, headers: { 'Cache-Control': 'public, s-maxage=3600' } })
  const { slug } = await params
  const token = LAUNCHED ? await findListing(slug) : undefined
  if (!token) return new Response('no such listing', { status: 404, headers: { 'Cache-Control': 'public, max-age=0, s-maxage=5' } })
  const [picture, listed, fonts, { mark }] = await Promise.all([coinPicture(slug, 300), getListings().then(l => l?.paysBy(slug) ?? null).catch(() => null), ogFonts(), ogArt()])
  const rules = listed && rulesFor(listed.settings)
  const winners = rules?.shares.length ?? 0

  return new ImageResponse(
    (
      <OgFrame mark={mark} tag={<span style={listed?.payouts ? {} : { color: OG.amber }}>{listed?.payouts ? 'Listed on Wicked' : 'Practice · payouts are off'}</span>} footer={`${SITE_URL.replace(/^https?:\/\//, '')}/t/${slug.slice(0, 4)}…${slug.slice(-4)}`}>
        <div style={{ display: 'flex', alignItems: 'center', width: '100%' }}>
          {picture ? (
            // eslint-disable-next-line @next/next/no-img-element -- ImageResponse renders plain <img>
            <img src={picture} width={300} height={300} alt="" style={{ borderRadius: 150 }} />
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 300, height: 300, borderRadius: 150, background: `hsl(${token.hue} 70% 62%)`, color: `hsl(${token.hue} 60% 12%)`, fontFamily: OG.mono, fontWeight: 600, fontSize: 104 }}>{token.ticker.slice(0, 2)}</div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', flex: 1, marginLeft: 52 }}>
            <div style={{ display: 'flex', fontSize: token.ticker.length > 7 ? 76 : 104, fontWeight: 800, letterSpacing: -3, lineHeight: 1 }}>{`$${token.ticker}`}</div>
            <div style={{ display: 'flex', marginTop: 22, fontSize: 34, fontWeight: 600, lineHeight: 1.22 }}>
              {`Every ${rules?.roundMinutes ?? 15} minutes its pot pays the holders furthest below their average buy who never sold.`}
            </div>
            {rules && (
              <div style={{ display: 'flex', marginTop: 24, fontFamily: OG.mono, fontSize: 21, color: OG.ink3 }}>
                {winners === 1 ? '1 winner a round, paid in SOL' : `${winners} winners a round, split ${splitLabel(rules.shares)}, in SOL`}
              </div>
            )}
          </div>
        </div>
      </OgFrame>
    ),
    // Look again soon without its picture, which the token lists may not know yet, and while it says that payouts are off.
    { ...OG_SIZE, fonts, headers: { 'Cache-Control': picture && listed?.payouts ? 'public, max-age=3600, s-maxage=86400' : 'public, max-age=60, s-maxage=600' } },
  )
}
