import { ImageResponse } from 'next/og'
import { connection } from 'next/server'
import { isAddress } from '@/live/address'
import { LAUNCHED, LIVE_TOKEN } from '@/live/public'
import { getLive, wrapped } from '@/live/server'
import { compact, shortAddress, sol } from './format'
import { OG, OG_SIZE, ogArt, ogFonts } from './og'
import { SITE_URL } from './site'
import { NAMES, YEAR, because, numbers, type Wrapped } from './wrapped'
import { LOOK, giftArt, kindArt, svgOf, uriOf } from './wrapped-art'

const CREAM = '#ebe0ca'
const INK = '#18181a'

interface Card {
  bg: string
  fg: string
  art: string
  top: string
  head: string
  line: string
  nums: { n: string; what: string }[]
}

function walletCard({ coin, wallet: w }: Wrapped): Card | null {
  if (!w) return null
  return { ...LOOK[w.kind], art: kindArt(w.kind), top: `${shortAddress(w.wallet)}’s ${YEAR} on $${coin.ticker}`, head: NAMES[w.kind], line: because(w, coin.ticker), nums: numbers(w) }
}

const coinCard = ({ coin }: Wrapped): Card => ({
  bg: '#9548e4',
  fg: '#ffffff',
  art: giftArt(),
  top: 'Wicked Wrapped',
  head: `$${coin.ticker}’s ${YEAR}`,
  line: 'What everybody did with it. Put in your wallet and light your own.',
  nums: [
    { n: coin.neverSold.toLocaleString('en-US'), what: 'never sold' },
    { n: sol(coin.paid.sol), what: `SOL paid to ${coin.paid.wallets}` },
    { n: compact(coin.burned.tokens), what: 'burned' },
  ],
})

/** Its text is set by hand: the longest name still fits on two lines. */
async function draw(c: Card, cache: string) {
  const [fonts, { mark }] = await Promise.all([ogFonts(), ogArt()])
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', background: c.bg, color: c.fg, fontFamily: OG.display }}>
        <div style={{ display: 'flex', flexDirection: 'column', width: 664, padding: '48px 0 46px 56px' }}>
          <div style={{ display: 'flex', alignItems: 'center' }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse renders plain <img> */}
            <img src={mark} width={46} height={46} alt="" style={{ borderRadius: 10 }} />
            <span style={{ marginLeft: 14, fontFamily: OG.mono, fontSize: 23, fontWeight: 600 }}>{c.top}</span>
          </div>
          <div style={{ display: 'flex', flex: 1, flexDirection: 'column', justifyContent: 'center' }}>
            <div style={{ display: 'flex', fontSize: c.head.length > 16 ? 88 : 108, fontWeight: 800, letterSpacing: -4, lineHeight: 0.92 }}>{c.head}</div>
            <div style={{ display: 'flex', marginTop: 22, maxWidth: 560, fontSize: 28, fontWeight: 600, lineHeight: 1.25 }}>{c.line}</div>
          </div>
          <div style={{ display: 'flex', borderTop: `3px solid ${c.fg}`, paddingTop: 16 }}>
            {c.nums.map(x => (
              <div key={x.what} style={{ display: 'flex', flexDirection: 'column', marginRight: 40 }}>
                <span style={{ fontSize: 56, fontWeight: 800, letterSpacing: -2, lineHeight: 1 }}>{x.n}</span>
                <span style={{ marginTop: 6, fontFamily: OG.mono, fontSize: 19 }}>{x.what}</span>
              </div>
            ))}
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'space-between', flex: 1, padding: '34px 30px 46px' }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse renders plain <img> */}
          <img src={uriOf(svgOf(c.art))} width={476} height={476} alt="" />
          <span style={{ display: 'flex', background: INK, color: CREAM, padding: '9px 18px', borderRadius: 8, fontFamily: OG.mono, fontSize: 22, fontWeight: 600 }}>{`${SITE_URL.replace(/^https?:\/\//, '')}/wrapped`}</span>
        </div>
      </div>
    ),
    { ...OG_SIZE, fonts, headers: { 'Cache-Control': cache } },
  )
}

const KEPT = 'public, max-age=60, s-maxage=300, stale-while-revalidate=3600'

/** The coin's card, made once a minute for everybody: any address can be typed into the link. */
let common: { at: number; png: Promise<ArrayBuffer> } | null = null
async function coinPng(year: Wrapped | null): Promise<Response> {
  if (!common || Date.now() - common.at > 60_000) {
    const plain: Card = { bg: '#9548e4', fg: '#ffffff', art: giftArt(), top: 'Wicked Wrapped', head: `Your ${YEAR}, wrapped`, line: 'Every buy, the wait, the drop, and what the pot paid.', nums: [] }
    const png = draw(year ? coinCard(year) : plain, KEPT).then(r => r.arrayBuffer())
    common = { at: Date.now(), png }
    png.catch(() => (common = null))
  }
  return new Response(await common.png, { headers: { 'Content-Type': 'image/png', 'Cache-Control': year ? KEPT : 'public, max-age=60, s-maxage=60' } })
}

/** The share card of a wallet's year. The coin's own for null, and for a wallet that has none. */
export async function drawWrapped(wallet: string | null): Promise<Response> {
  await connection()
  const live = LAUNCHED && LIVE_TOKEN ? await getLive().catch(() => null) : null
  const year = live && (await wrapped(live, LIVE_TOKEN!.ticker, wallet && isAddress(wallet) ? wallet : null).catch(() => null))
  const own = year && walletCard(year)
  return own ? draw(own, KEPT) : coinPng(year || null)
}
