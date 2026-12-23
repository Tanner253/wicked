import { ImageResponse } from 'next/og'
import { connection } from 'next/server'
import { findAny, liveOf } from '@/data/listed'
import { isAddress } from '@/live/address'
import { IS_LIVE } from '@/live/public'
import { handCard } from '@/live/server'
import { BRAND } from './brand'
import { axisLabels, chartGeometry, type PricePoint } from './chart'
import { lasted, shortAddress } from './format'
import { OG, OG_SIZE, OgFrame, ogArt, ogFonts } from './og'
import { SITE_URL } from './site'

/** The chart, the fuse under it, and the stick the fuse leads to. */
const PIC = { w: 580, chart: 250, h: 318, stick: 96 }
const TIME = PIC.w - PIC.stick
const PAD = { x: 0, top: 0.16, bottom: 0.08 }

function picture(line: string, buys: [number, number][], drop: { x: number; top: number; low: number } | null): string {
  const n = (v: number) => v.toFixed(1)
  const y = PIC.chart + 40
  const from = buys[0]?.[0] ?? 0
  const parts = [1, 2, 3].map(i => `<path d="M0 ${n((PIC.chart / 4) * i)}H${TIME}" stroke="${OG.line}"/>`)
  parts.push(`<path d="${line}" fill="none" stroke="${OG.ink}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>`)
  if (drop) parts.push(`<path d="M${n(drop.x + 9)} ${n(drop.top)}h-9V${n(drop.low)}h9" fill="none" stroke="${OG.red}" stroke-width="3"/>`)
  if (buys[0]) parts.push(`<path d="M${n(from)} ${n(buys[0][1])}V${y}" stroke="${OG.mint}" stroke-width="2" stroke-dasharray="5 5"/>`)
  // The fuse: cream rope with a red strand, from the first buy to the stick.
  parts.push(`<clipPath id="r"><rect x="${n(from)}" y="${y - 5}" width="${n(TIME + 4 - from)}" height="10"/></clipPath><rect x="${n(from)}" y="${y - 5}" width="${n(TIME + 4 - from)}" height="10" fill="${OG.ink}"/>`)
  for (let x = from - 10; x < TIME + 4; x += 15) parts.push(`<path clip-path="url(#r)" d="M${n(x)} ${y + 6}l6 -12h6l-6 12z" fill="${OG.red}"/>`)
  // The stick: red with the violet shade below, a cream cap and two straps.
  const [sx, sy, sw, sh] = [TIME + 4, y - 14, PIC.stick - 6, 28]
  parts.push(`<rect x="${sx}" y="${sy}" width="${sw}" height="${sh}" rx="5" fill="${OG.red}"/><path d="M${sx} ${sy + 19}h${sw}v4a5 5 0 0 1 -5 5h-${sw - 10}a5 5 0 0 1 -5 -5z" fill="${BRAND.violet}"/>`)
  for (const at of [0.2, 0.76]) parts.push(`<rect x="${n(sx + sw * at)}" y="${sy - 1}" width="6" height="${sh + 2}" fill="${OG.bg}"/>`)
  parts.push(`<rect x="${sx}" y="${sy}" width="7" height="${sh}" rx="3" fill="${OG.ink}"/>`)
  for (const [x, by] of buys) parts.push(`<circle cx="${n(x)}" cy="${n(by)}" r="8" fill="${OG.mint}" stroke="${OG.bg}" stroke-width="3"/>`)
  if (buys[0]) parts.push(`<circle cx="${n(from)}" cy="${y}" r="7" fill="${OG.mint}" stroke="${OG.bg}" stroke-width="3"/>`)
  return `data:image/svg+xml;base64,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PIC.w} ${PIC.h}">${parts.join('')}</svg>`)}`
}

/** The first to buy did so before there was any price to draw: their fuse starts where the line does, not at a later buy. */
export const onTheLine = (buys: readonly number[], prices: readonly PricePoint[]) => buys.map(at => Math.max(at, prices[0].at))

const png = { 'content-type': 'image/png' }
/** For a wallet that isn't on the board. The same for all of them, so it is drawn once. */
let nobody: Promise<ArrayBuffer> | null = null

async function notListed(): Promise<Response> {
  nobody ??= Promise.all([ogFonts(), ogArt()]).then(([fonts, { mark }]) =>
    new ImageResponse(
      (
        <OgFrame mark={mark}>
          <div style={{ display: 'flex', alignItems: 'center', fontSize: 84, fontWeight: 800, letterSpacing: -2 }}>Who never sold?</div>
        </OgFrame>
      ),
      { ...OG_SIZE, fonts },
    ).arrayBuffer(),
  )
  nobody.catch(() => (nobody = null))
  return new Response(await nobody, { headers: { ...png, 'Cache-Control': 'public, max-age=60, s-maxage=60' } })
}

/** The share card of a wallet that never sold: how long, its place, and what it sat through. */
export async function drawHand(slug: string, wallet: string): Promise<Response> {
  await connection()
  const token = IS_LIVE && isAddress(wallet) ? await findAny(slug) : undefined
  const live = token ? await liveOf(token).catch(() => null) : null
  const d = live && (await handCard(live, wallet).catch(() => null))
  if (!token || !d) return notListed()
  const [fonts, { mark }] = await Promise.all([ogFonts(), ogArt()])

  const buys = onTheLine(d.buys, d.prices)
  const g = chartGeometry({ prices: d.prices, from: d.from, to: d.now, entry: null, buys }, TIME, PIC.chart, PAD)
  const big = d.drop && d.drop.pct >= 1 ? d.drop : null
  const values = d.prices.map(p => p.price)
  const [lo, hi] = [Math.min(...values), Math.max(...values)]
  const span = hi - lo || hi * 0.1 || 1
  const y = (p: number) => ((hi + span * PAD.top - p) / (span * (1 + PAD.top + PAD.bottom))) * PIC.chart
  const drop = big && { x: ((big.low.at - d.from) / (d.now - d.from)) * TIME, top: Math.max(4, y(big.high.price)), low: Math.min(PIC.chart - 4, y(big.low.price)) }
  const [left, mid] = axisLabels(d.from, d.now)
  const bag = (d.hand.balance / d.supply) * 100
  const label = { fontFamily: OG.mono, fontSize: 18, letterSpacing: 1, textTransform: 'uppercase' as const, color: OG.ink3 }

  return new ImageResponse(
    (
      <OgFrame mark={mark} tag={<span style={{ textTransform: 'none' }}>{`$${token.ticker} · ${shortAddress(wallet)}`}</span>} footer={`${SITE_URL.replace(/^https?:\/\//, '')}/t/${slug}/hands`}>
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', width: 476, paddingRight: 28 }}>
          <div style={{ display: 'flex', ...label }}>{`#${d.place} of ${d.count} who never sold`}</div>
          <div style={{ display: 'flex', marginTop: 12, fontSize: 82, fontWeight: 800, letterSpacing: -3, lineHeight: 1, color: OG.mint }}>{lasted(d.now - d.hand.since)}</div>
          <div style={{ display: 'flex', marginTop: 18, fontSize: 32, fontWeight: 600, lineHeight: 1.2 }}>
            {`and not a single $${token.ticker} sold.${big ? ` Sat through a ${Math.round(big.pct)}% drop.` : ''}`}
          </div>
          <div style={{ display: 'flex', marginTop: 24, fontFamily: OG.mono, fontSize: 18, color: OG.ink3 }}>{`holds ${bag >= 0.01 ? bag.toFixed(2) : '<0.01'}% of all $${token.ticker}`}</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', flex: 1, borderLeft: `1px solid ${OG.line}`, paddingLeft: 32 }}>
          <div style={{ display: 'flex', position: 'relative', width: PIC.w, height: PIC.h }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse renders plain <img> */}
            <img src={picture(g.line, g.buys, drop)} width={PIC.w} height={PIC.h} alt="" />
            {drop && (
              <div style={{ display: 'flex', position: 'absolute', top: (drop.top + drop.low) / 2 - 18, ...(drop.x > TIME * 0.7 ? { right: PIC.w - drop.x + 8 } : { left: drop.x + 14 }), padding: '3px 8px', borderRadius: 5, background: OG.bg, fontFamily: OG.mono, fontSize: 26, fontWeight: 600, color: OG.red }}>
                {`-${Math.round(big!.pct)}%`}
              </div>
            )}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', width: TIME, marginTop: 4, fontFamily: OG.mono, fontSize: 16, color: OG.ink3 }}>
            <span>{left}</span>
            <span>{mid}</span>
            <span>now</span>
          </div>
        </div>
      </OgFrame>
    ),
    // How long it has held goes on, so each card is drawn again every few minutes at most.
    { ...OG_SIZE, fonts, headers: { 'Cache-Control': 'public, max-age=60, s-maxage=300, stale-while-revalidate=300' } },
  )
}
