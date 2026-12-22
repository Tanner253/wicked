import { afterEach, describe, expect, it, vi } from 'vitest'
import { LiveUniverse } from '@/data/live-universe'
import type { MarketView } from '@/data/view'
import type { Ranked } from '@/engine/ranking'
import { DEFAULT_RULES } from '@/engine/rules'
import type { LiveResult } from '@/live/snapshot'
import { dueLook, LINE_MS, lineAlert, paidAlert, PAID_FROM_MS, PAID_UNTIL_MS } from './alerts'

const fmt = (n: number) => `${n.toFixed(4)} SOL`
const row = (wallet: string, place: number | null, lossSol = 50) => ({ holder: { wallet }, verdict: { eligible: place != null, lossSol, drawdownPct: -50 }, place }) as unknown as Ranked
const market = (over: Partial<Record<keyof MarketView, unknown>> = {}) =>
  ({ round: 7, msLeft: 110_000, pot: 1, minPot: 0.01, holdsBack: null, rules: DEFAULT_RULES, ranked: () => [row('a', 1), row('b', 2), row('c', 3), row('d', 4), row('e', null)], ...over }) as unknown as MarketView

describe('dueLook', () => {
  const at = (o: Partial<Parameters<typeof dueLook>[0]> = {}) => dueLook({ round: 7, msLeft: 600_000, sinceEnd: 300_000, told: { line: 6, paid: 6 }, ...o })
  it('asks once near the end of a round and once after it', () => {
    expect(at()).toBeNull()
    expect(at({ msLeft: LINE_MS, sinceEnd: 750_000 })).toBe('line')
    expect(at({ msLeft: LINE_MS, told: { line: 7, paid: 6 } })).toBeNull()
    expect(at({ msLeft: 0 })).toBeNull()
    expect(at({ sinceEnd: PAID_FROM_MS, told: { line: 6, paid: 5 } })).toBe('paid')
    expect(at({ sinceEnd: PAID_FROM_MS - 1, told: { line: 6, paid: 5 } })).toBeNull()
    expect(at({ sinceEnd: PAID_UNTIL_MS, told: { line: 6, paid: 5 } })).toBeNull()
  })
  it('has nothing to look back at in the first round', () => {
    expect(at({ round: 1, sinceEnd: PAID_FROM_MS, told: { line: 0, paid: 0 } })).toBeNull()
  })
  it('catches both even when the browser only wakes the tab once a minute', () => {
    for (let phase = 0; phase < 60_000; phase += 5_000) {
      const seen: string[] = []
      const told = { line: 6, paid: 5 }
      for (let since = phase; since < 900_000; since += 60_000) {
        const due = dueLook({ round: 7, msLeft: 900_000 - since, sinceEnd: since, told })
        if (due) told[due] = due === 'line' ? 7 : 6
        if (due) seen.push(due)
      }
      expect(seen).toEqual(['paid', 'line'])
    }
  })
})

describe('lineAlert', () => {
  it('tells only a wallet the round would pay, and how much', () => {
    const alert = lineAlert(market(), 'b', fmt)
    expect(alert).toMatchObject({ tag: 'wicked-line-7', title: 'You’re #2 in line' })
    expect(alert!.body).toMatch(/^0\.2\d+ SOL is yours in 2 min if the price stays here\.$/)
    expect(lineAlert(market(), 'd', fmt)).toBeNull()
    expect(lineAlert(market(), 'e', fmt)).toBeNull()
    expect(lineAlert(market(), 'nobody', fmt)).toBeNull()
  })
  it('promises nothing when nothing would be sent', () => {
    expect(lineAlert(market({ holdsBack: 'off' }), 'a', fmt)).toBeNull()
    expect(lineAlert(market({ pot: 0.002, minPot: 0.05 }), 'a', fmt)).toBeNull()
  })
})

describe('paidAlert', () => {
  const result = (status: string) => ({ round: 6, status, winners: [{ wallet: 'a', sol: 0.25 }] }) as unknown as LiveResult
  it('only speaks of a payout that landed, to the wallet it went to', () => {
    expect(paidAlert(result('paid'), 'a', fmt)).toEqual({ tag: 'wicked-paid-6', title: 'Got wicked, got paid', body: 'Round 6 sent you 0.2500 SOL.' })
    expect(paidAlert(result('paid'), 'b', fmt)).toBeNull()
    expect(paidAlert(result('failed'), 'a', fmt)).toBeNull()
  })
})

describe('a hidden tab', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('asks the server only when alerts call for it', async () => {
    const start = Date.now() - 60_000
    const ask = vi.fn(async () => Response.json({ start, serverNow: Date.now(), rules: DEFAULT_RULES, results: [], trades: [], holders: [], prices: [] }))
    vi.stubGlobal('fetch', ask)
    vi.stubGlobal('document', { visibilityState: 'hidden', addEventListener() {}, removeEventListener() {} })
    const u = new LiveUniverse()
    const stop = u.subscribe(() => {})
    expect(ask).not.toHaveBeenCalled()
    expect(await u.refresh()).toBe(true)
    expect(ask).toHaveBeenCalledTimes(1)
    ask.mockRejectedValueOnce(new Error('offline'))
    expect(await u.refresh()).toBe(false)
    stop()
  })
})
