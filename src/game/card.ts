import { BAGHOLDER } from '@/components/site/Bagholder'
import { spikes, INK } from './prints'
import type { Shared } from './rival'

export { cardId, readCard, type Shared } from './rival'

/**
 * The picture of a run that goes along when it is shared: its own fuse, candle
 * by candle, and where it ended. Everything on it is in its address, so the
 * same picture can be made in the browser and by the server.
 */

export const CARD = { w: 1200, h: 630 }
const n1 = (v: number) => v.toFixed(1)
const star = (x: number, y: number, r: number, count: number, seed: number, ink: string, inner: number) =>
  `<path fill="${ink}" d="M${spikes(x, y, r, count, seed, inner).map(([a, b]) => `${n1(a)} ${n1(b)}`).join('L')}Z"/>`

/** Everything but the words, as an SVG. */
export function cardArt({ fuse }: Shared): string {
  const { w, h } = CARD
  const parts: string[] = []
  // Halftone, as everywhere.
  parts.push(
    `<defs><pattern id="d" width="9" height="9" patternUnits="userSpaceOnUse"><circle cx="2.25" cy="2.25" r="1.5" fill="${INK.paper}"/><circle cx="6.75" cy="6.75" r="1.5" fill="${INK.paper}"/></pattern>` +
      `<pattern id="s" width="5" height="5" patternUnits="userSpaceOnUse"><circle cx="1.25" cy="1.25" r="1" fill="${INK.paper}"/><circle cx="3.75" cy="3.75" r="1" fill="${INK.paper}"/></pattern></defs>`,
    `<rect width="${w}" height="${h}" fill="${INK.paper}"/>`,
    `<circle cx="760" cy="236" r="196" fill="#2b2437"/><circle cx="760" cy="236" r="196" fill="url(#d)"/>`,
  )
  const bars = fuse.slice(1)
  const [left, right, top, low] = [470, 1056, 150, 560]
  // A short run has few candles: they stay candles, and stand at the end where it went off.
  const each = (right - left) / Math.max(9, bars.length)
  const from = right - bars.length * each
  const y = (f: number) => low - 96 - f * (low - 96 - top - 90)
  let was = fuse[0]
  bars.forEach((f, i) => {
    const x = from + i * each
    const at = y(f)
    const last = i === bars.length - 1
    const ink = last ? INK.red : f > was ? INK.mint : INK.violet
    was = f
    const bw = each - 4
    if (last) return
    parts.push(
      `<rect x="${n1(x + bw / 2 - 1.5)}" y="${n1(at)}" width="3" height="${n1(low + 34 - at)}" fill="${ink}"/>`,
      `<rect x="${n1(x)}" y="${n1(at)}" width="${n1(bw)}" height="${n1(low - at)}" fill="${ink}"/>`,
      `<rect x="${n1(x + bw * 0.52)}" y="${n1(at)}" width="${n1(bw * 0.48)}" height="${n1(low - at)}" fill="url(#s)"/>`,
      `<rect x="${n1(x + bw * 0.86)}" y="${n1(at)}" width="${n1(bw * 0.14)}" height="${n1(low - at)}" fill="${INK.violetDeep}"/>`,
      `<rect x="${n1(x)}" y="${n1(at)}" width="${n1(bw)}" height="4" fill="${INK.cream}"/>`,
    )
  })
  // Where it went off: at the end of whatever was left.
  const [bx, by] = [right - each / 2 - 6, Math.min(low - 120, y(fuse[fuse.length - 2] ?? 0) + 34)]
  parts.push(star(bx, by, 236, 17, 1.3, INK.violet, 0.36), star(bx, by, 170, 19, 2.1, INK.cream, 0.48), star(bx, by, 92, 13, 0.4, INK.amber, 0.52), star(bx, by, 56, 11, 3.2, INK.red, 0.55))
  parts.push(`<g transform="translate(${n1(bx + 6)} ${n1(Math.max(96, by - 206))}) rotate(68) scale(0.92) translate(-45 -91)"><path d="${BAGHOLDER}" fill="${INK.cream}" stroke="${INK.paper}" stroke-width="5" paint-order="stroke"/></g>`)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${parts.join('')}</svg>`
}

/** Where the words go, in the picture's own units, for whoever sets them: baselines, and sizes. */
export const LINES = {
  title: { x: 60, y: 150, size: 88 },
  score: { x: 56, y: 366, size: 132 },
  facts: { x: 60, y: 432, size: 26, gap: 38 },
  foot: { x: 60, y: 576, size: 22 },
} as const

export const factsOf = (s: Shared, rank: string): string[] => [`SOLAMIs, over ${s.candles.toLocaleString('en-US')} ${s.candles === 1 ? 'candle' : 'candles'}`, `Best streak ×${s.streak}`, `Rank: ${rank}`]

/** Long scores are set smaller: the chart begins where the column ends. */
export const scoreSize = (score: number): number => Math.min(LINES.score.size, Math.floor(900 / score.toLocaleString('en-US').length))
