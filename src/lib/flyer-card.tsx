import { ImageResponse } from 'next/og'
import { connection } from 'next/server'
import { isAddress } from '@/live/address'
import { hueOf } from '@/live/listing-public'
import { listingsOpen } from '@/live/listings-config'
import { lookBack, wantsFor } from '@/live/look-back-server'
import { coinPicture } from './coin-picture'
import { WORTH_SAYING_SOL, about, aboutUsd, lastHours } from './look-back'
import { OG, OG_SIZE, ogFonts } from './og'
import { SITE_URL } from './site'

/** The same flyer as components/what-if/Flyer.tsx, lying on its side so it fits a post. */

const VIOLET = '#7b34c6'
const STAMP = '#a81f2d'
const PAPER = { x: 44, y: 34, w: OG_SIZE.width - 88, h: 462 }
const TAB = { n: 14, h: 122 }
/** The order tabs go in, one for each holder who signed for a pot. Two always stay, so the card says where it is from. */
const TAKEN = [9, 3, 6, 12, 1, 10, 4, 8, 0, 13, 7, 2]
const TAB_W = PAPER.w / TAB.n
const PHOTO = 300
const HOST = SITE_URL.replace(/^https?:\/\//, '')

const cut = { borderTop: `2px dashed ${OG.bg}`, borderLeft: `2px dashed ${OG.bg}` }

export async function drawFlyer(mint: string): Promise<Response> {
  await connection()
  const look = isAddress(mint) && listingsOpen() ? await lookBack(mint).catch(() => null) : null
  const day = look?.day && look.day.holdersSol >= WORTH_SAYING_SOL ? look.day : null
  const [picture, fonts, signed] = await Promise.all([look && day ? coinPicture(mint, PHOTO) : null, ogFonts(), day ? wantsFor(mint) : 0])
  const wants = signed ?? 0
  const gone = new Set(TAKEN.slice(0, wants))
  const ticker = look?.ticker ?? ''
  const date = look && new Date(look.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', position: 'relative', background: OG.bg, color: OG.bg, fontFamily: OG.display }}>
        <div style={{ position: 'absolute', left: PAPER.x, top: PAPER.y, width: PAPER.w, height: PAPER.h, display: 'flex', alignItems: 'center', background: OG.ink, padding: '0 52px' }}>
          <div style={{ display: 'flex', position: 'relative', width: PHOTO + 16, height: PHOTO + 16, border: '8px solid #fff', transform: 'rotate(-3deg)' }}>
            {picture ? (
              // eslint-disable-next-line @next/next/no-img-element -- ImageResponse renders plain <img>
              <img src={picture} width={PHOTO} height={PHOTO} alt="" />
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: PHOTO, height: PHOTO, background: day ? `hsl(${hueOf(mint)} 70% 62%)` : '#303036', color: day ? OG.bg : OG.ink, fontFamily: OG.mono, fontWeight: 600, fontSize: 110 }}>{day ? ticker.slice(0, 2) : '?'}</div>
            )}
            <div style={{ position: 'absolute', left: PHOTO / 2 - 60, top: -34, width: 120, height: 38, background: OG.red, transform: 'rotate(4deg)' }} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', flex: 1, marginLeft: 52 }}>
            <div style={{ display: 'flex', fontSize: 190, fontWeight: 800, letterSpacing: -11, lineHeight: 0.8 }}>LOST</div>
            <div style={{ display: 'flex', alignItems: 'baseline', marginTop: 34, color: VIOLET, fontSize: 62, fontWeight: 800, letterSpacing: -2, lineHeight: 1 }}>
              {day ? `About ${about(day.holdersSol)} SOL` : 'About ??? SOL'}
              {day && <span style={{ marginLeft: 18, fontFamily: OG.mono, fontSize: 28, fontWeight: 600, letterSpacing: 0, color: OG.bg }}>{aboutUsd(day.holdersSol, day.solUsd)}</span>}
            </div>
            <div style={{ display: 'flex', marginTop: 18, fontSize: ticker.length > 6 ? 26 : 28, fontWeight: 600, lineHeight: 1.24, textWrap: 'balance' }}>
              {`Last seen in ${day ? `$${ticker}` : 'your coin'}’s creator fees, in the ${lastHours(day?.hours ?? 24)}. On Wicked it would have been set aside for holders who are down and never sold.`}
            </div>
            <div style={{ display: 'flex', marginTop: 16, fontFamily: OG.mono, fontSize: 16 }}>{day ? `An estimate, ${date}. $${ticker} isn’t listed on Wicked.` : 'Any pump.fun coin.'}</div>
          </div>
        </div>
        {wants > 0 && (
          <div style={{ position: 'absolute', left: 925, top: 74, width: 206, display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '10px 8px 14px', border: `5px solid ${STAMP}`, color: STAMP, transform: 'rotate(7deg)' }}>
            <div style={{ display: 'flex', fontSize: wants < 1_000 ? 62 : 48, fontWeight: 800, letterSpacing: -2, lineHeight: 1 }}>{wants.toLocaleString('en-US')}</div>
            <div style={{ display: 'flex', marginTop: 4, fontFamily: OG.mono, fontSize: 19, fontWeight: 600 }}>{wants === 1 ? 'HOLDER WANTS' : 'HOLDERS WANT'}</div>
            <div style={{ display: 'flex', fontFamily: OG.mono, fontSize: 19, fontWeight: 600 }}>IT FOUND</div>
          </div>
        )}
        <div style={{ position: 'absolute', left: PAPER.x, top: PAPER.y + PAPER.h, width: PAPER.w, display: 'flex', alignItems: 'flex-start' }}>
          {Array.from({ length: TAB.n }, (_, i) =>
            gone.has(i) ? (
              <div key={i} style={{ width: TAB_W, height: 7, background: OG.ink }} />
            ) : (
              <div key={i} style={{ width: TAB_W, height: TAB.h, display: 'flex', alignItems: 'center', justifyContent: 'center', background: OG.ink, ...cut }}>
                <div style={{ display: 'flex', justifyContent: 'center', width: TAB.h, flexShrink: 0, transform: 'rotate(-90deg)', fontFamily: OG.mono, fontSize: 14, fontWeight: 600 }}>{HOST}</div>
              </div>
            ),
          )}
        </div>
      </div>
    ),
    { ...OG_SIZE, fonts, headers: { 'Cache-Control': day && picture ? 'public, max-age=60, s-maxage=300, stale-while-revalidate=3600' : 'public, max-age=60, s-maxage=60' } },
  )
}
