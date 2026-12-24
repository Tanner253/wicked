import { describe, expect, it } from 'vitest'
import type { TradeMark } from '@/data/view'
import { isLook, LOOK_NAMES, overlayPath, shouts, SHOUT_MOST } from './overlay'

const NOW = 1_000_000
const buy = (id: string, sol: number, more: Partial<TradeMark> = {}): TradeMark => ({ id, at: NOW - 5_000, wallet: `wallet-${id}`, side: 'buy', sol, ...more })

describe('the overlay’s address', () => {
  it('says only what differs from the usual', () => {
    expect(overlayPath('wick', 'full')).toBe('/overlay/wick/full')
    expect(overlayPath('wick', 'bar', { inSol: true })).toBe('/overlay/wick/bar?in=sol')
    expect(overlayPath('wick', 'card', { inSol: true, replay: true })).toBe('/overlay/wick/card?in=sol&replay=1')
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
