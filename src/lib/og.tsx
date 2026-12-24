import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ReactNode } from 'react'
import { PRACTICE_RUN } from '@/live/public'
import { BRAND } from './brand'
import { axisLabels, chartGeometry, type ChartGeometry, type ChartSpec } from './chart'

/**
 * Shared pieces for every share image: the site's own typefaces (Bricolage
 * Grotesque and JetBrains Mono, vendored under assets/fonts, OFL) and the
 * frame every card sits in, so cards read as one designed system.
 */

export const OG_SIZE = { width: 1200, height: 630 }

export const OG = {
  bg: BRAND.paper,
  ink: BRAND.cream,
  ink2: '#c3baa8',
  ink3: '#8e877b',
  line: '#ebe0ca24',
  red: BRAND.red,
  amber: '#ffbd4a',
  mint: '#30d158',
  violet: '#b78cf0',
  display: 'Bricolage',
  mono: 'JetBrains',
}

let fonts: Promise<{ name: string; data: Buffer; weight: 400 | 600 | 800; style: 'normal' }[]> | null = null

export function ogFonts() {
  fonts ??= Promise.all(
    (
      [
        ['Bricolage', 'bricolage-grotesque-latin-600-normal.woff', 600],
        ['Bricolage', 'bricolage-grotesque-latin-800-normal.woff', 800],
        ['JetBrains', 'jetbrains-mono-latin-400-normal.woff', 400],
        ['JetBrains', 'jetbrains-mono-latin-600-normal.woff', 600],
      ] as const
    ).map(async ([name, file, weight]) => ({
      name,
      data: await readFile(join(process.cwd(), 'assets/fonts', file)),
      weight,
      style: 'normal' as const,
    })),
  )
  return fonts
}

let art: Promise<{ mark: string; hero: string }> | null = null

/** The brand art as data URIs: the dynamite mark (PNG) and the poster at 630 px tall (JPEG, 472 wide). */
export function ogArt() {
  art ??= Promise.all([
    readFile(join(process.cwd(), 'assets/brand/mark.png')),
    readFile(join(process.cwd(), 'assets/brand/hero-630.jpg')),
  ]).then(([mark, hero]) => ({
    mark: `data:image/png;base64,${mark.toString('base64')}`,
    hero: `data:image/jpeg;base64,${hero.toString('base64')}`,
  }))
  return art
}

/** Top bar, hairline frame and footer; `children` fills the middle. */
export function OgFrame({ mark, tag, footer, children }: { mark: string; tag?: ReactNode; footer?: string; children: ReactNode }) {
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', background: OG.bg, color: OG.ink, fontFamily: OG.display, padding: 56 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center' }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse renders plain <img> */}
          <img src={mark} width={52} height={52} alt="" style={{ borderRadius: 11 }} />
          <span style={{ marginLeft: 10, fontSize: 30, fontWeight: 800, letterSpacing: -0.5 }}>{BRAND.name}</span>
        </div>
        {tag && <div style={{ display: 'flex', fontFamily: OG.mono, fontSize: 19, letterSpacing: 2.5, textTransform: 'uppercase', color: OG.ink3 }}>{tag}</div>}
      </div>
      <div style={{ display: 'flex', flex: 1, marginTop: 28, borderTop: `1px solid ${OG.line}`, borderBottom: `1px solid ${OG.line}` }}>{children}</div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 22, fontSize: 22 }}>
        <span style={{ color: OG.violet, fontWeight: 600 }}>{BRAND.line}</span>
        {footer && <span style={{ fontFamily: OG.mono, fontSize: 18, color: OG.ink3 }}>{footer}</span>}
      </div>
    </div>
  )
}

/** What a share chart shows: the price, the wallet in focus, and what it was paid. */
export interface OgChartProps {
  spec: ChartSpec
  /** The wallet in focus, already shortened. */
  wallet: string | null
  /** Its drawdown at payout, e.g. -37.7. */
  drawdownPct: number | null
  /** Its payout in SOL, or null for a rollover. */
  paid: number | null
  /** The words under the drawdown. */
  under?: string
  w: number
  h: number
}

function chartSvg(g: ChartGeometry, w: number, h: number): string {
  const n = (v: number) => v.toFixed(1)
  const parts: string[] = []
  for (let i = 1; i < 4; i++) parts.push(`<line x1="0" x2="${w}" y1="${n((h / 4) * i)}" y2="${n((h / 4) * i)}" stroke="${OG.line}" stroke-width="1"/>`)
  if (g.under && g.entryY !== null) {
    parts.push(`<path d="${g.under}" fill="${OG.red}" fill-opacity=".14"/>`)
    parts.push(`<line x1="${n(g.entryX)}" x2="${w}" y1="${n(g.entryY)}" y2="${n(g.entryY)}" stroke="${OG.red}" stroke-width="2" stroke-dasharray="7 7"/>`)
  }
  parts.push(`<line x1="${n(g.payoutX)}" x2="${n(g.payoutX)}" y1="0" y2="${h}" stroke="${OG.amber}" stroke-width="1.5" stroke-dasharray="3 5"/>`)
  parts.push(`<path d="${g.line}" fill="none" stroke="${OG.ink}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>`)
  // How far under: a red bracket from the average buy down to the payout price.
  const [ex, ey] = g.end
  if (g.entryY !== null && ey > g.entryY + 12) {
    const bx = ex - 16
    parts.push(`<path d="M${n(bx + 6)} ${n(g.entryY)}H${n(bx)}V${n(ey)}H${n(bx + 6)}" fill="none" stroke="${OG.red}" stroke-width="2.5"/>`)
  }
  for (const [x, y] of g.buys) {
    parts.push(`<circle cx="${n(x)}" cy="${n(y)}" r="8" fill="${OG.mint}" stroke="${OG.bg}" stroke-width="3"/>`)
  }
  parts.push(`<circle cx="${n(ex)}" cy="${n(ey)}" r="8" fill="${OG.amber}" stroke="${OG.bg}" stroke-width="3"/>`)
  return `data:image/svg+xml;base64,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${parts.join('')}</svg>`)}`
}

/**
 * The pot as ten sticks of dynamite, each a tenth of what it takes to pay,
 * filled from the left like the meter on the coin's page. Full, the fuses burn.
 */
export function potSvg(share: number, locked = false): string {
  const [w, h, x0, top, gap] = [44, 200, 24, 104, 6]
  const parts: string[] = []
  for (let i = 0; i < 10; i++) {
    const x = x0 + i * (w + gap)
    const full = Math.min(1, Math.max(0, share * 10 - i))
    const y = top + h * (1 - full)
    // Neighbouring fuses lean apart, so the bundle doesn't look stamped.
    const [lean, tip] = [i % 2 ? 9 : -9, i % 3 === 0 ? 46 : i % 3 === 1 ? 58 : 52]
    parts.push(`<path d="M${x + w / 2} ${top}q${-lean} -24 ${lean} ${tip - top}" fill="none" stroke="${OG.ink}" stroke-width="4" stroke-dasharray="7 4"/>`)
    parts.push(`<rect x="${x}" y="${top}" width="${w}" height="${h}" rx="4" fill="#2a2a2f" stroke="${OG.line}" stroke-width="1.5"/>`)
    if (full > 0) {
      parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h * full}" rx="${full > 0.05 ? 4 : 0}" fill="${OG.red}"/>`)
      parts.push(`<rect x="${x + w * 0.68}" y="${y}" width="${w * 0.32}" height="${h * full}" rx="${full > 0.05 ? 4 : 0}" fill="${BRAND.violet}"/>`)
    }
    parts.push(`<rect x="${x}" y="${top}" width="${w}" height="11" rx="3" fill="${OG.ink}"/>`)
    if (share >= 1 && !locked) {
      const [fx, fy] = [x + w / 2 + lean, tip + 4]
      parts.push(`<path d="M${fx} ${fy}c-15 -2 -17 -17 -8 -27c1 6 4 7 6 7c-3 -11 3 -19 10 -25c-1 10 9 15 9 28c0 11 -7 17 -17 17z" fill="${OG.red}"/>`)
      parts.push(`<path d="M${fx + 1} ${fy - 2}c-8 -2 -8 -10 -2 -16c5 -5 4 -8 4 -8c5 6 7 11 6 16c-1 5 -4 8 -8 8z" fill="${OG.ink}"/>`)
    }
  }
  parts.push(`<rect x="12" y="176" width="518" height="30" fill="${OG.bg}" stroke="${OG.ink}" stroke-width="3"/>`)
  // A padlock through the strap, as on the site (Padlock in PotFill.tsx).
  if (locked) {
    parts.push(`<path d="M239 182v-34a32 32 0 0 1 64 0v34" fill="none" stroke="${OG.bg}" stroke-width="26"/>`)
    parts.push(`<path d="M239 182v-34a32 32 0 0 1 64 0v34" fill="none" stroke="${OG.ink}" stroke-width="15"/>`)
    parts.push(`<rect x="215" y="176" width="112" height="88" rx="9" fill="${OG.amber}" stroke="${OG.bg}" stroke-width="6"/>`)
    parts.push(`<path d="M271 203a11 11 0 0 1 6 20l5 21h-22l5 -21a11 11 0 0 1 6 -20z" fill="${OG.bg}"/>`)
  }
  return `data:image/svg+xml;base64,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 542 326">${parts.join('')}</svg>`)}`
}

const pill = { display: 'flex', position: 'absolute' as const, fontFamily: OG.mono, fontSize: 15, fontWeight: 600, padding: '4px 9px', borderRadius: 5 }

/**
 * The payout chart for a share card: where the wallet bought (green), how far
 * the price fell below its average buy (red), and the payout at 0:00 (amber).
 * Labels are HTML laid over the SVG so they use the card's own fonts.
 */
export function OgChart({ spec, wallet, drawdownPct, paid, under = 'DEEPEST BAG', w, h }: OgChartProps) {
  const g = chartGeometry(spec, w, h)
  const [left, mid] = axisLabels(spec.from, spec.to)
  const buy = g.buys[g.topBuy]
  const [ex, ey] = g.end
  const showDepth = g.entryY !== null && drawdownPct !== null && ey > g.entryY + 12
  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', fontFamily: OG.mono, fontSize: 16, color: OG.ink3 }}>
        <span style={{ color: OG.ink }}>— price</span>
        {spec.entry && <span style={{ marginLeft: 20, color: OG.red }}>- - counted avg buy</span>}
        {buy && (
          <span style={{ display: 'flex', alignItems: 'center', marginLeft: 20, color: OG.mint }}>
            <span style={{ width: 10, height: 10, borderRadius: 5, background: OG.mint, marginRight: 7 }} />
            buy
          </span>
        )}
        <span style={{ display: 'flex', alignItems: 'center', marginLeft: 20, color: OG.amber }}>
          <span style={{ width: 10, height: 10, borderRadius: 5, background: OG.amber, marginRight: 7 }} />
          {paid === null ? '0:00' : 'payout'}
        </span>
      </div>
      <div style={{ display: 'flex', position: 'relative', width: w, height: h, marginTop: 16 }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse renders plain <img> */}
        <img src={chartSvg(g, w, h)} width={w} height={h} alt="" />
        {buy && wallet && (
          <div
            style={{
              ...pill,
              background: OG.mint,
              color: OG.bg,
              top: Math.max(0, buy[1] - 40),
              ...(buy[0] > w * 0.62 ? { right: w - buy[0] - 14 } : { left: Math.max(0, buy[0] - 14) }),
            }}
          >
            {`BUY · ${wallet}`}
          </div>
        )}
        {showDepth && (
          <div
            style={{
              ...pill,
              flexDirection: 'column',
              alignItems: 'flex-end',
              padding: '3px 7px',
              background: OG.bg,
              color: OG.red,
              right: w - ex + 22,
              top: (g.entryY! + ey) / 2 - 25,
            }}
          >
            <span style={{ fontSize: 22 }}>{`${drawdownPct!.toFixed(1)}%`}</span>
            <span style={{ fontSize: 13, fontWeight: 400, letterSpacing: 1.5, textTransform: 'uppercase' }}>{under}</span>
          </div>
        )}
        {paid !== null && (
          <div style={{ ...pill, background: OG.amber, color: OG.bg, fontSize: 17, right: w - ex - 8, top: Math.min(h - 32, ey + 18) }}>
            {`${PRACTICE_RUN ? '' : '+'}${paid.toFixed(3)} SOL`}
          </div>
        )}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', width: w, marginTop: 10, fontFamily: OG.mono, fontSize: 16, color: OG.ink3 }}>
        <span>{left}</span>
        <span>{mid}</span>
        <span style={{ color: OG.amber }}>0:00</span>
      </div>
    </div>
  )
}
