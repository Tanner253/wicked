import { describe, expect, it } from 'vitest'
import fixtures from './__fixtures__/events.json'
import { decodeInstructionData, toTrade, type Market } from './events'

// Expected values come from each transaction's own pre/post token balances,
// not from the decoder, so these tests pin the byte offsets to reality.

describe('pump.fun bonding-curve TradeEvent (real mainnet tx)', () => {
  const event = decodeInstructionData(fixtures.curveTrade.data)

  it('decodes the trader and exact amounts', () => {
    expect(event).toEqual({
      kind: 'curve',
      mint: '4BBnPCMP5Jd76sUreNEEQVCRq1VtseX3YVKXfoJTpump',
      user: 'B16FRd1YUE6Ktfxej2vxauKVnTpYjGNoSkRfjdMntaap',
      isBuy: false,
      solAmount: 171_255_251n,
      tokenAmount: 4_812_650_913_285n,
      timestamp: 1_797_756_744,
      // 0.3% of the trade, as pump.fun charges for the creator at this market cap.
      creatorFee: 513_766n,
    })
  })

  it('becomes a sell for its own mint and nothing for another', () => {
    const market: Market = { mint: '4BBnPCMP5Jd76sUreNEEQVCRq1VtseX3YVKXfoJTpump', decimals: 6, pools: {} }
    expect(toTrade(event!, market, 'sig')).toMatchObject({ side: 'sell', tokens: 4_812_650.913285, sol: 0.171255251, venue: 'curve' })
    expect(toTrade(event!, { ...market, mint: 'other' }, 'sig')).toBeNull()
  })
})

describe('PumpSwap events in a pool that holds WSOL as the base (real mainnet txs)', () => {
  it('reads a pool "buy" that spends our token as a SELL of it', () => {
    const event = decodeInstructionData(fixtures.ammBuy.data)
    expect(event).toMatchObject({
      kind: 'amm',
      isBaseBuy: true,
      pool: 'Dr5zYen3NWWKzJMTdNUCrrTHZhB2WazSXcw8nVP2M2Km',
      user: 'EpASBGaKEPjx76ouKspQH59djbdjmqWSwvo3xmUHEU1',
      baseAmount: 442_002_511n,
      quoteAmount: 685_044_970_497n,
    })
    const market: Market = {
      mint: '6Y3Thy7v1vJYJT7RYhWugYXw4y5YzcUhfATbAYKRH6bZ',
      decimals: 6,
      pools: { Dr5zYen3NWWKzJMTdNUCrrTHZhB2WazSXcw8nVP2M2Km: { tokenSide: 'quote', quoteDecimals: 6 } },
    }
    // The user's balance of the token fell by exactly 685,044.970497.
    expect(toTrade(event!, market, 'sig')).toMatchObject({ side: 'sell', tokens: 685_044.970497, sol: 0.442002511, venue: 'amm' })
  })

  it('reads a pool "sell" of WSOL as a BUY of our token, net of fees', () => {
    const event = decodeInstructionData(fixtures.ammSell.data)
    expect(event).toMatchObject({
      kind: 'amm',
      isBaseBuy: false,
      pool: 'FmYCFJXgvAtoYN2FpdCP5x5GMmASPqycrLbfBT9YBcHf',
      user: '7v7yNmFHVyZYxS9j6txJ2C6GiP8JupaRuTMyWThhVYFf',
      baseAmount: 1_087_616_465n,
    })
    const market: Market = {
      mint: 'N7Uajz85wwvVpLkbYTsAdArLF2qQvA5cFx51VvsPdRa',
      decimals: 6,
      pools: { FmYCFJXgvAtoYN2FpdCP5x5GMmASPqycrLbfBT9YBcHf: { tokenSide: 'quote', quoteDecimals: 6 } },
    }
    // The user's balance of the token rose by exactly 4,061,965.558708.
    expect(toTrade(event!, market, 'sig')).toMatchObject({ side: 'buy', tokens: 4_061_965.558708, sol: 1.087616465, venue: 'amm' })
  })

  it('ignores pools that are not listed for the market', () => {
    const event = decodeInstructionData(fixtures.ammSell.data)!
    expect(toTrade(event, { mint: 'x', decimals: 6, pools: {} }, 'sig')).toBeNull()
  })
})

describe('malformed input', () => {
  it('returns null for unknown or truncated data', () => {
    expect(decodeInstructionData('')).toBeNull()
    expect(decodeInstructionData('11111111')).toBeNull()
    expect(decodeInstructionData(fixtures.curveTrade.data.slice(0, 40))).toBeNull()
  })
})
