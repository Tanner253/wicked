import { ImageResponse } from 'next/og'
import { connection } from 'next/server'
import { findAny, roundOn } from '@/data/listed'
import { tokenRules } from '@/data/token-rules'
import { rulesWith } from '@/engine/ballot'
import { demoRound } from '@/demo/rounds'
import { IS_LIVE, PRACTICE_RUN } from '@/live/public'
import { capOf } from '@/lib/cap'
import { depth, ordinal, shortAddress, sol } from '@/lib/format'
import { OG, OG_SIZE, OgChart, OgFrame, ogArt, ogFonts } from '@/lib/og'
import { SITE_URL } from '@/lib/site'

const CHART = { w: 580, h: 300 }

/**
 * The share card for one payout round, drawn from the round's own price data:
 * the wallet that was paid `only`, everyone who was paid if none is asked for,
 * or how the pot rolled over.
 */
export async function roundCard(slug: string, round: number, only?: number): Promise<ImageResponse> {
  const place = only ?? 1
  const token = await findAny(slug)
  let data = null
  if (token && IS_LIVE) {
    await connection()
    data = await roundOn(token, round, place)
  } else if (token) {
    data = await demoRound(slug, round, place)
  }
  const [fonts, { mark }] = await Promise.all([ogFonts(), ogArt()])

  if (!token || !data || (place > 1 && !data.result.winners.some(w => w.place === place))) {
    return new ImageResponse(
      (
        <OgFrame mark={mark}>
          <div style={{ display: 'flex', alignItems: 'center', fontSize: 64, fontWeight: 800 }}>No such payout.</div>
        </OgFrame>
      ),
      // The round may still settle: look again in a minute.
      { ...OG_SIZE, fonts, status: place > 1 ? 404 : 200, headers: { 'Cache-Control': 'public, max-age=60, s-maxage=60' } },
    )
  }

  const { result: r, prices, from, payoutPrice, buys } = data
  const status = r.status ?? (r.winners.length ? 'paid' : 'rollover')
  const top = status === 'paid' ? (r.winners.find(w => w.place === place) ?? r.winners[0]) : undefined
  // A round that paid several is about all of them. Its chart follows the deepest.
  const everyone = top != null && only == null && r.winners.length > 1
  const paid = everyone ? r.winners.reduce((s, w) => s + w.sol, 0) : (top?.sol ?? 0)
  const entry = top ? payoutPrice / (1 + top.drawdownPct / 100) : null
  const host = SITE_URL.replace(/^https?:\/\//, '')
  const label = { fontFamily: OG.mono, fontSize: 18, letterSpacing: 1, textTransform: 'uppercase' as const, color: OG.ink3 }

  return new ImageResponse(
    (
      <OgFrame
        mark={mark}
        tag={
          <>
            {(!IS_LIVE || PRACTICE_RUN) && <span style={{ color: OG.amber }}>{PRACTICE_RUN ? 'Practice · not $WICK · do not buy' : 'Demo'}</span>}
            {(!IS_LIVE || PRACTICE_RUN) && <span style={{ margin: '0 12px' }}>·</span>}
            <span>{`$${token.ticker} · round ${r.round}`}</span>
          </>
        }
        footer={`${host}/t/${slug}/payouts/${r.round}`}
      >
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', width: 470, paddingRight: 32 }}>
          {top ? (
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <div style={{ display: 'flex', ...label }}>{`${PRACTICE_RUN ? 'Would have been paid' : 'Paid'} when round ${r.round} ended · ${everyone ? `${r.winners.length} holders` : `${ordinal(top.place)} place`}`}</div>
              <div style={{ display: 'flex', alignItems: 'baseline', marginTop: 14, fontFamily: OG.mono, fontWeight: 600, color: PRACTICE_RUN ? OG.amber : OG.mint }}>
                <span style={{ fontSize: 96, letterSpacing: -5 }}>{`${PRACTICE_RUN ? '' : '+'}${sol(paid)}`}</span>
                <span style={{ marginLeft: 14, position: 'relative', top: -18, fontSize: 34, color: OG.ink2 }}>SOL</span>
              </div>
              <div style={{ display: 'flex', marginTop: 14, fontSize: 29, fontWeight: 600, lineHeight: 1.2 }}>
                {everyone
                  ? `${r.winners.length} holders shared it. The deepest was ${depth(top.drawdownPct)} below its counted average buy at 0:00.`
                  : `${shortAddress(top.wallet)} was ${depth(top.drawdownPct)} below its counted average buy at 0:00, and never sold or sent.`}
              </div>
              {/* The left column fits about 40 mono characters: the cap note gets its own line. */}
              <div style={{ display: 'flex', flexDirection: 'column', marginTop: 22, fontFamily: OG.mono, fontSize: 18, color: OG.ink3 }}>
                <span>{`pot ${sol(r.potBefore)} SOL · ${everyone ? '' : `${r.winners.length} ${PRACTICE_RUN ? 'picked' : 'paid'} · `}burn ${sol(r.split.burn)} SOL`}</span>
                {!everyone && capOf(r.potBefore, r.winners, rulesWith(tokenRules(token), r.ran)).capped[r.winners.indexOf(top)] && (
                  <span style={{ marginTop: 6, color: OG.amber }}>{`${ordinal(top.place)} capped at what it was down`}</span>
                )}
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <div style={{ display: 'flex', ...label }}>No payout at 0:00</div>
              <div style={{ display: 'flex', marginTop: 14, fontSize: 76, fontWeight: 800, lineHeight: 0.95, letterSpacing: -2 }}>{r.practice ? 'Practice round.' : 'Pot rolled over.'}</div>
              <div style={{ display: 'flex', marginTop: 20, fontSize: 30, fontWeight: 600, lineHeight: 1.22, color: OG.ink2 }}>
                {`${r.small ? `It pays from ${r.small.min} SOL.` : status === 'rollover' ? 'Nobody qualified.' : r.practice ? 'Payouts are off, so nothing was sent.' : r.locked ? 'Payouts were paused until a new all-time high.' : status === 'paused' ? 'Payouts were paused.' : 'Nothing was sent.'} ${sol(r.potBefore)} SOL carries into round ${r.round + 1}.`}
              </div>
            </div>
          )}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', flex: 1, borderLeft: `1px solid ${OG.line}`, paddingLeft: 32 }}>
          <OgChart
            spec={{ prices, from, to: r.at, entry, buys }}
            wallet={top ? shortAddress(top.wallet) : null}
            drawdownPct={top?.drawdownPct ?? null}
            paid={top?.sol ?? null}
            under={top && top.place > 1 ? `${ordinal(top.place)} DEEPEST` : 'DEEPEST BAG'}
            w={CHART.w}
            h={CHART.h}
          />
        </div>
      </OgFrame>
    ),
    // A settled round never changes, so the CDN keeps the card for good.
    { ...OG_SIZE, fonts, headers: { 'Cache-Control': 'public, max-age=86400, s-maxage=31536000, immutable' } },
  )
}
