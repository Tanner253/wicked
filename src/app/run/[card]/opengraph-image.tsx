import { ImageResponse } from 'next/og'
import { CARD, LINES, cardArt, factsOf, readCard, scoreSize } from '@/game/card'
import { rankFor } from '@/game/words'
import { OG, OG_SIZE, ogFonts } from '@/lib/og'
import { SITE_URL } from '@/lib/site'

export const alt = 'A John Wicked score: how much fuse was left, candle by candle, until it blew.'
export const size = OG_SIZE
export const contentType = 'image/png'

/** The same picture the game puts in the post, for wherever only the link goes. */
export default async function RunCard({ params }: { params: Promise<{ card: string }> }) {
  const run = readCard((await params).card) ?? { score: 0, candles: 0, streak: 0, fuse: [1, 0.8, 0.9, 0.5, 0.6, 0.2, 0] }
  const { title, score, facts, foot } = LINES
  // `y` is a baseline, and these are how far above it a line box of height 1 begins.
  const line = (x: number, y: number, fontSize: number, rise: number) => ({ display: 'flex' as const, position: 'absolute' as const, left: x, top: y - fontSize * rise, fontSize, lineHeight: 1 })
  return new ImageResponse(
    (
      <div style={{ display: 'flex', position: 'relative', width: CARD.w, height: CARD.h, fontFamily: OG.display, color: OG.ink }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse renders plain <img> */}
        <img src={`data:image/svg+xml;base64,${btoa(cardArt(run))}`} width={CARD.w} height={CARD.h} alt="" />
        <span style={{ ...line(title.x, title.y, title.size, 0.84), fontWeight: 800, letterSpacing: -3 }}>got wicked?</span>
        <span style={{ ...line(score.x, score.y, scoreSize(run.score), 0.84), fontWeight: 800, letterSpacing: -5 }}>{run.score.toLocaleString('en-US')}</span>
        {factsOf(run, rankFor(run.candles)).map((text, i) => (
          <span key={text} style={{ ...line(facts.x, facts.y + i * facts.gap, facts.size, 0.84), fontWeight: 600, color: OG.ink2 }}>
            {text}
          </span>
        ))}
        <span style={{ ...line(foot.x, foot.y, foot.size, 0.8), fontFamily: OG.mono, color: OG.ink3 }}>{`John Wicked · ${SITE_URL.replace(/^https?:\/\//, '')}/run`}</span>
      </div>
    ),
    // The address says everything that is on it, so it never changes.
    { ...size, fonts: await ogFonts(), headers: { 'Cache-Control': 'public, max-age=86400, s-maxage=31536000, immutable' } },
  )
}
