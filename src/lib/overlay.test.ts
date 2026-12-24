import { describe, expect, it } from 'vitest'
import type { TradeMark } from '@/data/view'
import nextConfig from '../../next.config'
import { embedCode, isLook, LOOK_NAMES, overlayPath, shouts, SHOUT_MOST } from './overlay'

const NOW = 1_000_000
const buy = (id: string, sol: number, more: Partial<TradeMark> = {}): TradeMark => ({ id, at: NOW - 5_000, wallet: `wallet-${id}`, side: 'buy', sol, ...more })

describe('the overlay’s address', () => {
  it('says only what differs from the usual', () => {
    expect(overlayPath('wick', 'full')).toBe('/overlay/wick/full')
    expect(overlayPath('wick', 'bar', { inSol: true })).toBe('/overlay/wick/bar?in=sol')
    expect(overlayPath('wick', 'card', { inSol: true, replay: true })).toBe('/overlay/wick/card?in=sol&replay=1')
    expect(overlayPath('wick', 'card', { onSite: true })).toBe('/overlay/wick/card?on=site')
  })
  it('knows its looks and nothing else', () => {
    expect(LOOK_NAMES).toEqual(['full', 'bar', 'card'])
    expect(isLook('bar')).toBe(true)
    expect(isLook('toString')).toBe(false)
  })
})

describe('buys called out on stream', () => {
  it('leaves out sales, crumbs, old news, buybacks and the payout wallet', () => {
    const fresh = [
      buy('ok', 0.4),
      buy('sale', 3, { side: 'sell' }),
      buy('crumb', 0.049),
      buy('old', 3, { at: NOW - 61_000 }),
      buy('back', 3, { buyback: true }),
      buy('nobody', 3, { wallet: null }),
      buy('ours', 3, { wallet: 'payouts' }),
    ]
    expect(shouts([], fresh, NOW, 'payouts').map(t => t.id)).toEqual(['ok'])
  })
  it('plays them in the order they happened', () => {
    const fresh = [buy('second', 0.2, { at: NOW - 1_000 }), buy('first', 0.1, { at: NOW - 9_000 })]
    expect(shouts([], fresh, NOW, null).map(t => t.id)).toEqual(['first', 'second'])
  })
  it('keeps the biggest when too many wait, those already waiting included', () => {
    const waiting = [buy('small', 0.06, { at: NOW - 20_000 }), buy('big', 5, { at: NOW - 19_000 })]
    const fresh = [buy('a', 1, { at: NOW - 3_000 }), buy('b', 2, { at: NOW - 2_000 })]
    const next = shouts(waiting, fresh, NOW, null)
    expect(next).toHaveLength(SHOUT_MOST)
    expect(next.map(t => t.id)).toEqual(['big', 'a', 'b'])
  })
})

describe('the code for a website', () => {
  it('only works for the overlay: no other page may be put on somebody else’s site', async () => {
    const rules = (await nextConfig.headers!()).flatMap(r => r.headers.map(h => ({ on: r.source, ...h })))
    const framed = rules.filter(h => h.key === 'Content-Security-Policy').map(h => [h.on, /frame-ancestors ([^;]*)/.exec(h.value)![1]])
    // The last one that fits a page counts, so the rule for every page has to come first.
    expect(framed).toEqual([
      ['/:path*', "'none'"],
      ['/overlay/:path*', '*'],
    ])
    expect(rules.filter(h => h.key === 'X-Frame-Options').map(h => [h.on, h.value])).toEqual([['/:path((?!overlay/).*)', 'DENY']])
  })

  it('is one frame with the coin in it', () => {
    expect(embedCode('https://gotwicked.fun', 'wick', 'WICK', 'card')).toBe(
      '<iframe src="https://gotwicked.fun/overlay/wick/card?on=site" title="The live $WICK pot on Wicked" loading="lazy" style="display:block;width:100%;max-width:440px;aspect-ratio:440/640;border:0;color-scheme:light"></iframe>',
    )
  })

  it('can’t be broken out of by a ticker', () => {
    const code = embedCode('https://gotwicked.fun', 'mint', '"><script>x</script>&', 'bar', { inSol: true })
    expect(code).toContain('title="The live $&#34;&#62;&#60;script&#62;x&#60;/script&#62;&#38; pot on Wicked"')
    expect(code).toContain('src="https://gotwicked.fun/overlay/mint/bar?on=site&#38;in=sol"')
    expect(code.match(/</g)).toHaveLength(2)
  })
})
