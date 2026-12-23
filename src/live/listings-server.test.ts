import { Keypair } from '@solana/web3.js'
import bs58 from 'bs58'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, LISTING_BURN_WICK, rulesFor } from '@/engine/listing'
import { splitPot } from '@/engine/payout'
import { readSeeds } from './listing-wallet'
import { OutOfTime, Refused, netOf, within } from './listings-server'
import { END, MIN, PLATFORM, START, burnIx, configWith, holder, landed, listingsWorld, memo, newCreator, newSecret, ready, timed, type Books } from './listings-testing'
import { finishClaim, runBurn } from './settle'
import { newSig, newWallet, testStores } from './testing'

/** Other projects' coins: who may list, what they get, and when it starts. */

const stores = await testStores()
afterAll(async () => {
  for (const s of stores) await s.close()
})
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  vi.setSystemTime(START + MIN)
})
afterEach(() => void vi.useRealTimers())

const HOUR = 60 * MIN
const refusal = async (work: Promise<unknown>) => {
  const err = await work.then(
    () => null,
    e => e as unknown,
  )
  expect(err).toBeInstanceOf(Refused)
  return err as Refused
}

describe('listing a coin', () => {
  it('makes one wallet for it, from the secret, and never another', async () => {
    const { listings, coins, request, config } = listingsWorld()
    const creator = newCreator()
    const [a, b] = [coins.add(creator.address), coins.add(creator.address)]
    const [first, second] = [await listings.create(request(a, creator), 'x'), await listings.create(request(b, creator), 'x')]
    expect(first.wallet).toBe(config.seeds.current!.walletFor(a).publicKey.toBase58())
    expect(second.wallet).not.toBe(first.wallet)
    vi.advanceTimersByTime(1_000)
    const again = await listings.create(request(a, creator, { settings: { ...DEFAULT_SETTINGS, winners: 5 } }), 'x')
    expect(again).toMatchObject({ wallet: first.wallet, status: 'waiting', settings: { winners: 5 }, progress: null })
  })

  it('gives everybody who asks the same answer: no key, and nothing of the secret', async () => {
    const { listings, book, start, secret, config } = listingsWorld()
    const { mint } = await start()
    await timed(listings.tick())
    const seen = [await listings.status(mint), await listings.look(mint, 'x'), await listings.overview(), await listings.problems(), await listings.catalog(), await listings.active(), await book.all(), await listings.tick()]
    const text = JSON.stringify(seen)
    const key: Keypair = config.seeds.current!.walletFor(mint)
    const bytes = Buffer.from(key.secretKey)
    for (const s of [secret, bs58.encode(bytes), bs58.encode(bytes.subarray(0, 32)), bytes.toString('hex'), bytes.subarray(0, 32).toString('hex'), bytes.toString('base64'), [...bytes].join(',')]) {
      expect(text.toLowerCase()).not.toContain(s.toLowerCase())
    }
    expect(text).toContain(key.publicKey.toBase58())
  })

  it('takes only the wallet that controls the coin’s fees, and only what it signed', async () => {
    const { listings, coins, request, book } = listingsWorld()
    const [creator, stranger, admin] = [newCreator(), newCreator(), newCreator()]
    const mint = coins.add(creator.address)
    expect((await refusal(listings.create(request(mint, stranger), 'x'))).message).toContain(`Only ${creator.address} can list this coin`)
    const good = request(mint, creator)
    expect((await refusal(listings.create({ ...good, settings: { ...DEFAULT_SETTINGS, winners: 1 } }, 'x'))).message).toMatch(/doesn’t match these settings/)
    expect((await refusal(listings.create({ ...good, team: [newWallet()] }, 'x'))).message).toMatch(/doesn’t match/)
    expect((await refusal(listings.create({ ...good, signer: stranger.address }, 'x'))).message).toMatch(/doesn’t match/)
    expect((await refusal(listings.create({ ...good, mint: coins.add(creator.address) }, 'x'))).message).toMatch(/doesn’t match/)
    expect((await refusal(listings.create(request(mint, creator, { site: 'evil.example' }), 'x'))).message).toMatch(/doesn’t match/)
    // Once the fees are split, only the split's admin can move them, so only that wallet counts.
    coins.coins.get(mint)!.owner = admin.address
    expect((await refusal(listings.create(good, 'x'))).status).toBe(403)
    expect(await book.all()).toEqual([])
    expect((await listings.create(request(mint, admin), 'x')).owner).toBe(admin.address)
  })

  it('refuses an old signature, and never lets one undo a newer one', async () => {
    const { listings, coins, request, book } = listingsWorld()
    const creator = newCreator()
    const mint = coins.add(creator.address)
    const old = request(mint, creator, { settings: { ...DEFAULT_SETTINGS, winners: 1 } })
    await listings.create(old, 'x')
    vi.advanceTimersByTime(MIN)
    await listings.create(request(mint, creator, { settings: { ...DEFAULT_SETTINGS, winners: 5 } }), 'x')
    expect((await refusal(listings.create(old, 'x'))).message).toMatch(/Newer settings/)
    expect((await book.get(mint))!.settings.winners).toBe(5)
    vi.advanceTimersByTime(11 * MIN)
    expect((await refusal(listings.create(old, 'x'))).message).toMatch(/too old/)
    expect((await refusal(listings.create(request(mint, creator, { signedAt: Date.now() + 5 * MIN }), 'x'))).message).toMatch(/clock is off/)
  })

  it('takes nothing outside the menu, and nothing that isn’t a listing', async () => {
    const { listings, coins, request, book } = listingsWorld()
    const creator = newCreator()
    const mint = coins.add(creator.address)
    const bad = [{ winners: 4 }, { roundMinutes: 1 }, { burnPct: 0 }, { platformPct: 0 }, { feeBurnPct: 0 }, { payoutPct: 100 }, { minLossSol: 0 }, { holdMinutes: 0 }]
    for (const s of bad) await refusal(listings.create(request(mint, creator, { settings: { ...DEFAULT_SETTINGS, ...s } as never }), JSON.stringify(s)))
    for (const junk of [null, 7, 'x', [], {}, { mint }, { mint: { $ne: null } }, { ...request(mint, creator), signedAt: 'now' }, { ...request(mint, creator), signature: { $gt: '' } }, { ...request(mint, creator), team: 'x' }, { ...request(mint, creator), team: [{ $gt: '' }] }]) {
      await refusal(listings.create(junk, 'junk'))
    }
    await refusal(listings.create(request(mint, creator, { team: Array.from({ length: 11 }, newWallet) }), 'team'))
    expect(await book.all()).toEqual([])
  })

  it('refuses coins that can’t fill a pot, our own, look-alikes and locked splits', async () => {
    const { listings, coins, request, config } = listingsWorld({ config: configWith(newSecret(), { blocked: new Set(['BLOCKED']) }) })
    const creator = newCreator()
    const say = async (mint: string) => (await refusal(listings.create(request(mint, creator), 'x'))).message
    expect(await say(coins.add(creator.address, { problem: 'This is a cashback coin.' }))).toBe('This is a cashback coin.')
    expect(await say(config.base.mint)).toMatch(/already has its own page/)
    for (const over of [{ ticker: 'WICK' }, { name: 'Wickеd' }]) expect(await say(coins.add(creator.address, over))).toMatch(/name or ticker looks like/)
    const locked = coins.add(creator.address)
    coins.share(locked, { [newWallet()]: 10_000 }, true)
    expect(await say(locked)).toMatch(/is locked/)
  })

  it('is closed until it is opened, and can be open for named coins only', async () => {
    const creator = newCreator()
    const closed = listingsWorld({ config: configWith(newSecret(), { open: 'closed' }) })
    expect((await refusal(closed.listings.create(closed.request(closed.coins.add(creator.address), creator), 'x'))).status).toBe(503)
    expect((await refusal(closed.listings.look(newWallet(), 'x'))).status).toBe(503)
    const testMints = new Set<string>()
    const test = listingsWorld({ config: configWith(newSecret(), { open: 'test', testMints }) })
    const [named, other] = [test.coins.add(creator.address), test.coins.add(creator.address)]
    testMints.add(named)
    expect((await test.listings.create(test.request(named, creator), 'x')).status).toBe('waiting')
    expect((await refusal(test.listings.create(test.request(other, creator), 'x'))).status).toBe(403)
  })

  it('limits how often one address may look and sign, and everybody together', async () => {
    const { listings, coins, request } = listingsWorld()
    const creator = newCreator()
    const mint = coins.add(creator.address)
    for (let i = 0; i < 20; i++) await listings.look(mint, 'spammer')
    expect((await refusal(listings.look(mint, 'spammer'))).status).toBe(429)
    expect((await listings.look(mint, 'somebody else')).problem).toBeNull()
    for (let i = 0; i < 10; i++) await refusal(listings.create({ ...request(mint, creator), signature: 'bad' }, 'spammer'))
    // What one address does past its own limit, and signatures that are no good, use up nobody else's tries.
    for (let i = 0; i < 1_300; i++) await listings.look(mint, 'spammer').catch(() => undefined)
    for (let i = 0; i < 700; i++) await listings.create({ ...request(mint, creator), signature: 'bad' }, `spammer ${i}`).catch(() => undefined)
    // Nor do good signatures by wallets that don't control the coin.
    const stranger = newCreator()
    for (let i = 0; i < 700; i++) await listings.create(request(mint, stranger), `stranger ${i}`).catch(() => undefined)
    expect((await listings.look(mint, 'honest')).problem).toBeNull()
    expect((await listings.create(request(mint, creator), 'honest')).status).toBe('waiting')
    const looks = coins.looks
    expect((await refusal(listings.create(request(mint, creator), 'spammer'))).status).toBe(429)
    expect(coins.looks).toBe(looks)
    vi.advanceTimersByTime(10 * MIN)
    expect((await listings.create(request(mint, creator), 'spammer')).status).toBe('waiting')
  })
})

describe('a place', () => {
  const small = (max: number, over = {}) => listingsWorld({ config: configWith(newSecret(), { max, ...over }) })

  it('is not held by signing alone, which is free, and is held from the burn on', async () => {
    const { listings, coins, burns, request } = small(1)
    const creator = newCreator()
    const [a, b, c] = [coins.add(creator.address), coins.add(creator.address), coins.add(creator.address)]
    await listings.create(request(a, creator), 'x')
    await listings.create(request(b, creator), 'x')
    await listings.credit(a, burns.burn(a), 'x')
    expect((await refusal(listings.create(request(c, creator), 'x'))).message).toMatch(/Every place is taken/)
    expect((await listings.look(c, 'x')).problem).toMatch(/Every place is taken/)
    // Said before anything is burned for it.
    expect((await refusal(listings.burnTx(b, creator.address, 'x'))).message).toMatch(/Every place is taken/)
    expect(burns.built).toEqual([])
  })

  it('is waited for by a coin that burned just too late, which then starts by itself without another burn', async () => {
    const { listings, coins, burns, request, start, config } = small(1)
    const creator = newCreator()
    const late = coins.add(creator.address)
    const { wallet } = await listings.create(request(late, creator), 'x')
    const { mint: first } = await start()
    vi.advanceTimersByTime(9_000)
    expect((await listings.status(first))!.status).toBe('active')
    coins.share(late, { [wallet!]: 10_000 })
    expect((await listings.credit(late, burns.burn(late), 'x'))!.listing).toMatchObject({ burn: { done: { amount: LISTING_BURN_WICK } }, queued: true })
    // Forever, if need be: neither more time nor new terms cost it anything.
    vi.advanceTimersByTime(HOUR)
    expect(await listings.create(request(late, creator), 'x')).toMatchObject({ status: 'waiting', queued: true, burn: { done: {} } })
    ;(config.blocked as Set<string>).add(first)
    vi.advanceTimersByTime(9_000)
    expect(await listings.status(late)).toMatchObject({ status: 'active', queued: false })
  })

  it('goes to the first ones that burned when too many did, and nobody who burns later keeps them out', async () => {
    const { listings, coins, burns, request, book } = small(3)
    const mints: string[] = []
    for (let i = 0; i < 5; i++) {
      const creator = newCreator()
      const mint = coins.add(creator.address)
      const { wallet } = await listings.create(request(mint, creator), creator.address)
      coins.share(mint, { [wallet!]: 10_000 })
      mints.push(mint)
    }
    // All five were let through to burn before the first burn landed. The last two came a second apart, after the others.
    for (const [i, m] of mints.entries()) {
      if (i >= 3) vi.advanceTimersByTime(1_000)
      await listings.credit(m, burns.burn(m), m)
    }
    vi.advanceTimersByTime(9_000)
    const seen = await Promise.all(mints.toReversed().map(m => listings.status(m)))
    expect(seen.toReversed().map(l => l!.status)).toEqual(['active', 'active', 'active', 'waiting', 'waiting'])
    vi.advanceTimersByTime(9_000)
    expect((await listings.status(mints[4]))!.queued).toBe(true)
    // However long it takes, they keep their turn, and nobody new is let in before them.
    for (let day = 0; day < 20; day++) {
      vi.advanceTimersByTime(24 * HOUR)
      await listings.status(mints[3])
      await listings.status(mints[4])
      for (const m of mints.slice(0, 3)) await book.noteSeen(m, { heldUntil: Date.now() + 48 * HOUR })
    }
    await book.noteSeen(mints[0], { heldUntil: 0 })
    const creator = newCreator()
    await refusal(listings.create(request(coins.add(creator.address), creator), 'new'))
    vi.advanceTimersByTime(9_000)
    expect([(await listings.status(mints[4]))!.status, (await listings.status(mints[3]))!.status]).toEqual(['waiting', 'active'])
  })

  it('goes back a week after a coin’s fees stop coming, though they still point here, and the coin still runs', async () => {
    const { listings, coins, start, request } = small(1)
    const { mint } = await start()
    vi.advanceTimersByTime(9_000)
    await listings.status(mint)
    const creator = newCreator()
    vi.advanceTimersByTime(6 * 24 * HOUR)
    await listings.status(mint)
    await refusal(listings.create(request(coins.add(creator.address), creator), 'x'))
    vi.advanceTimersByTime(2 * 24 * HOUR)
    expect((await listings.create(request(coins.add(creator.address), creator), 'x')).status).toBe('waiting')
    expect((await listings.active()).map(l => l.mint)).toEqual([mint])
  })

  it('can’t be taken by more coins than there are, however they are piled up or timed', async () => {
    const { listings, start, book } = small(3)
    const mints: string[] = []
    // Burned long ago, so none of them holds its place any more.
    for (let i = 0; i < 9; i++) {
      mints.push((await start()).mint)
      await book.noteSeen(mints[i], { heldUntil: 1 })
    }
    vi.advanceTimersByTime(9_000)
    await Promise.all(mints.map(m => listings.status(m)))
    await timed(listings.tick())
    expect((await book.all('active')).length).toBe(3)
  })

  it('needs a real share of the fees, not a speck', async () => {
    const { listings, start, coins } = small(3)
    const { mint, wallet } = await start()
    coins.share(mint, { [newWallet()]: 9_999, [wallet]: 1 })
    vi.advanceTimersByTime(9_000)
    expect(await listings.status(mint)).toMatchObject({ status: 'waiting', shareBps: 1 })
  })
})

describe('the burn', () => {
  /** A coin whose terms are signed, and nothing else. */
  const signed = async (over = {}) => {
    const w = listingsWorld(over)
    const creator = newCreator()
    const mint = w.coins.add(creator.address)
    const made = await w.listings.create(w.request(mint, creator), 'x')
    return { ...w, creator, mint, made, wallet: made.wallet! }
  }

  it('is what a listing waits for: fees alone don’t start it', async () => {
    const { listings, coins, burns, mint, made, wallet } = await signed()
    expect(made).toMatchObject({ status: 'waiting', burn: { needed: true, amount: 10_000, done: null } })
    coins.share(mint, { [wallet]: 10_000 })
    vi.advanceTimersByTime(9_000)
    expect(await listings.status(mint)).toMatchObject({ status: 'waiting', shareBps: 10_000, burn: { done: null } })
    const sig = burns.burn(mint)
    vi.advanceTimersByTime(9_000)
    expect((await listings.credit(mint, `https://solscan.io/tx/${sig}`, 'x'))!.listing).toMatchObject({ status: 'active', burn: { done: { signature: sig } } })
  })

  it('is found by itself when the page was closed before it could say anything', async () => {
    const { listings, burns, mint, wallet, coins, book } = await signed()
    coins.share(mint, { [wallet]: 10_000 })
    // Anybody can name the wallet in transactions of their own. Each of those is read once.
    for (let i = 0; i < 5; i++) burns.add(landed([memo('hello')]), wallet)
    vi.advanceTimersByTime(MIN)
    await timed(listings.tick())
    const { looks } = burns
    expect(looks).toBe(5)
    const sig = burns.burn(mint, { tag: wallet })
    vi.advanceTimersByTime(MIN)
    await timed(listings.tick())
    expect(burns.looks).toBe(looks + 1)
    expect(await book.get(mint)).toMatchObject({ status: 'active', burn: { signature: sig } })
  })

  it('counts only when it is final', async () => {
    const { listings, burns, mint, book } = await signed()
    const sig = burns.burn(mint)
    burns.final = false
    expect(await listings.credit(mint, sig, 'x')).toBeNull()
    expect(await listings.credit(mint, newSig(), 'x')).toBeNull()
    expect(await book.burnFor(mint)).toBeNull()
    burns.final = true
    expect((await listings.credit(mint, sig, 'x'))!.listing!.burn.done).toMatchObject({ signature: sig })
    // Sent twice, it changes nothing.
    expect((await listings.credit(mint, sig, 'x'))!.listing!.burn.done).toMatchObject({ signature: sig })
  })

  it('is refused in plain words when it isn’t one for this coin, and then is still there for the right one', async () => {
    const { listings, burns, coins, creator, request, mint, book } = await signed()
    const other = coins.add(creator.address)
    const sig = burns.burn(other)
    expect((await refusal(listings.credit(mint, sig, 'x'))).message).toMatch(/made for another coin/)
    expect((await refusal(listings.credit(mint, burns.add(landed([burnIx(10_000)])), 'x'))).message).toMatch(/no memo/)
    expect((await refusal(listings.credit(mint, burns.burn(mint, { tokens: 9_000 }), 'x'))).message).toMatch(/burned 9,000 \$WICK. It takes 10,000/)
    expect((await refusal(listings.credit(mint, 'not a transaction', 'x'))).message).toMatch(/isn’t a transaction/)
    expect((await refusal(listings.credit(mint, { $gt: '' }, 'x'))).message).toMatch(/isn’t a transaction/)
    expect(await book.burnFor(mint)).toBeNull()
    // The other coin isn't even listed yet. Its burn is kept, and used when it is.
    expect(await listings.credit(other, sig, 'x')).toEqual({ listing: null })
    expect((await listings.create(request(other, creator), 'x')).burn.done).toMatchObject({ signature: sig })
  })

  it('stays counted when everything after it goes wrong', async () => {
    const { listings, burns, coins, creator, request, mint, wallet, book } = await signed()
    const sig = burns.burn(mint)
    // Saved, and then the server dies before the listing hears of it.
    vi.spyOn(book, 'noteBurn').mockRejectedValueOnce(new Error('killed'))
    await expect(listings.credit(mint, sig, 'x')).rejects.toThrow('killed')
    expect((await book.get(mint))!.burn).toBeNull()
    coins.share(mint, { [wallet]: 10_000 })
    vi.advanceTimersByTime(9_000)
    burns.down = new Error('no RPC')
    expect(await listings.status(mint)).toMatchObject({ status: 'active', burn: { done: { signature: sig } } })
    // The same for a coin that is refused after its burn, and fine again later.
    const second = coins.add(creator.address)
    burns.down = null
    await listings.create(request(second, creator), 'x')
    await listings.credit(second, burns.burn(second), 'x')
    coins.coins.get(second)!.problem = 'This is a cashback coin.'
    vi.advanceTimersByTime(MIN)
    await refusal(listings.create(request(second, creator), 'x'))
    coins.coins.get(second)!.problem = null
    expect((await listings.create(request(second, creator), 'x')).burn.done).not.toBeNull()
  })

  it('is only offered once nothing can refuse the listing any more', async () => {
    const { listings, burns, coins, creator, mint, wallet, config, book } = await signed()
    const payer = newWallet()
    const ask = () => listings.burnTx(mint, payer, 'x')
    const facts = coins.coins.get(mint)!
    expect((await refusal(listings.burnTx(coins.add(creator.address), payer, 'x'))).message).toMatch(/Sign this coin’s settings first/)
    expect((await refusal(listings.burnTx(mint, 'So1', 'x'))).message).toMatch(/isn’t a wallet/)
    facts.problem = 'This isn’t a pump.fun coin.'
    expect((await refusal(ask())).message).toMatch(/isn’t a pump.fun coin/)
    facts.problem = null
    facts.owner = newWallet()
    expect((await refusal(ask())).message).toMatch(/controlled by another wallet now/)
    facts.owner = creator.address
    const seeds = config.seeds
    config.seeds = readSeeds(newSecret(), null)
    expect((await refusal(ask())).message).toMatch(/paused while we fix a setting/)
    config.seeds = seeds
    ;(config.blocked as Set<string>).add(mint)
    await refusal(ask())
    ;(config.blocked as Set<string>).delete(mint)
    burns.problem = 'This wallet holds 12 $WICK. Listing burns 10,000.'
    expect((await refusal(ask())).message).toBe(burns.problem)
    burns.problem = null
    expect(burns.built).toEqual([])
    expect(await ask()).toEqual({ transaction: 'dHg=' })
    expect(burns.built).toEqual([{ from: payer, coin: mint, tag: wallet }])
    // Sent by a page that was closed right after: the next one isn't given a second burn to sign.
    burns.final = false
    burns.burn(mint, { tag: wallet })
    expect((await refusal(ask())).message).toMatch(/on its way already/)
    burns.final = true
    expect((await refusal(ask())).message).toMatch(/on the chain already/)
    expect((await refusal(ask())).message).toMatch(/Nothing more has to be burned/)
    expect((await book.get(mint))!.burn).not.toBeNull()
  })

  it('isn’t looked up for anybody while listings are closed, except for a coin that signed before', async () => {
    const secret = newSecret()
    const { mint, burns, book, coins } = await signed({ secret })
    const closed = listingsWorld({ config: configWith(secret, { open: 'closed' }), book, burns, coins })
    const [mine, stranger] = [burns.burn(mint), newWallet()]
    const [looks, hits] = [burns.looks, vi.spyOn(book, 'hit')]
    expect((await refusal(closed.listings.credit(stranger, burns.burn(stranger), 'x'))).status).toBe(503)
    expect([burns.looks - looks, hits.mock.calls.length, await book.burnFor(stranger)]).toEqual([0, 0, null])
    expect((await closed.listings.credit(mint, mine, 'x'))!.listing!.burn.done).toMatchObject({ signature: mine })
  })

  it('can’t be stopped by others who send junk, nor by asking about it every five seconds', async () => {
    const { listings, burns, mint, creator, coins, request } = await signed()
    const other = coins.add(creator.address)
    await listings.create(request(other, creator), 'x')
    for (let i = 0; i < 1_400; i++) await listings.credit(mint, newSig(), `junk ${i % 23}`).catch(() => undefined)
    for (let i = 0; i < 1_300; i++) await listings.burnTx(newWallet(), creator.address, `junk ${i}`).catch(() => undefined)
    expect(await listings.burnTx(mint, creator.address, 'honest')).toEqual({ transaction: 'dHg=' })
    const sig = burns.burn(mint)
    burns.final = false
    for (let s = 0; s < 10 * 60; s += 5) {
      expect(await listings.credit(mint, sig, 'honest')).toBeNull()
      vi.advanceTimersByTime(5_000)
    }
    burns.final = true
    expect((await listings.credit(mint, sig, 'honest'))!.listing!.burn.done).toMatchObject({ signature: sig })
    expect((await refusal(listings.credit(mint, 'x'.repeat(500), 'honest'))).status).toBe(400)
  })

  it('is skipped by our own practice coin alone, and nothing sent in can change which one that is', async () => {
    const creator = newCreator()
    for (const burnMint of [null, newWallet()]) {
      const config = configWith(newSecret(), { burnMint })
      const w = listingsWorld({ config })
      const [practice, other] = [w.coins.add(creator.address), w.coins.add(creator.address)]
      config.practiceMint = practice
      const made = await w.listings.create(w.request(practice, creator), 'x')
      expect(made).toMatchObject({ burn: { needed: false, done: null }, queued: false })
      w.coins.share(practice, { [made.wallet!]: 10_000 })
      vi.advanceTimersByTime(9_000)
      expect((await w.listings.status(practice))!.status).toBe('active')
      await refusal(w.listings.burnTx(practice, creator.address, 'x'))
      const sneaky = { ...w.request(other, creator), practice: true, practiceMint: other, burn: { needed: false }, burned: true, waived: true }
      if (burnMint == null) {
        expect((await refusal(w.listings.create(sneaky, 'x'))).message).toMatch(/open once \$WICK is live/)
        expect((await refusal(w.listings.look(other, 'x'))).message).toMatch(/open once \$WICK is live/)
        expect((await refusal(w.listings.credit(other, newSig(), 'x'))).message).toMatch(/open once \$WICK is live/)
        continue
      }
      const theirs = await w.listings.create(sneaky, 'x')
      expect(theirs.burn).toEqual({ needed: true, amount: 10_000, done: null })
      w.coins.share(other, { [theirs.wallet!]: 10_000 })
      vi.advanceTimersByTime(9_000)
      expect((await w.listings.status(other))!.status).toBe('waiting')
    }
  })
})

describe.each(stores)('a listing’s start, on $name', ({ openListings }) => {
  const world = async (over = {}) => listingsWorld({ ...(await openListings()), ...over })

  it('happens by itself once the chain shows fees going to its wallet, and fixes its settings', async () => {
    const { listings, coins, burns, request, book } = await world()
    const creator = newCreator()
    const mint = coins.add(creator.address)
    const wallet = (await listings.create(request(mint, creator), 'x')).wallet!
    await listings.credit(mint, burns.burn(mint), 'x')
    coins.share(mint, { [newWallet()]: 10_000 })
    vi.advanceTimersByTime(9_000)
    expect(await listings.status(mint)).toMatchObject({ status: 'waiting', shareBps: 0 })
    coins.share(mint, { [creator.address]: 4_000, [wallet]: 6_000 })
    coins.balances.set(wallet, 0.05)
    vi.advanceTimersByTime(9_000)
    expect(await listings.status(mint)).toMatchObject({ status: 'active', shareBps: 6_000, walletSol: 0.05, activatedAt: Date.now() })
    expect((await refusal(listings.create(request(mint, creator, { settings: { ...DEFAULT_SETTINGS, winners: 1 } }), 'x'))).message).toMatch(/settings are fixed/)
    expect((await book.get(mint))!.settings).toEqual(DEFAULT_SETTINGS)
  })

  it('waits for the wallet that controls the coin now, when that isn’t the one that signed', async () => {
    const { listings, coins, request, start, book } = await world()
    const old = await start({ settings: { ...DEFAULT_SETTINGS, winners: 1 }, team: [newWallet()] })
    const owner = newCreator()
    coins.coins.get(old.mint)!.owner = owner.address
    vi.advanceTimersByTime(9_000)
    expect(await listings.status(old.mint)).toMatchObject({ status: 'waiting', newOwner: owner.address, owner: old.creator.address })
    // The new one's own terms start it, without another burn.
    expect(await listings.create(request(old.mint, owner), 'x')).toMatchObject({ newOwner: null, owner: owner.address, settings: DEFAULT_SETTINGS, team: [], burn: { done: {} } })
    vi.advanceTimersByTime(9_000)
    expect((await listings.status(old.mint))!.status).toBe('active')
    expect((await book.get(old.mint))!.ownerNow).toBe(owner.address)
  })

  it('looks at the chain once in a while however many people watch, and not at all while the RPC is down', async () => {
    const { listings, coins, start } = await world()
    const { mint } = await start()
    vi.advanceTimersByTime(9_000)
    const looks = coins.looks
    coins.down = new Error('https://rpc.example/KEY answered 503')
    const seen = await Promise.all(Array.from({ length: 10 }, () => listings.status(mint)))
    expect(coins.looks).toBe(looks + 1)
    for (const s of seen) expect(s).toMatchObject({ status: 'waiting', shareBps: 0 })
    coins.down = null
    vi.advanceTimersByTime(9_000)
    expect((await listings.status(mint))!.status).toBe('active')
  })

  it('also happens with nobody watching, in the minute tick', async () => {
    const { listings, start, book } = await world()
    const { mint } = await start()
    vi.advanceTimersByTime(MIN)
    const { result } = await timed(listings.tick())
    expect(result.join()).toMatch(/round 1 has started/)
    expect((await book.get(mint))!.status).toBe('active')
  })

  it('counts fees released before anybody looked, and never starts that walk over', async () => {
    const { listings, start, books } = await world()
    const { mint } = await start()
    vi.advanceTimersByTime(9_000)
    await listings.status(mint)
    const { store } = books.get(mint)!
    expect((await store.meta(START)).feeCursor).toBe('')
    await store.setMeta({ feeCursor: 'counted-up-to-here' })
    // A second server opens the same books.
    const { openListing } = await import('./listings-server')
    await openListing(configWith(newSecret()), (await openListings()).book, (await listings.active())[0], store)
    expect((await store.meta(START)).feeCursor).toBe('counted-up-to-here')
  })
})

describe('without the secret a wallet was made with', () => {
  it('nothing starts, nothing is paid, new listings wait, and the operator hears about it', async () => {
    const secret = newSecret()
    const before = listingsWorld({ secret })
    const [running, waiting] = [await before.start(), await before.start()]
    vi.advanceTimersByTime(9_000)
    await before.listings.status(running.mint)
    // The secret is changed, and the old one is not kept.
    const pay = async (_: string, b: Books) => ready(b, [holder('A', 9)])
    for (const [i, config] of [configWith(newSecret()), configWith(null)].entries()) {
      const after = listingsWorld({ config, book: before.book, prepare: pay })
      after.coins.coins.set(waiting.mint, before.coins.coins.get(waiting.mint)!)
      vi.setSystemTime(END + 21_000 + i * MIN)
      await timed(after.listings.tick())
      const { chain, store, live } = after.books.get(running.mint)!
      expect([chain.built, chain.sends, live.wallet, live.chain]).toEqual([[], [], null, null])
      expect(live.chainError).toMatch(/LISTING_WALLET_SEED/)
      expect((await store.meta(START)).potSol).toBe(1)
      expect((await before.book.get(waiting.mint))!.status).toBe('waiting')
      expect((await after.listings.problems()).filter(p => p.id === 'listings:seed')).toMatchObject([{ urgent: true, text: expect.stringMatching(/^2 listing/) }])
      // Nobody is told to send fees to a wallet that can't be opened, or to burn for it, or to sign for it again.
      expect(await after.listings.status(waiting.mint)).toMatchObject({ wallet: null, status: 'waiting' })
      expect((await refusal(after.listings.create(after.request(waiting.mint, waiting.creator), 'x'))).message).toMatch(/paused while we fix a setting/)
      expect((await after.listings.status(running.mint))!.progress!.problems.join()).toMatch(/Payouts are paused/)
      const creator = newCreator()
      expect((await refusal(after.listings.create(after.request(after.coins.add(creator.address), creator), 'x'))).status).toBe(503)
    }
    // With the old one put back beside the new one, everything goes on from the same wallet.
    const config = configWith(null)
    config.seeds = readSeeds(newSecret(), secret)
    const fixed = listingsWorld({ config, book: before.book, prepare: pay })
    vi.setSystemTime(END + 21_000 + 2 * MIN)
    await timed(fixed.listings.tick())
    expect(fixed.books.get(running.mint)!.chain.built).toHaveLength(1)
    expect((await before.book.get(running.mint))!.wallet).toBe(running.wallet)
  })
})

describe('a record somebody changed in the database', () => {
  it('never puts another address on the page as the coin’s payout wallet', async () => {
    const { listings, book, start } = listingsWorld()
    const { mint } = await start()
    Object.assign((book as unknown as { docs: Map<string, object> }).docs.get(mint)!, { wallet: newWallet() })
    vi.advanceTimersByTime(9_000)
    await listings.status(mint).catch(() => undefined)
    expect(await listings.status(mint)).toMatchObject({ wallet: null, status: 'waiting' })
    expect((await listings.problems()).find(p => p.id === 'listings:seed')?.urgent).toBe(true)
  })
})

describe('what a listing pays', () => {
  it.each([
    ['the defaults', {}],
    ['one winner', { winners: 1 }],
    ['ten winners, evenly', { winners: 10, split: 'even' }],
  ] as const)('is 88% to holders, 8% set aside to burn and 4% to the platform, whatever it picked: %s', async (_, picks) => {
    const settings = { ...DEFAULT_SETTINGS, ...picks }
    const holders = Array.from({ length: 12 }, (_x, i) => holder(newWallet(), 90 - i))
    const w = listingsWorld({ prepare: (_m, b) => ready(b, holders) })
    const { mint } = await w.start({ settings })
    await timed(w.listings.tick())
    vi.setSystemTime(END + 300)
    await timed(w.listings.tick())
    const { chain, store } = w.books.get(mint)!
    expect(chain.built).toHaveLength(1)
    const rules = rulesFor(settings)
    const paidOut = (rules.payoutPct / 100) * 1
    const sent = (to: (address: string) => boolean) => chain.built[0].transfers.filter(t => to(t.to)).reduce((s, t) => s + t.lamports, 0) / 1e9
    expect(sent(a => a === PLATFORM)).toBeCloseTo(0.04 * paidOut, 8)
    expect(sent(a => a !== PLATFORM)).toBeCloseTo(0.88 * paidOut, 8)
    expect(chain.built[0].transfers.filter(t => t.to !== PLATFORM)).toHaveLength(settings.winners)
    const meta = await store.meta(START)
    expect(meta.burnOwedSol).toBeCloseTo(0.08 * paidOut, 8)
    expect(meta.potSol).toBeCloseTo(1 - paidOut, 8)
    expect(splitPot(1, settings.winners, rules).platform).toBeCloseTo(0.04 * paidOut, 8)
  })

  it('puts every fee it collects in its pot: only $WICK burns part of its fees first', async () => {
    const w = listingsWorld({ prepare: (_m, b) => ready(b, [], 0) })
    const { mint } = await w.start()
    await timed(w.listings.tick())
    const { chain, store, live } = w.books.get(mint)!
    chain.claimable = 0.5
    vi.setSystemTime(END + 300)
    await timed(w.listings.tick())
    await finishClaim(live.deps)
    expect(await store.meta(START)).toMatchObject({ potSol: 0.5, burnOwedSol: 0 })
  })

  it('never pays the team, the signer, the launcher, the platform or any listing’s wallet', async () => {
    const team = [newWallet(), newWallet()]
    const [honest, ours, buyer] = [newWallet(), newWallet(), newWallet()]
    let skip: string[] = []
    const config = configWith(newSecret())
    // The wallets kept out of $WICK's rounds are the site's own, so they win nothing from other projects either.
    config.base.excludeWallets = [ours]
    const w = listingsWorld({ config, prepare: (_m, b) => ready(b, [...skip, 'LAUNCHER', PLATFORM, ...team].map((a, i) => holder(a, 90 - i)).concat(holder(honest, 5))) })
    const other = await w.start()
    const mine = await w.start({ team })
    skip = [other.wallet, mine.wallet, mine.creator.address, ours, buyer]
    await timed(w.listings.tick())
    // The coin was sold after it started. Its new owner doesn't win from it.
    await w.book.noteSeen(mine.mint, { ownerNow: buyer })
    w.coins.coins.get(mine.mint)!.owner = buyer
    vi.setSystemTime(END + 300)
    await timed(w.listings.tick())
    const { chain, store } = w.books.get(mine.mint)!
    expect(chain.built.map(b => b.transfers.map(t => t.to))).toEqual([[honest, PLATFORM]])
    expect((await store.round(1))!.winners.map(x => x.wallet)).toEqual([honest])
    // And its page doesn't show them in line either.
    const { snapshot } = (await w.listings.catalog()).find(c => c.token.mint === mine.mint)!
    expect(snapshot.holders.map(h => h.wallet).filter(a => a !== 'X')).toEqual([honest])
  })

  it('sends nothing while payouts for listings are off, whatever $WICK’s own switch says', async () => {
    const w = listingsWorld({ config: configWith(newSecret(), { payoutsEnabled: false }), prepare: (_m, b) => ready(b, [holder('A', 9)]) })
    const { mint } = await w.start()
    await timed(w.listings.tick())
    vi.setSystemTime(END + 300)
    await timed(w.listings.tick())
    const { chain, store } = w.books.get(mint)!
    expect([chain.built, chain.sends]).toEqual([[], []])
    expect(await store.round(1)).toMatchObject({ status: 'paused', practice: { winners: [{ wallet: 'A' }] } })
    expect((await store.meta(START)).potSol).toBe(1)
    expect((await w.listings.status(mint))!.progress!.rounds).toMatchObject([{ round: 1, status: 'paused', wallets: 1, sig: null }])
  })

  it('sends nothing while the platform wallet is missing', async () => {
    const config = configWith(newSecret(), { errors: ['PLATFORM_WALLET is not set, or is not a Solana address'] })
    const w = listingsWorld({ config, prepare: (_m, b) => ready(b, [holder('A', 9)]) })
    const { mint } = await w.start()
    await timed(w.listings.tick())
    vi.setSystemTime(END + 300)
    await timed(w.listings.tick())
    expect(w.books.get(mint)!.chain.sends).toEqual([])
    expect(await w.listings.problems()).toMatchObject([{ id: 'listings:setup', urgent: true }])
  })

  it('keeps the burn share until $WICK is live, and never buys $WICK at a price it doesn’t know', async () => {
    const before = configWith(newSecret(), { burnMint: null })
    const waiting = listingsWorld({ config: before })
    const creator = newCreator()
    const mint = waiting.coins.add(creator.address)
    before.practiceMint = mint
    waiting.coins.share(mint, { [(await waiting.listings.create(waiting.request(mint, creator), 'x')).wallet!]: 10_000 })
    vi.advanceTimersByTime(MIN)
    const a = { mint }
    await timed(waiting.listings.tick())
    const early = waiting.books.get(a.mint)!
    await early.store.setMeta({ burnOwedSol: 0.5 })
    expect(early.live.config.burnEnabled).toBe(false)
    await runBurn(early.live.deps)
    expect(early.chain.sends).toEqual([])

    const w = listingsWorld({ config: configWith(newSecret(), { burnMint: newWallet() }) })
    const b = await w.start()
    await timed(w.listings.tick())
    const { live, store, chain } = w.books.get(b.mint)!
    // The coin's own price is known. $WICK's isn't, and must not be mistaken for it.
    await store.setMeta({ burnOwedSol: 0.5, lastPrice: 1e-6 })
    await expect(runBurn(live.deps)).rejects.toThrow(/\$WICK is not live/)
    expect(chain.sends).toEqual([])
    const buy = vi.spyOn(chain, 'buildBuyback')
    await runBurn({ ...live.deps, burnPrice: async () => 0.00002 })
    expect(buy).toHaveBeenCalledWith(500_000_000, (0.5 / 0.00002) * 0.2)
    expect((await store.meta(START)).burnOwedSol).toBe(0)
  })

  it('spends what it saved up in small buybacks, so nobody can profit from a big one', async () => {
    const w = listingsWorld()
    const { mint } = await w.start()
    await timed(w.listings.tick())
    const { live, store, chain } = w.books.get(mint)!
    await store.setMeta({ burnOwedSol: 1.3 })
    const buy = vi.spyOn(chain as { buildBuyback(lamports: number): Promise<unknown> }, 'buildBuyback')
    for (let i = 0; i < 8; i++) await runBurn({ ...live.deps, burnPrice: async () => 0.00002 })
    expect(buy.mock.calls.map(c => c[0])).toEqual([500_000_000, 500_000_000, 300_000_000])
    expect(await store.meta(START)).toMatchObject({ burnOwedSol: expect.closeTo(0, 9), burnSpentSol: expect.closeTo(1.3, 9) })
  })
})

describe('who is asking', () => {
  it('is one caller per IPv4 address, and per IPv6 network however it is written', () => {
    expect(netOf('203.0.113.7')).toBe('203.0.113.7')
    expect(netOf('::ffff:203.0.113.7')).toBe('203.0.113.7')
    expect(new Set(['2001:db8::1:2:3:4', '2001:db8::5:2:3:4', '2001:0DB8:0:0:9::1', '2001:db8::'].map(netOf))).toEqual(new Set(['2001:db8:0:0']))
    expect(netOf('2001:db8:0:1::1')).not.toBe(netOf('2001:db8::1'))
  })
})

describe('within', () => {
  it('gives up on what takes too long, and passes on what doesn’t', async () => {
    await expect(timed(within(new Promise(() => undefined), 500))).rejects.toBeInstanceOf(OutOfTime)
    expect((await timed(within(Promise.resolve(7), 500))).result).toBe(7)
    await expect(timed(within(Promise.reject(new Error('own')), 500))).rejects.toThrow('own')
  })
})
