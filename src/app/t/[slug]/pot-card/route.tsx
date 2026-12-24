import { ImageResponse } from 'next/og'
import { connection } from 'next/server'
import { findAny, liveOf } from '@/data/listed'
import { roundAt } from '@/live/clock'
import { snapshot } from '@/live/server'
import { sol } from '@/lib/format'
import { OG, OG_SIZE, OgFrame, ogArt, ogFonts, potSvg } from '@/lib/og'
import { potFill } from '@/lib/pot-fill'
import { SITE_URL } from '@/lib/site'

/**
 * The pot as it stands, as a picture to post: how much it holds, how full it
 * is, whether it is locked, and how often it has rolled over. The CDN keeps each one for a minute, so
 * it is drawn at most once a minute however many people share it.
 */

const no = (status: number, error: string, seconds = 3600) => Response.json({ error }, { status, headers: { 'Cache-Control': `public, s-maxage=${seconds}` } })

export async function GET(req: Request, { params }: RouteContext<'/t/[slug]/pot-card'>) {
  await connection()
  // Every viewer must share one cached copy: a query string would make its own.
  if (new URL(req.url).search) return no(400, 'no query parameters')
  const { slug } = await params
  const token = await findAny(slug)
  const live = token ? await liveOf(token).catch(() => null) : null
  if (!token || !live) return no(404, 'no live pot here', 60)
  const [s, fonts, { mark }] = await Promise.all([snapshot(live).catch(() => null), ogFonts(), ogArt()])
  if (!s) return Response.json({ error: 'state unavailable, retrying' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })

  const fill = potFill(s)
  const places = s.rules.shares.length
  const who = places === 1 ? 'the holder who is down the most and never sold' : `up to ${places} holders who are down and never sold`
  const locked = s.until != null
  const line = locked
    ? `Locked until a new all-time high. Then it pays ${who}.`
    : !fill
    ? `At 0:00 it pays ${who}.`
    : fill.full
      ? `Full. At 0:00 it pays ${who}, if anybody is in line.`
      : `${Math.floor(fill.share * 100)}% full. At ${fill.needs} SOL it pays ${who}.`
  const at = new Date(s.serverNow)
  const day = at.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

  return new ImageResponse(
    (
      <OgFrame mark={mark} tag={<span>{`$${token.ticker} · round ${roundAt(s.serverNow, s.start, s.rules.roundMinutes)}`}</span>} footer={`${SITE_URL.replace(/^https?:\/\//, '')}/t/${slug}`}>
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', width: 520, paddingRight: 32 }}>
          <div style={{ display: 'flex', fontFamily: OG.mono, fontSize: 18, letterSpacing: 1, textTransform: 'uppercase', color: OG.ink3 }}>In the pot</div>
          <div style={{ display: 'flex', alignItems: 'baseline', marginTop: 12, fontFamily: OG.mono, fontWeight: 600, color: fill && !fill.full ? OG.ink : OG.mint }}>
            <span style={{ fontSize: 96, letterSpacing: -5 }}>{sol(s.pot)}</span>
            <span style={{ marginLeft: 14, position: 'relative', top: -18, fontSize: 34, color: OG.ink2 }}>SOL</span>
          </div>
          <div style={{ display: 'flex', marginTop: 14, fontSize: 30, fontWeight: 600, lineHeight: 1.22 }}>{line}</div>
          <div style={{ display: 'flex', alignItems: 'center', marginTop: 24, fontFamily: OG.mono, fontSize: 18, color: OG.ink3 }}>
            {fill && fill.rolled > 0 && (
              <span style={{ marginRight: 16, padding: '4px 10px', borderRadius: 4, background: OG.amber, color: OG.bg, fontWeight: 600 }}>
                {`rolled over ${fill.rolled}${fill.orMore ? '+' : ''} ${fill.rolled === 1 && !fill.orMore ? 'round' : 'rounds'}`}
              </span>
            )}
            <span>{`${day}, ${at.toISOString().slice(11, 16)} UTC`}</span>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 1 }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse renders plain <img> */}
          <img src={potSvg(fill ? fill.share : 1, locked)} width={548} height={330} alt="" />
        </div>
      </OgFrame>
    ),
    { ...OG_SIZE, fonts, headers: { 'Cache-Control': 'public, max-age=60, s-maxage=60, stale-while-revalidate=60' } },
  )
}
