import { randomBytes } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { rulesFor, wickRules } from '@/engine/listing'
import { newDoc } from './listings'
import { newWallet } from './testing'

const [OWN, PLATFORM, OTHER] = [newWallet(), newWallet(), newWallet()]
const SEED = randomBytes(32).toString('hex')
const GOOD = {
  NEXT_PUBLIC_TOKEN_MINT: OWN, NEXT_PUBLIC_PRACTICE_MINT: '', MONGODB_URI: 'mongodb://127.0.0.1:1', SOLANA_RPC_URL: 'https://rpc.example/key', CRON_SECRET: 'cron', PLATFORM_WALLET: PLATFORM,
  LISTINGS_OPEN: 'true', LISTING_WALLET_SEED: SEED, LISTING_WALLET_SEED_OLD: '', LISTING_PAYOUTS_ENABLED: '', LISTINGS_MAX: '', LISTINGS_BLOCKED: '', PAYOUTS_ENABLED: 'true', TOPBLAST_EXCLUDE: OTHER,
}

async function read(over: Partial<Record<keyof typeof GOOD, string>> = {}) {
  vi.resetModules()
  for (const [k, v] of Object.entries({ ...GOOD, ...over })) vi.stubEnv(k, v)
  return import('./listings-config')
}
afterEach(() => void vi.unstubAllEnvs())

describe('the listing settings', () => {
  it('leave listings closed until asked for, with nothing said to be missing', async () => {
    const m = await read({ LISTINGS_OPEN: '' })
    expect(m.listingsConfig()).toMatchObject({ open: 'closed', missing: [] })
    expect(m.listingsOpen()).toBe(false)
    expect((await read({ LISTINGS_OPEN: 'false' })).listingsConfig()!.open).toBe('closed')
  })

  it('open them for everybody, or for named coins, which keeps the public page a preview', async () => {
    const all = await read()
    const why = (m: typeof all, mint: string) => m.shut(m.listingsConfig()!, mint)?.why ?? null
    expect([all.listingsOpen(), why(all, OTHER), why(all, OWN)]).toEqual([true, null, 'This coin already has its own page here.'])
    const some = await read({ LISTINGS_OPEN: OTHER })
    expect([some.listingsOpen(), why(some, OTHER), why(some, newWallet())]).toEqual([false, null, 'Listings aren’t open to everybody yet.'])
    expect((await read({ LISTINGS_OPEN: 'yes please' })).listingsConfig()).toMatchObject({ open: 'closed', missing: [expect.stringMatching(/true, false, or coin addresses/)] })
  })

  it.each([
    ['LISTING_WALLET_SEED', '', /LISTING_WALLET_SEED is not set/],
    ['LISTING_WALLET_SEED', 'short', /LISTING_WALLET_SEED: it must be 64/],
    ['PLATFORM_WALLET', '', /PLATFORM_WALLET/],
    ['MONGODB_URI', '', /MONGODB_URI/],
    ['SOLANA_RPC_URL', '', /SOLANA_RPC_URL/],
    ['CRON_SECRET', '', /CRON_SECRET/],
  ] as const)('stay closed without a good %s (%j)', async (name, value, why) => {
    const m = await read({ [name]: value })
    expect(m.listingsOpen()).toBe(false)
    expect(m.listingsConfig()!.missing.join()).toMatch(why)
    expect(JSON.stringify(m.listingsConfig()!.missing)).not.toContain('short')
  })

  it('are not there at all on the demo site', async () => {
    expect((await read({ NEXT_PUBLIC_TOKEN_MINT: '' })).listingsConfig()).toBeNull()
  })

  it('give a listing what the site shares, and nothing of the site’s own coin', async () => {
    const m = await read({ LISTING_PAYOUTS_ENABLED: 'true', MIN_BURN_SOL: '0.3' } as never)
    const c = m.listingsConfig()!
    const settings = { winners: 5, split: 'even', roundMinutes: 30, holdMinutes: 60, minBalance: 100_000, minPot: 0.5 } as const
    const doc = newDoc({ mint: OTHER, wallet: 'W', seedId: 's', name: 'n', ticker: 't', settings, team: [], owner: 'o', signedAt: 1, signature: 'x' }, 1)
    const own = m.configFor(c, doc)
    expect(own).toMatchObject({ mint: OTHER, payoutKey: null, testPayoutKey: null, webhookSecret: null, excludeWallets: [], payoutsEnabled: true, payoutsOver: null, platformWallet: PLATFORM, practiceRun: false, minBurnSol: 0.3 })
    // 88/8/4 with nothing taken off the fees first, which only $WICK has.
    expect(own.rules).toEqual(rulesFor(settings))
    expect([own.rules.burnPct, own.rules.platformPct, own.rules.feeBurnPct ?? 0]).toEqual([8, 4, 0])
    expect(c.base.rules).toEqual(wickRules())
    expect([c.burnMint, own.burnEnabled]).toEqual([OWN, true])
  })

  it('pay only when listings’ own switch is on, and not with a broken setting', async () => {
    const doc = newDoc({ mint: OTHER, wallet: 'W', seedId: 's', name: 'n', ticker: 't', settings: { winners: 3, split: 'top', roundMinutes: 15, holdMinutes: 15, minBalance: 1_000, minPot: 0 }, team: [], owner: 'o', signedAt: 1, signature: 'x' }, 1)
    const paying = async (over: Parameters<typeof read>[0]) => {
      const m = await read(over)
      return m.configFor(m.listingsConfig()!, doc).payoutsEnabled
    }
    expect(await paying({})).toBe(false)
    expect(await paying({ LISTING_PAYOUTS_ENABLED: 'true' })).toBe(true)
    // Closing the door doesn't stop those already inside.
    expect(await paying({ LISTING_PAYOUTS_ENABLED: 'true', LISTINGS_OPEN: '' })).toBe(true)
    expect(await paying({ LISTING_PAYOUTS_ENABLED: 'true', PLATFORM_WALLET: '' })).toBe(false)
    expect(await paying({ LISTING_PAYOUTS_ENABLED: 'true', LISTING_WALLET_SEED_OLD: 'nope' })).toBe(false)
  })

  it('let nobody list before $WICK is live, except our own practice coin, which needs no burn', async () => {
    const before = await read({ NEXT_PUBLIC_TOKEN_MINT: '', NEXT_PUBLIC_PRACTICE_MINT: OTHER })
    const c = before.listingsConfig()!
    expect([c.open, before.listingsOpen(), c.burnMint, c.practiceMint]).toEqual(['open', false, null, OTHER])
    expect(before.shut(c, newWallet())?.why).toMatch(/open once \$WICK is live/)
    expect([before.shut(c, OTHER), before.needsBurn(c, OTHER)]).toEqual([null, false])
    // Once it is, everybody can, and that coin still skips the burn.
    const after = await read({ NEXT_PUBLIC_PRACTICE_MINT: OTHER })
    const d = after.listingsConfig()!
    const anybody = newWallet()
    expect([after.listingsOpen(), after.shut(d, OTHER), after.needsBurn(d, OTHER), after.shut(d, anybody), after.needsBurn(d, anybody)]).toEqual([true, null, false, null, true])
    // $WICK itself is never a listing, even if both settings name it.
    const both = await read({ NEXT_PUBLIC_PRACTICE_MINT: OWN })
    expect(both.shut(both.listingsConfig()!, OWN)?.status).toBe(409)
    // Nothing else can name the coin that skips it.
    expect((await read({ PRACTICE_MINT: OTHER, LISTING_PRACTICE_MINT: OTHER } as never)).listingsConfig()!.practiceMint).toBeNull()
  })

  it('say so when a blocked coin is misspelt, instead of leaving it on the site unnoticed', async () => {
    const c = (await read({ LISTINGS_BLOCKED: `${OTHER}, nonsense` })).listingsConfig()!
    expect([c.missing.length, c.missing[0], c.blocked.has(OTHER)]).toEqual([1, expect.stringMatching(/LISTINGS_BLOCKED: “nonsense”/), true])
  })

  it('never burn while $WICK isn’t live: in a practice run the coin on the site is somebody else’s', async () => {
    const m = await read({ NEXT_PUBLIC_TOKEN_MINT: '', NEXT_PUBLIC_PRACTICE_MINT: OWN })
    const c = m.listingsConfig()!
    expect(c.burnMint).toBeNull()
    expect(m.configFor(c, newDoc({ mint: OTHER, wallet: 'W', seedId: 's', name: 'n', ticker: 't', settings: { winners: 3, split: 'top', roundMinutes: 15, holdMinutes: 15, minBalance: 1_000, minPot: 0 }, team: [], owner: 'o', signedAt: 1, signature: 'x' }, 1))).toMatchObject({ burnEnabled: false, practiceRun: false })
  })
})
