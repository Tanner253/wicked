import { ImageResponse } from 'next/og'
import { connection } from 'next/server'
import { findAny, liveOf } from '@/data/listed'
import { isAddress } from '@/live/address'
import { IS_LIVE, PRACTICE_RUN } from '@/live/public'
import { paidTo } from '@/live/server'
import { BRAND } from './brand'
import { shortAddress, sol } from './format'
import { OG, OG_SIZE, OgFrame, ogArt, ogFonts } from './og'
import { sticks, times } from './paid-wallet'
import { SITE_URL } from './site'

/** Where the sticks stand, one for each payout. */
const PIC = { w: 560, h: 300, stick: 46, least: 34, fuse: 30 }

/** The tops and middles of the sticks, and the picture of them. */
function dynamite(bars: ReturnType<typeof sticks>) {
  const slot = PIC.w / Math.max(bars.length, 3)
  const from = (PIC.w - slot * bars.length) / 2
  const room = PIC.h - PIC.fuse - 34
  const at = bars.map((b, i) => ({ ...b, mid: from + slot * (i + 0.5), h: Math.max(PIC.least, b.tall * room) }))
  const n = (v: number) => v.toFixed(1)
  const parts = at.map(({ mid, h }) => {
    const [x, y, w] = [mid - PIC.stick / 2, PIC.h - h, PIC.stick]
    const straps = [0.24, 0.7].map(k => `<rect x="${n(x - 1)}" y="${n(y + h * k)}" width="${w + 2}" height="7" fill="${OG.bg}"/>`)
    return [
      `<path d="M${n(mid)} ${n(y)}c0 -12 10 -10 9 -${PIC.fuse - 6}" fill="none" stroke="${OG.ink}" stroke-width="4" stroke-linecap="round"/><circle cx="${n(mid + 9)}" cy="${n(y - PIC.fuse + 5)}" r="6" fill="${OG.mint}"/>`,
      `<rect x="${n(x)}" y="${n(y)}" width="${w}" height="${n(h)}" rx="5" fill="${OG.red}"/><path d="M${n(x + w * 0.68)} ${n(y)}h${n(w * 0.32 - 5)}a5 5 0 0 1 5 5v${n(h - 10)}a5 5 0 0 1 -5 5h-${n(w * 0.32 - 5)}z" fill="${BRAND.violet}"/>`,
      ...(h > 70 ? straps : straps.slice(0, 1)),
      `<rect x="${n(x)}" y="${n(y)}" width="${w}" height="7" rx="3" fill="${OG.ink}"/>`,
    ].join('')
  })
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PIC.w} ${PIC.h}">${parts.join('')}<path d="M0 ${PIC.h - 1}H${PIC.w}" stroke="${OG.line}" stroke-width="2"/></svg>`
  return { src: `data:image/svg+xml;base64,${btoa(svg)}`, at, slot }
}

const png = { 'content-type': 'image/png' }
/** For a wallet that was never paid. The same for all of them, so it is drawn once. */
let nobody: Promise<ArrayBuffer> | null = null

async function notPaid(): Promise<Response> {
  nobody ??= Promise.all([ogFonts(), ogArt()]).then(([fonts, { mark }]) =>
    new ImageResponse(
      (
        <OgFrame mark={mark}>
          <div style={{ display: 'flex', alignItems: 'center', fontSize: 84, fontWeight: 800, letterSpacing: -2 }}>{BRAND.line}</div>
        </OgFrame>
      ),
      { ...OG_SIZE, fonts },
    ).arrayBuffer(),
  )
  nobody.catch(() => (nobody = null))
  return new Response(await nobody, { headers: { ...png, 'Cache-Control': 'public, max-age=60, s-maxage=60' } })
}

/** The share card of a wallet the pot has paid: how much in all, how often, and a stick for each payout. */
export async function drawPaid(slug: string, wallet: string): Promise<Response> {
  await connection()
  const token = IS_LIVE && !PRACTICE_RUN && isAddress(wallet) ? await findAny(slug) : undefined
  const live = token ? await liveOf(token).catch(() => null) : null
  const p = live && (await paidTo(live, wallet).catch(() => null))
  if (!token || !p) return notPaid()
  const [fonts, { mark }] = await Promise.all([ogFonts(), ogArt()])

  const n = p.rounds.length
  const bars = sticks(p.rounds)
  const { src, at, slot } = dynamite(bars)
  const total = `+${sol(p.sol)}`
  const label = { fontFamily: OG.mono, fontSize: 18, letterSpacing: 1, textTransform: 'uppercase' as const, color: OG.ink3 }
  const under = { display: 'flex', position: 'absolute' as const, justifyContent: 'center', width: slot, fontFamily: OG.mono }

  return new ImageResponse(
    (
      <OgFrame mark={mark} tag={<span style={{ textTransform: 'none' }}>{`$${token.ticker} · ${shortAddress(wallet)}`}</span>} footer={`${SITE_URL.replace(/^https?:\/\//, '')}/winners`}>
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', width: 476, paddingRight: 28 }}>
          <div style={{ display: 'flex', ...label }}>{`#${p.place} of ${p.wallets} paid wallets`}</div>
          <div style={{ display: 'flex', alignItems: 'baseline', marginTop: 12, fontSize: Math.min(100, 640 / total.length), fontWeight: 800, letterSpacing: -3, lineHeight: 1, color: OG.mint }}>
            {total}
            <span style={{ marginLeft: 14, fontSize: 46, letterSpacing: -1 }}>SOL</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', marginTop: 20, fontSize: 36, fontWeight: 600, lineHeight: 1.2 }}>
            {(n === 1 ? ['Got wicked. Got paid.'] : [`Got wicked ${times(n)}.`, `Got paid ${times(n)}.`]).map(line => (
              <span key={line}>{line}</span>
            ))}
          </div>
          {p.neverSold && <div style={{ display: 'flex', marginTop: 20, fontFamily: OG.mono, fontSize: 20, color: OG.ink3 }}>{`never sold a single $${token.ticker}`}</div>}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', flex: 1, borderLeft: `1px solid ${OG.line}`, paddingLeft: 40 }}>
          <div style={{ display: 'flex', position: 'relative', width: PIC.w, height: PIC.h + 34 }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse renders plain <img> */}
            <img src={src} width={PIC.w} height={PIC.h} alt="" />
            {at.map(b => (
              <div key={b.round} style={{ ...under, left: b.mid - slot / 2, top: PIC.h - b.h - PIC.fuse - 32, fontSize: bars.length > 6 ? 18 : 22, fontWeight: 600, color: OG.mint }}>
                {sol(b.sol)}
              </div>
            ))}
            {at.map(b => (
              <div key={`r${b.round}`} style={{ ...under, left: b.mid - slot / 2, top: PIC.h + 10, fontSize: 17, color: OG.ink3 }}>
                {bars.length > 5 ? `${b.round}` : `round ${b.round}`}
              </div>
            ))}
          </div>
          {n > bars.length && <div style={{ display: 'flex', marginTop: 10, fontFamily: OG.mono, fontSize: 17, color: OG.ink3 }}>{`the last ${bars.length} of ${n}`}</div>}
        </div>
      </OgFrame>
    ),
    { ...OG_SIZE, fonts, headers: { 'Cache-Control': 'public, max-age=60, s-maxage=120, stale-while-revalidate=300' } },
  )
}
