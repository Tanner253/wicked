import { afterAll, describe, expect, it } from 'vitest'
import { configWith, listingsWorld, newSecret } from './listings-testing'
import { Refused } from './listings-server'
import { newSig, newWallet, testStores } from './testing'

/** Holders who sign for a pot for their coin: who counts, how often, and what is shown of it. */

const stores = await testStores()
afterAll(async () => {
  for (const s of stores) await s.close()
})

const MIN = 60_000
const no = (work: Promise<unknown>) => work.then(() => 'counted', (e: unknown) => (e instanceof Refused ? e.message : Promise.reject(e)))

describe.each(stores)('asking for a pot, in $name', ({ openListings }) => {
  it('counts each wallet once per coin, also when it signs again or twice at once', async () => {
    const { book } = await openListings()
    const { listings, coins, asker } = listingsWorld({ book })
    const [mint, other] = [coins.add(newWallet()), coins.add(newWallet())]
    const signed = asker(mint)
    const twice = await Promise.all([listings.want(mint, signed, 'a'), listings.want(mint, signed, 'a')])
    expect(twice.map(x => x.first).sort()).toEqual([false, true])
    expect(await listings.want(mint, asker(mint), 'b')).toEqual({ n: 2, first: true })
    expect(await listings.want(mint, signed, 'a')).toEqual({ n: 2, first: false })
    const many = await Promise.all(Array.from({ length: 6 }, (_, i) => listings.want(mint, asker(mint), `c${i}`)))
    expect(many.every(x => x.first)).toBe(true)
    expect([await listings.wants(mint), await listings.wants(other)]).toEqual([8, 0])
  })

  it('shows the coins most holders ask for, and none that is listed, taken off or barely asked for', async () => {
    const { book } = await openListings()
    const off = newWallet()
    const world = listingsWorld({ book, config: configWith(newSecret(), { blocked: new Set([off]) }) })
    const { listings, coins, asker } = world
    const add = async (ticker: string, times: number, mint = coins.add(newWallet(), { ticker })) => {
      for (let i = 0; i < times; i++) await book.addWant({ ...asker(mint), mint }, { name: ticker, ticker })
      return mint
    }
    const { mint: here } = await world.start()
    await listings.status(here)
    await add('HERE', 9, here)
    await add('OFF', 8, off)
    const [some, most] = [await add('SOME', 3), await add('MOST', 5)]
    await add('FEW', 2)
    expect(await listings.mostWanted(6)).toEqual([
      { mint: most, name: 'MOST', ticker: 'MOST', n: 5 },
      { mint: some, name: 'SOME', ticker: 'SOME', n: 3 },
    ])
    expect(await listings.mostWanted(1)).toHaveLength(1)
  })
})

describe('who may ask for a pot', () => {
  it('is whoever holds enough of the coin, by a fresh signature of their own for this coin', async () => {
    const { listings, coins, asker } = listingsWorld()
    const [mint, other] = [coins.add(newWallet()), coins.add(newWallet())]
    const good = asker(mint)
    expect(await no(listings.want(mint, {}, 'a'))).toMatch(/signature is missing/)
    expect(await no(listings.want(mint, { ...good, signature: newSig() }, 'a'))).toMatch(/doesn’t match/)
    expect(await no(listings.want(mint, { ...good, at: good.at + 1 }, 'a'))).toMatch(/doesn’t match/)
    expect(await no(listings.want(other, good, 'a'))).toMatch(/doesn’t match/)
    expect(await no(listings.want(mint, asker(mint, 50_000, Date.now() - 11 * MIN), 'a'))).toMatch(/too old/)
    expect(await no(listings.want(mint, asker(mint, 50_000, Date.now() + 5 * MIN), 'a'))).toMatch(/too old, or your clock/)
    expect(coins.looks).toBe(0)
    expect(await no(listings.want(mint, asker(mint, 999), 'a'))).toMatch(/holds less than 1,000 \$SUNK/)
    expect(await no(listings.want(mint, asker(mint, 0), 'a'))).toMatch(/holds less than/)
    expect(await listings.wants(mint)).toBe(0)
    expect(await no(listings.want(mint, asker(mint, 1_000), 'b'))).toBe('counted')
  })

  it('isn’t the coin’s own creator, and nobody for a coin that is here or can’t be', async () => {
    const world = listingsWorld()
    const { listings, coins, asker } = world
    const mint = coins.add(newWallet())
    const creator = asker(mint)
    coins.coins.get(mint)!.owner = creator.wallet
    expect(await no(listings.want(mint, creator, 'a'))).toMatch(/can list the coin itself/)

    const rewards = coins.add(newWallet(), { problem: 'This is a holder-reward coin.' })
    expect(await no(listings.want(rewards, asker(rewards), 'a'))).toMatch(/holder-reward/)
    const fake = coins.add(newWallet(), { ticker: 'WICK' })
    expect(await no(listings.want(fake, asker(fake), 'a'))).toMatch(/looks like/)

    const { mint: here } = await world.start()
    await listings.status(here)
    expect(await no(listings.want(here, asker(here), 'a'))).toMatch(/on Wicked already/)

    const closed = listingsWorld({ config: configWith(newSecret(), { open: 'closed' }) })
    const coin = closed.coins.add(newWallet())
    expect(await no(closed.listings.want(coin, closed.asker(coin), 'a'))).toMatch(/aren’t open/)
  })

  it('is limited per address, and an unanswered chain counts nobody', async () => {
    const { listings, coins, asker } = listingsWorld()
    const mint = coins.add(newWallet())
    coins.down = new Error('no answer')
    await expect(listings.want(mint, asker(mint), 'z')).rejects.toThrow('no answer')
    coins.down = null
    expect(await listings.wants(mint)).toBe(0)
    const tries = []
    for (let i = 0; i < 12; i++) tries.push(await no(listings.want(mint, asker(mint), 'one')))
    expect(tries.filter(t => t === 'counted')).toHaveLength(10)
    expect(tries.at(-1)).toMatch(/Too many tries/)
    expect(await no(listings.want(mint, asker(mint), 'two'))).toBe('counted')
  })
})
