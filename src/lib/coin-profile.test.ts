import { describe, expect, it } from 'vitest'
import { lookupCoin, mintFrom, readProfile } from './coin-profile'

const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'
const ANGEL = 'HGM45NY5sikaQA2CMkersaxxfiMdNrY8bkYPsTsKpump'
const SOL = 'So11111111111111111111111111111111111111112'
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'

// Trimmed from the real answers of 22 December 2026.
const dexBonk = [
  {
    chainId: 'solana',
    dexId: 'orca',
    baseToken: { address: BONK, name: 'Bonk', symbol: 'Bonk' },
    quoteToken: { address: SOL, symbol: 'SOL' },
    liquidity: { usd: 200921.67 },
    info: {
      imageUrl: 'https://cdn.dexscreener.com/cms/images/ba03?width=800',
      header: 'https://cdn.dexscreener.com/cms/images/e266?width=1500',
      websites: [{ url: 'https://www.bonkcoin.com', label: 'Website' }],
      socials: [
        { url: 'https://twitter.com/bonk_inu', type: 'twitter' },
        { url: 'https://t.me/Official_Bonk_Inu', type: 'telegram' },
      ],
    },
  },
]
const jupAngel = [
  {
    id: ANGEL,
    name: 'Wicked Angel OG',
    symbol: '$WICKED',
    icon: 'https://ipfs.io/ipfs/bafkreigtr4x7c7fx2jjl67x6nrzai6y4tdwqcij4u42ogeb2m4uxkhmn34',
    launchpad: 'pump.fun',
  },
]
const pool = (over: object = {}) => ({
  chainId: 'solana',
  dexId: 'pumpswap',
  baseToken: { address: ANGEL, name: 'Angel', symbol: 'ANGEL' },
  quoteToken: { address: SOL, symbol: 'SOL' },
  liquidity: { usd: 100 },
  ...over,
})

describe('readProfile', () => {
  it('takes art, banner and links from DexScreener', () => {
    const p = readProfile(BONK, dexBonk, null)!
    expect(p).toMatchObject({ name: 'Bonk', ticker: 'BONK' })
    expect(p.image).toContain('cdn.dexscreener.com')
    expect(p.banner).toContain('cdn.dexscreener.com')
    expect(p.links.map(l => l.label)).toEqual(['Website', 'X', 'Telegram'])
  })

  it('knows a small pump.fun coin that only Jupiter lists, and drops the $ from its ticker', () => {
    const p = readProfile(ANGEL, [], jupAngel)!
    expect(p).toMatchObject({ name: 'Wicked Angel OG', ticker: 'WICKED', banner: null, warning: null })
    expect(p.image).toContain('ipfs.io')
  })

  it('is null when neither list knows the coin, or only knows another one', () => {
    expect(readProfile(ANGEL, [], [])).toBeNull()
    expect(readProfile(ANGEL, dexBonk, [{ id: BONK, name: 'Bonk' }])).toBeNull()
  })

  it('never takes details from a pool where the coin is only the money', () => {
    const asQuote = { ...dexBonk[0], quoteToken: { address: ANGEL, symbol: 'X' } }
    expect(readProfile(ANGEL, [asQuote], [])).toBeNull()
  })

  it('warns about coins that can’t fill a pot', () => {
    expect(readProfile(BONK, dexBonk, null)!.warning).toMatch(/doesn’t look like a pump\.fun coin/)
    expect(readProfile(ANGEL, [pool({ quoteToken: { address: USDC, symbol: 'USDC' } })], jupAngel)!.warning).toMatch(/paired with USDC, not SOL/)
    expect(readProfile(ANGEL, [pool()], null)!.warning).toBeNull()
    // Anyone can open a second pool: one against SOL is enough.
    expect(readProfile(ANGEL, [pool({ quoteToken: { address: USDC, symbol: 'USDC' }, liquidity: { usd: 9e9 } }), pool()], null)!.warning).toBeNull()
  })

  it('refuses hostile links, art and text', () => {
    const p = readProfile(
      ANGEL,
      [
        pool({
          info: {
            imageUrl: 'https://evil.example/track.png',
            header: 'http://cdn.dexscreener.com/plain.png',
            websites: [{ url: 'javascript:alert(1)' }, { url: 'https://user:pw@good.example/' }, { url: 7 }],
            socials: [{ url: 'data:text/html,x', type: 'twitter' }, { url: 'https://odd.example', type: 'myspace' }, null, 'x'],
          },
        }),
      ],
      [{ id: ANGEL, name: '\u202Eevil\u0000\n name\u200B' + 'x'.repeat(90), symbol: '<b>', website: 'https://ok.example/', icon: {} }],
    )!
    expect(p.image).toBeNull()
    expect(p.banner).toBeNull()
    expect(p.links).toEqual([{ label: 'Website', url: 'https://ok.example/' }])
    expect(p.name).toMatch(/^evil name?x+$/)
    expect(p.name!.length).toBe(40)
    // Jupiter's symbol can't be a ticker, so the pool's is used.
    expect(p.ticker).toBe('ANGEL')
  })

  it('survives answers of the wrong shape', () => {
    for (const junk of [null, 'x', 5, {}, [null], [[]], [{ baseToken: null }]]) expect(readProfile(ANGEL, junk, junk)).toBeNull()
  })
})

describe('mintFrom', () => {
  it('finds the address in a pasted link', () => {
    expect(mintFrom(`  ${ANGEL} `)).toBe(ANGEL)
    expect(mintFrom(`https://pump.fun/coin/${ANGEL}`)).toBe(ANGEL)
    expect(mintFrom(`https://solscan.io/token/${BONK}?cluster=mainnet#txs`)).toBe(BONK)
  })

  it('leaves anything else as typed, so its error still makes sense', () => {
    expect(mintFrom('hello')).toBe('hello')
    expect(mintFrom('https://pump.fun/coin/')).toBe('https://pump.fun/coin/')
  })
})

describe('lookupCoin', () => {
  const answer = (dex: unknown, jup: unknown) =>
    (async (url: string) => {
      const body = String(url).includes('dexscreener') ? dex : jup
      if (body instanceof Error) throw body
      return typeof body === 'number' ? new Response('', { status: body }) : Response.json(body)
    }) as unknown as typeof fetch
  const never = new AbortController().signal

  it('needs only one of the two lists', async () => {
    expect(await lookupCoin(ANGEL, never, answer(429, jupAngel))).toMatchObject({ status: 'found', profile: { ticker: 'WICKED' } })
    expect(await lookupCoin(BONK, never, answer(dexBonk, new Error('offline')))).toMatchObject({ status: 'found', profile: { ticker: 'BONK' } })
  })

  it('tells a coin nobody lists from a lookup that failed', async () => {
    expect(await lookupCoin(ANGEL, never, answer([], []))).toEqual({ status: 'unknown' })
    expect(await lookupCoin(ANGEL, never, answer([], 500))).toEqual({ status: 'failed' })
    expect(await lookupCoin(ANGEL, never, answer(new Error('offline'), new Error('offline')))).toEqual({ status: 'failed' })
  })
})
