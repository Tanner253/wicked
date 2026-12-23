import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import bs58 from 'bs58'
import { configWith, listingsWorld, newCreator, newSecret } from './listings-testing'
import { newSig, newWallet } from './testing'

/**
 * The listing routes, from the outside: what they answer, and that nothing
 * secret is ever in it, whatever goes wrong behind them.
 */

let world: ReturnType<typeof listingsWorld> | null = null
let broken: Error | null = null

const later: (() => unknown)[] = []
vi.mock('next/server', () => ({ connection: async () => undefined, after: (run: () => unknown) => void later.push(run) }))
vi.mock('./listings-server', async original => ({
  ...(await original<typeof import('./listings-server')>()),
  getListings: async () => {
    if (broken) throw broken
    return world?.listings ?? null
  },
}))

const [list, status, coin, want, burn, burnTx, minute, catalog, state, wallet, card] = await Promise.all([
  import('@/app/api/listings/route'),
  import('@/app/api/listings/[mint]/route'),
  import('@/app/api/listings/[mint]/coin/route'),
  import('@/app/api/listings/[mint]/want/route'),
  import('@/app/api/listings/[mint]/burn/route'),
  import('@/app/api/listings/[mint]/burn/transaction/route'),
  import('@/app/api/live/listings/tick/route'),
  import('@/app/api/live/listings/route'),
  import('@/app/api/live/coin/[mint]/state/route'),
  import('@/app/api/live/coin/[mint]/wallet/[address]/route'),
  import('@/app/t/[slug]/card/route'),
])

const post = (body: unknown, raw = JSON.stringify(body)) => list.POST(new Request('https://gotwicked.fun/api/listings', { method: 'POST', body: raw, headers: { 'x-forwarded-for': '203.0.113.7' } }))
const send = (body: unknown) => new Request('https://gotwicked.fun/api/x', { method: 'POST', body: JSON.stringify(body) })
const get = (path = '') => new Request(`https://gotwicked.fun/api${path}`)
const at = <P extends object>(params: P) => ({ params: Promise.resolve(params) }) as never
const everyRoute = (mint: string) => [
  () => status.GET(get(), at({ mint })),
  () => coin.GET(get(), at({ mint })),
  () => burn.POST(send({ signature: newSig() }), at({ mint })),
  () => want.POST(send({ wallet: newWallet(), signature: newSig(), at: Date.now() }), at({ mint })),
  () => burnTx.POST(send({ from: newWallet() }), at({ mint })),
  () => catalog.GET(get()),
  () => state.GET(get(), at({ mint })),
  () => wallet.GET(get(), at({ mint, address: newWallet() })),
]

beforeEach(() => {
  world = listingsWorld()
  broken = null
  later.length = 0
})
afterEach(() => void vi.useRealTimers())

describe('the listing routes', () => {
  it('list a coin, take its burn, and turn it active once its fees arrive', async () => {
    const { coins, burns, request, book } = world!
    const creator = newCreator()
    const mint = coins.add(creator.address)
    const look = await coin.GET(get(), at({ mint }))
    expect(await look.json()).toEqual({ coin: { mint, name: 'Sunk Cost', ticker: 'SUNK', owner: creator.address }, problem: null, burnNeeded: true, listing: null, wants: 0 })
    expect((await status.GET(get(), at({ mint }))).status).toBe(404)

    const made = await post(request(mint, creator))
    expect(made.status).toBe(200)
    const listing = (await made.json()) as { wallet: string }
    expect(listing).toMatchObject({ mint, status: 'waiting', shareBps: 0, payouts: true })
    expect((await state.GET(get(), at({ mint }))).status).toBe(404)

    const from = newWallet()
    expect(await (await burnTx.POST(send({ from }), at({ mint }))).json()).toEqual({ transaction: 'dHg=' })
    burns.final = false
    const signature = burns.burn(mint, { by: from })
    const soon = await burn.POST(send({ signature }), at({ mint }))
    expect([soon.status, await soon.json()]).toEqual([202, { pending: true }])
    burns.final = true
    const wrong = await burn.POST(send({ signature: burns.burn(newWallet()) }), at({ mint }))
    expect([wrong.status, await wrong.json()]).toEqual([400, { error: expect.stringMatching(/made for another coin/) }])
    expect(await (await burn.POST(send({ signature }), at({ mint }))).json()).toMatchObject({ listing: { status: 'waiting', burn: { done: { signature, by: from } } } })

    coins.share(mint, { [listing.wallet]: 10_000 })
    await book.takeCheck(mint, Number.MAX_SAFE_INTEGER, 1)
    expect(await (await status.GET(get(), at({ mint }))).json()).toMatchObject({ status: 'active', shareBps: 10_000, progress: { round: 1, pot: 0 } })
    expect(await (await catalog.GET(get())).json()).toMatchObject({ listings: [{ token: { slug: mint, ticker: 'SUNK' }, snapshot: { mint, holderCount: 0 } }] })
    expect(await (await state.GET(get(), at({ mint }))).json()).toMatchObject({ mint, token: { mint, name: 'Sunk Cost' } })
    expect((await wallet.GET(get(), at({ mint, address: newWallet() }))).status).toBe(200)
  })

  it('never answer with a key, the secret or a setting, whatever breaks', async () => {
    const { coins, request, start, secret, config } = world!
    const { mint } = await start()
    await status.GET(get(), at({ mint }))
    const key = config.seeds.current!.walletFor(mint).secretKey
    const secrets = [secret, bs58.encode(key), Buffer.from(key).toString('hex'), 'own-key', 'own-hook', 'rpc.example', 'mongodb://']
    const creator = newCreator()
    const fresh = coins.add(creator.address)
    const answers: Response[] = []
    for (const route of everyRoute(mint)) answers.push(await route())
    coins.down = new Error(`https://rpc.example/${secret} answered 503`)
    answers.push(await post(request(fresh, creator)), await coin.GET(get(), at({ mint: fresh })))
    broken = new Error(`mongodb://${['user', secret].join(':')}@host refused`)
    answers.push(await post(request(fresh, creator)))
    for (const route of everyRoute(mint)) answers.push(await route())
    expect(answers.slice(-9).map(a => a.status)).toEqual(Array(9).fill(503))
    for (const a of answers) {
      const text = (await a.text()) + JSON.stringify([...a.headers])
      for (const s of secrets) expect(text).not.toContain(s)
    }
  })

  it('count a holder who asks for a pot, and say no more than how many have', async () => {
    const { coins, asker } = world!
    const mint = coins.add(newWallet())
    const signed = asker(mint)
    const res = await want.POST(send(signed), at({ mint }))
    expect([res.status, res.headers.get('cache-control'), await res.json()]).toEqual([200, 'no-store', { n: 1, first: true }])
    expect(await (await coin.GET(get(), at({ mint }))).json()).toMatchObject({ wants: 1 })
    const other = await want.POST(send({ ...signed, wallet: newWallet() }), at({ mint }))
    expect([other.status, await other.json()]).toEqual([400, { error: expect.stringMatching(/doesn’t match/) }])
  })

  it('refuse what isn’t a listing before reading it', async () => {
    expect((await post(null, 'not json')).status).toBe(400)
    expect((await post(null, `"${'x'.repeat(5_000)}"`)).status).toBe(413)
    expect((await post({ mint: 'x' })).status).toBe(400)
    expect(world!.coins.looks).toBe(0)
    const other = await coin.GET(get(), at({ mint: '../../etc' }))
    expect([other.status, other.headers.get('cache-control')]).toEqual([400, 'no-store'])
  })

  it('run the minute only for the scheduler that knows the secret', async () => {
    const tick = vi.spyOn(world!.listings, 'tick').mockResolvedValue([])
    const call = (authorization?: string) => minute.GET(new Request('https://gotwicked.fun/api/live/listings/tick', { headers: authorization ? { authorization } : {} }))
    expect([(await call()).status, (await call('Bearer nope')).status]).toEqual([401, 401])
    await world!.book.noteTick(5, ['SUNK: paid'])
    const res = await call('Bearer cron')
    expect([res.status, await res.json()]).toEqual([200, { ok: true, previous: { at: 5, notes: ['SUNK: paid'] } }])
    await Promise.all(later.map(run => run()))
    expect(tick).toHaveBeenCalledTimes(1)
    broken = new Error('no database')
    expect((await call('Bearer cron')).status).toBe(503)
    broken = null
    world = null
    expect(await (await call()).json()).toMatchObject({ ok: true })
  })

  it('keep one shared copy per address: a query string can’t make more', async () => {
    const mint = newWallet()
    for (const route of [() => status.GET(get('?a=1'), at({ mint })), () => catalog.GET(get('?a=1')), () => state.GET(get('?a=1'), at({ mint })), () => wallet.GET(get('?a=1'), at({ mint, address: mint })), () => card.GET(get('?a=1'), at({ slug: mint }))]) {
      const res = await route()
      expect(res.status).toBe(400)
      expect(res.headers.get('cache-control')).toMatch(/^public, s-maxage=\d+$/)
    }
  })

  it('say listings aren’t open on the demo site, and while they are closed', async () => {
    world = null
    expect((await post({})).status).toBe(503)
    world = listingsWorld({ config: configWith(newSecret(), { open: 'closed' }) })
    const creator = newCreator()
    const res = await post(world.request(world.coins.add(creator.address), creator))
    expect([res.status, await res.json()]).toEqual([503, { error: 'Listings aren’t open yet.' }])
  })
})
