import { describe, expect, it } from 'vitest'
import { SOURCES, fetchSolUsd } from './sol-price'

const answers = (by: Record<string, unknown>) =>
  (async (url: string) => {
    const name = SOURCES.find(s => s.url === url)!.name
    if (!(name in by)) throw new Error('down')
    return Response.json(by[name], { status: by[name] === 'refused' ? 503 : 200 })
  }) as unknown as typeof fetch

const coinbase = { data: { amount: '57.461', base: 'SOL', currency: 'USD' } }
const kraken = { result: { SOLUSD: { c: ['57.40000', '0.5'] } } }
const jupiter = { So11111111111111111111111111111111111111112: { usdPrice: 57.4458 } }

describe('the dollar price of SOL', () => {
  it('takes the first feed that answers', async () => {
    expect(await fetchSolUsd(answers({ Coinbase: coinbase, Kraken: kraken, Jupiter: jupiter }))).toBe(57.46)
  })
  it('moves on from a feed that is down, refuses, or answers nonsense', async () => {
    expect(await fetchSolUsd(answers({ Kraken: kraken }))).toBe(57.4)
    expect(await fetchSolUsd(answers({ Coinbase: 'refused', Kraken: { result: {} }, Jupiter: jupiter }))).toBe(57.45)
    expect(await fetchSolUsd(answers({ Coinbase: { data: { amount: '0' } }, Kraken: { error: ['x'] }, Jupiter: null }))).toBeNull()
  })
})
