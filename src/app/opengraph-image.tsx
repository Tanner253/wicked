import { ImageResponse } from 'next/og'
import { BRAND } from '@/lib/brand'
import { IS_LIVE, PRACTICE_RUN } from '@/live/public'
import { OG, OG_SIZE, ogArt, ogFonts } from '@/lib/og'

export const alt = 'Wicked: a giant lit stick of dynamite and a tiny bagholder standing firm in its shadow. The holders who are down the most get paid.'
export const size = OG_SIZE
export const contentType = 'image/png'

/** The site's link image: the poster on the right, the promise on the left, printed on the same paper. */
export default async function OpengraphImage() {
  const [fonts, { mark, hero }] = await Promise.all([ogFonts(), ogArt()])
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', background: OG.bg, color: OG.ink, fontFamily: OG.display }}>
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', flex: 1, padding: '56px 0 52px 64px' }}>
          <div style={{ display: 'flex', alignItems: 'center' }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse renders plain <img> */}
            <img src={mark} width={52} height={52} alt="" style={{ borderRadius: 11 }} />
            <span style={{ marginLeft: 12, fontSize: 32, fontWeight: 800, letterSpacing: -0.5 }}>{BRAND.name}</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', fontSize: 70, fontWeight: 800, lineHeight: 0.98, letterSpacing: -2 }}>The holders who are down the most get paid.</div>
            <div style={{ display: 'flex', marginTop: 24, fontSize: 26, fontWeight: 600, lineHeight: 1.3, color: OG.ink2, maxWidth: 580 }}>
              Trading fees fill a pot. Every round it pays SOL to the holders furthest below their average buy, if they never sold or sent.
            </div>
          </div>
          <div style={{ display: 'flex', fontFamily: OG.mono, fontSize: 18, color: OG.ink3 }}>
            <span style={{ color: OG.violet }}>{BRAND.line}</span>
            {(!IS_LIVE || PRACTICE_RUN) && <span style={{ marginLeft: 18, color: OG.amber }}>{PRACTICE_RUN ? 'practice run · do not buy' : 'demo · simulated'}</span>}
          </div>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse renders plain <img> */}
        <img src={hero} width={472} height={630} alt="" />
      </div>
    ),
    { ...size, fonts },
  )
}
