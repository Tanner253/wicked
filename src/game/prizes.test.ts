import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Keypair, PublicKey } from '@solana/web3.js'
import bs58 from 'bs58'
import { MongoClient } from 'mongodb'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryStore, MongoStore, claim, enter, prizeBoard, readBoard, type Proof, type Store } from './board'
import { Bot, LOOK } from './bot'
import { SHOWN, WEEK_MS, weekOf, type Entry, type Standing } from './entries'
import { CourseMaker } from './generator'
import { newRun, step } from './physics'
import { canBePaid, looksSecret, prizesAt } from './prizes'
import { Recorder, pack, replay, unpack } from './tape'
import { checkTicket, giveTicket, nameOfRun, waitedFor } from './tickets'
import { RULES } from './tune'
import type { Input } from './types'
import { signsOf, winners } from './winners'
import { addressIn } from '@/lib/my-wallet'

// Outside of Next there is no request to wait for.
vi.mock('next/server', () => ({ connection: async () => {} }))
const site = vi.hoisted(() => ({ config: null as { cronSecret: string | null; mongoUri: string | null; mongoDb?: string } | null }))
vi.mock('@/live/config', async real => ({
  ...(await real<typeof import('@/live/config')>()),
  boardConfig: () => site.config,
  // This one has the payout wallet's key in it. Nothing in the game may ask for it.
  liveConfig: () => {
    throw new Error('the game asked for the keys')
  },
}))

const minute = 60_000
const monday = Date.UTC(2026, 11, 21)
const newAddress = () => Keypair.generate().publicKey.toBase58()
const g = globalThis as unknown as { __runBoard?: Promise<Store>; __runSecret?: Promise<string> }

const entry = (score: number, name = 'Bag', at = monday): Entry => ({ name, score, candles: 10, streak: 2, at })
const proof = (keys = pack([60, 3, 20, 0])): Proof => ({ rules: RULES, seed: 7, lesson: false, keys, waited: 4 })

/** A real run on that course: the robot plays for some seconds, then lets go of everything. */
function played(seed: number, seconds: number) {
  const maker = new CourseMaker({ seed, lesson: false })
  maker.extend(5_000)
  const run = newRun(maker.course)
  const bot = new Bot(maker.course, { ...LOOK, budget: 8_000 }, true)
  const recorder = new Recorder()
  const none: Input = { jump: false, hold: false, down: false, downHold: false, fire: false }
  while (run.mode !== 'dead') {
    maker.extend(run.x + 4_000)
    const input = run.t < seconds ? bot.next(run) : none
    recorder.note(input)
    step(maker.course, run, input)
  }
  return { keys: pack(recorder.keys), seconds: run.t, score: run.score }
}

const uri = process.env.TEST_MONGODB_URI
const mongo = uri ? new MongoClient(uri) : null
const dbName = `run_test_${Date.now().toString(36)}`
let opened = 0
const stores: [string, () => Promise<Store>][] = [['memory', async () => new MemoryStore()]]
if (mongo) {
  stores.push(['mongo', async () => {
    const db = (await mongo.connect()).db(dbName)
    const n = opened++
    return new MongoStore(db.collection(`scores${n}`), db.collection(`tickets${n}`))
  }])
}
afterAll(async () => {
  await mongo?.db(dbName).dropDatabase()
  await mongo?.close()
})

describe('whether there are prizes', () => {
  it('is locked until $50k, unlocked from there, and says neither when nobody knows', () => {
    expect(prizesAt(31_000)).toMatchObject({ state: 'locked', line: expect.stringContaining('62% of the way') })
    expect(prizesAt(120).line).toContain('less than 1%')
    // Never "100%" while it is still locked.
    expect(prizesAt(49_999.99)).toMatchObject({ state: 'locked', line: expect.stringContaining('99%') })
    expect(prizesAt(50_000).state).toBe('open')
    for (const cap of [null, 0, NaN]) expect(prizesAt(cap).state).toBe('unknown')
  })

  it('names no amount and promises nothing', () => {
    for (const cap of [null, 9_000, 80_000]) {
      const { line } = prizesAt(cap)
      expect(line).not.toMatch(/\d\s*SOL|guarantee|(?<!not )every week|will (win|get|be paid)|earn|profit|buy/i)
    }
  })
})

describe('an address for a prize', () => {
  it('is a whole Solana address that somebody has the key to', () => {
    // A full 44 characters. Some addresses are shorter, and one more letter can make another address of those.
    let address = newAddress()
    while (address.length < 44) address = newAddress()
    expect(canBePaid(address)).toBe(true)
    for (const bad of ['', 'satoshi', address.slice(4), `${address}1`, address.replace(/.$/, '0'), `0x${'ab'.repeat(20)}`, '1'.repeat(32), bs58.encode(Keypair.generate().secretKey)]) expect(canBePaid(bad), bad).toBe(false)
  })

  it('is told apart from what nobody should ever paste', () => {
    const { secretKey } = Keypair.generate()
    expect(looksSecret(bs58.encode(secretKey))).toBe(true)
    expect(looksSecret(`[${secretKey.join(',')}]`)).toBe(true)
    expect(looksSecret('wild bag fuse hold green candle rope spark paper hand diamond moon')).toBe(true)
    for (const fine of [newAddress(), '', 'https://solscan.io/account/abc']) expect(looksSecret(fine)).toBe(false)
  })

  it('is never half of a secret key that was copied with a space in it', () => {
    for (let i = 0; i < 20; i++) {
      const key = bs58.encode(Keypair.generate().secretKey)
      const halves = `${key.slice(0, 44)} ${key.slice(44)}`
      expect(looksSecret(halves) || !addressIn(halves)).toBe(true)
    }
  })
})

describe.each(stores)('a ticket (%s)', (_, open) => {
  const secret = 'the server’s own'
  const run = { seconds: 90, by: nameOfRun('ann', false, 'keys') }
  const later = monday + 2 * minute

  it('holds once, for the run on its course', async () => {
    const store = await open()
    const { seed, ticket } = giveTicket(secret, monday)
    expect(await checkTicket(store, secret, ticket, { ...run, seed }, later)).toBe('held')
    // The connection dropped and the same run came again.
    expect(await checkTicket(store, secret, ticket, { ...run, seed }, later + 5_000)).toBe('held')
    expect(await checkTicket(store, secret, ticket, { ...run, seed, by: nameOfRun('ann', false, 'other keys') }, later)).toBe('used')
    expect(await checkTicket(store, secret, ticket, { ...run, seed, by: nameOfRun('ben', false, 'keys') }, later)).toBe('used')
    // A seed is two courses, with the lesson and without: one ticket, one of them.
    expect(await checkTicket(store, secret, ticket, { ...run, seed, by: nameOfRun('ann', true, 'keys') }, later)).toBe('used')
  })

  it('holds for one of many who hand it in at the same moment', async () => {
    const store = await open()
    const { seed, ticket } = giveTicket(secret, monday)
    const words = await Promise.all(Array.from({ length: 12 }, (_, i) => checkTicket(store, secret, ticket, { ...run, seed, by: nameOfRun(`p${i}`, false, 'keys') }, later)))
    expect(words.filter(w => w === 'held')).toHaveLength(1)
  })

  it('is signed with something every server gets from the store, and nobody could guess', async () => {
    const store = await open()
    const [one, ...others] = await Promise.all(Array.from({ length: 8 }, () => store.secret()))
    expect(one).toMatch(/^[0-9a-f]{64}$/)
    expect(new Set(others)).toEqual(new Set([one]))
    expect(await (await open()).secret()).not.toBe(one)
  })

  it('can’t be made up or changed', async () => {
    const store = await open()
    const { seed, ticket } = giveTicket(secret, monday)
    const [, at, id, mac] = ticket.split('.')
    const check = (t: unknown, on = seed) => checkTicket(store, secret, t, { ...run, seed: on }, later)
    expect(await check(ticket, seed + 1)).toBe('forged')
    expect(await check(`${seed + 1}.${at}.${id}.${mac}`, seed + 1)).toBe('forged')
    expect(await check(`${seed}.${Number(at) - minute}.${id}.${mac}`)).toBe('forged')
    expect(await check(`${seed}.${at}.${'A'.repeat(16)}.${mac}`)).toBe('forged')
    expect(await check(giveTicket('somebody else’s', monday).ticket)).toBe('forged')
    for (const junk of ['', '...', 7, {}, [ticket], `${ticket}x`, 'x'.repeat(9_000)]) expect(await check(junk)).toBe('forged')
    for (const nothing of [undefined, null]) expect(await check(nothing)).toBe('none')
    // None of that used it up.
    expect(await check(ticket)).toBe('held')
  })

  it('knows when more was played than there was time for, and when it took too long', async () => {
    const store = await open()
    const { seed, ticket } = giveTicket(secret, monday)
    const check = (now: number) => checkTicket(store, secret, ticket, { ...run, seed }, now)
    expect(await check(monday + 80_000)).toBe('fast')
    expect(await check(monday - minute)).toBe('fast')
    expect(await check(monday + 90_000 + 21 * minute)).toBe('old')
    expect(await check(monday + 90_000 + 19 * minute)).toBe('held')
    // The owner sees how much longer it took than the run itself.
    expect(waitedFor(ticket, 90, monday + 90_000 + 19 * minute)).toBe(19 * 60)
    expect(waitedFor(ticket, 90, monday + 89_500)).toBe(0)
  })
})

describe.each(stores)('the first three (%s)', (_, open) => {
  it('can leave an address, and only they', async () => {
    const store = await open()
    for (const [player, score] of [['a', 400], ['b', 300], ['c', 200], ['d', 100]] as const) await enter(store, player, entry(score, player), player, proof())
    const address = newAddress()
    expect(await claim(store, 'c', null, monday)).toEqual({ place: 3, can: true, left: false })
    expect(await claim(store, 'c', address, monday)).toEqual({ place: 3, can: true, left: true })
    expect(await claim(store, 'd', address, monday)).toBeNull()
    expect(await claim(store, 'nobody', address, monday)).toBeNull()
    expect(await claim(store, 'c', address, monday + WEEK_MS)).toBeNull()
    expect((await store.best(prizeBoard(monday), 4)).map(e => e.address)).toEqual([undefined, undefined, address, undefined])
    // Beaten: out of it.
    await enter(store, 'd', entry(500, 'd'), 'd', proof())
    expect(await claim(store, 'c', null, monday)).toBeNull()
  })

  it('of two with the same score, the earlier one is ahead, as on the board', async () => {
    const store = await open()
    for (const [player, score, at] of [['a', 400, 0], ['b', 300, 0], ['late', 200, 9], ['early', 200, 1]] as const) await enter(store, player, entry(score, player, monday + at), player, proof())
    expect(await claim(store, 'early', null, monday)).toMatchObject({ place: 3 })
    expect(await claim(store, 'late', null, monday)).toBeNull()
  })

  it('keep their address with a better run, and can only win with a ticket that held', async () => {
    const store = await open()
    const address = newAddress()
    expect(await enter(store, 'a', entry(100), 'x')).toEqual({ week: 1, ever: 1 })
    expect(await claim(store, 'a', address, monday)).toEqual({ place: 1, can: false, left: false })
    expect(await store.best(prizeBoard(monday), 1)).toEqual([])
    await enter(store, 'a', entry(200), 'x', proof('better'))
    expect(await claim(store, 'a', address, monday)).toEqual({ place: 1, can: true, left: true })
    await enter(store, 'a', entry(300), 'x', proof('best'))
    expect(await claim(store, 'a', null, monday)).toEqual({ place: 1, can: true, left: true })
    // A worse one changes nothing, and nor does a better one that can't win.
    await enter(store, 'a', entry(50), 'x', proof('worse'))
    await enter(store, 'a', entry(900), 'x')
    expect((await readBoard(store, monday)).week[0].score).toBe(900)
    expect(await claim(store, 'a', null, monday)).toEqual({ place: 1, can: true, left: true })
    const [best] = await store.best(prizeBoard(monday), 1)
    expect(best).toMatchObject({ score: 300, address, proof: { keys: 'best' } })
    // Nothing about prizes gets into what everybody can ask for.
    for (const board of ['ever', (await winners(store, monday)).thisWeek.week]) for (const e of await store.best(board, 9)) expect([e.proof, e.address]).toEqual([undefined, undefined])
  })

  it('aren’t shut out by runs that can’t win, however good those are', async () => {
    const store = await open()
    for (let i = 0; i < 12; i++) await enter(store, `robot${i}`, entry(9_000 + i, `Robot ${i}`), 'elsewhere')
    for (const [player, score] of [['a', 400], ['b', 300], ['c', 200], ['d', 100]] as const) await enter(store, player, entry(score, player), player, proof())
    const address = newAddress()
    expect(await claim(store, 'c', address, monday)).toEqual({ place: 3, can: true, left: true })
    expect(await claim(store, 'd', address, monday)).toBeNull()
    expect(await claim(store, 'robot11', address, monday)).toEqual({ place: 1, can: false, left: false })
    expect(await claim(store, 'robot0', address, monday)).toBeNull()
    expect((await winners(store, monday)).thisWeek.top.map(t => [t.place, t.name, t.address])).toEqual([[1, 'a', null], [2, 'b', null], [3, 'c', address], [4, 'd', null]])
  })

  it('keep tapes only for the first of them', async () => {
    const store = await open()
    const all = SHOWN + 5
    for (let i = 0; i < all; i++) expect(await enter(store, `p${i}`, entry(1_000 - i), `x${i}`, proof())).toEqual({ week: i + 1, ever: i + 1 })
    expect(await store.best(prizeBoard(monday), 99)).toHaveLength(SHOWN)
    // A better one still gets in.
    await enter(store, 'late', entry(2_000), 'y', proof())
    expect(await claim(store, 'late', null, monday)).toMatchObject({ place: 1, can: true })
  })

  it('may have runs from before there were prizes', async () => {
    const store = await open()
    await enter(store, 'old', entry(900, 'Old'), 'x')
    expect(await claim(store, 'old', newAddress(), monday)).toEqual({ place: 1, can: false, left: false })
    expect((await winners(store, monday)).thisWeek.top).toEqual([])
    // The board only ever tells what it always told.
    const address = newAddress()
    await enter(store, 'new', entry(950, 'New'), 'a scrambled code', proof())
    await claim(store, 'new', address, monday)
    expect((await winners(store, monday)).thisWeek.top).toEqual([
      { place: 1, name: 'New', score: 950, candles: 10, streak: 2, at: '2026-12-21T00:00:00.000Z', address, connection: 'a scramb', waitedSeconds: 4, run: { rules: RULES, seed: 7, lesson: false, keys: proof().keys }, signs: signsOf(proof().keys) },
    ])
    const board = await readBoard(store, monday)
    for (const e of [...board.week, ...board.ever]) expect(Object.keys(e).sort()).toEqual(['at', 'candles', 'name', 'score', 'streak'])
  })
})

describe('signs of a robot', () => {
  it('are how many keys, and how evenly they come', () => {
    // Letting go of a key isn't pressing one: 3 down, 0 up.
    expect(signsOf(pack([120, 3, 10, 0, 50, 3, 10, 0, 50, 3, 10, 0, 14, 16]))).toEqual({ keys: 4, shortestMs: 200, commonestMs: 500, commonestTimes: 2 })
    expect(signsOf('')).toEqual({ keys: 0, shortestMs: null, commonestMs: null, commonestTimes: 0 })
    expect(signsOf('not a tape!')).toBeNull()
  })
})

describe('the routes', () => {
  const post = (body: unknown, from = '9.9.9.9') => new Request('https://x/api/run', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': from }, body: JSON.stringify(body) })
  const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: monday + 60 * minute })
    g.__runBoard = Promise.resolve(new MemoryStore())
    g.__runSecret = undefined
  })
  afterEach(() => {
    vi.useRealTimers()
    g.__runBoard = undefined
    site.config = null
  })

  it('take a run with its ticket to the owner’s list, and tell nobody else the address or the tape', async () => {
    const [run, tickets, claims, list] = await Promise.all([import('@/app/api/run/route'), import('@/app/api/run/ticket/route'), import('@/app/api/run/claim/route'), import('@/app/api/run/winners/route')])
    site.config = { cronSecret: 'a long enough secret', mongoUri: 'mongodb://never-asked' }
    // Whatever course comes, with enough on the tape to tell it from anything else in an answer.
    let [seed, ticket, tape] = [0, '', played(1, 0)]
    while (tape.keys.length < 16) {
      ;({ seed, ticket } = (await (await tickets.POST(post({}))).json()) as { seed: number; ticket: string })
      tape = played(seed, 12)
    }
    const body = { name: 'Ann', player: id(1), rules: RULES, seed, lesson: false, keys: tape.keys, ticket }

    // Straight away is sooner than anybody could have played it.
    const early = await run.POST(post(body))
    expect(await early.clone().json()).toMatchObject({ place: { week: 1, ever: 1 }, prize: { can: false } })
    vi.setSystemTime(Date.now() + tape.seconds * 1000 + 3_000)
    g.__runBoard = Promise.resolve(new MemoryStore())
    const put = await run.POST(post(body))
    expect(await put.clone().json()).toMatchObject({ prize: { place: 1, can: true, left: false }, board: { week: [{ name: 'Ann', score: Math.round(tape.score) }] } })

    const address = newAddress()
    const left = await claims.POST(post({ player: id(1), address }))
    expect(left.status).toBe(200)
    expect(await left.clone().json()).toEqual({ prize: { place: 1, can: true, left: true } })
    const asked = await claims.POST(post({ player: id(1) }))
    const stranger = await claims.POST(post({ player: id(2), address }))
    expect(stranger.status).toBe(409)
    // Too short, and one that only a program could have.
    const program = PublicKey.findProgramAddressSync([Buffer.from('pot')], new PublicKey(address))[0].toBase58()
    for (const bad of [address.slice(4), program, 7]) expect((await claims.POST(post({ player: id(1), address: bad }))).status).toBe(400)
    expect((await claims.POST(post({ player: 'x', address }))).status).toBe(400)

    const board = await run.GET(new Request('https://x/api/run'))
    expect(board.headers.get('cache-control')).toBe('public, max-age=0, s-maxage=10, stale-while-revalidate=60')
    for (const open of [early, put, left, asked, stranger, board]) {
      const text = await open.text()
      for (const secret of [address, tape.keys, ticket, id(1), 'proof', 'keys', 'address"']) expect(text).not.toContain(secret)
    }

    const ask = (auth?: string) => list.GET(new Request('https://x/api/run/winners', { headers: auth ? { authorization: auth } : {} }))
    for (const no of [undefined, 'Bearer', 'Bearer wrong', 'Bearer a long enough secre']) expect((await ask(no)).status).toBe(401)
    const yes = await ask('Bearer a long enough secret')
    expect(yes.headers.get('cache-control')).toBe('no-store')
    const all = (await yes.json()) as Awaited<ReturnType<typeof winners>>
    expect(all.lastWeek.top).toEqual([])
    expect(all.thisWeek.top).toMatchObject([{ place: 1, name: 'Ann', address, waitedSeconds: 3, run: { rules: RULES, seed, lesson: false, keys: tape.keys } }])
    expect(all.thisWeek.top[0].signs).toEqual(signsOf(tape.keys))
  })

  it.runIf(uri)('save a run in the database the way the live site does, and show it to the next visitor', async () => {
    const [run, tickets] = await Promise.all([import('@/app/api/run/route'), import('@/app/api/run/ticket/route')])
    // The database clears out old weeks by its own clock, so this one runs today.
    vi.useRealTimers()
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() })
    // Nothing is open yet: the first request connects and makes the indexes.
    g.__runBoard = undefined
    site.config = { cronSecret: 'a long enough secret', mongoUri: uri!, mongoDb: `${dbName}_live` }
    try {
      const { seed, ticket } = (await (await tickets.POST(post({}, '3.3.3.3'))).json()) as { seed: number; ticket: string }
      const tape = played(seed, 6)
      vi.setSystemTime(Date.now() + tape.seconds * 1000 + 2_000)
      const body = { name: 'Ann', player: id(1), rules: RULES, seed, lesson: false, keys: tape.keys, ticket }
      const score = Math.round(tape.score)
      const put = await run.POST(post(body, '3.3.3.3'))
      expect(put.status).toBe(200)
      expect(await put.json()).toMatchObject({ place: { week: 1, ever: 1 }, prize: { place: 1, can: true }, held: true, of: weekOf(Date.now()), board: { week: [{ name: 'Ann', score }], ever: [{ name: 'Ann', score }] } })
      // The same press again, after a lost answer: still one run.
      expect(await (await run.POST(post(body, '3.3.3.3'))).json()).toMatchObject({ place: { week: 1, ever: 1 }, held: true })
      // Another server, that has only the database to go by.
      g.__runBoard = undefined
      expect(await (await run.GET(new Request('https://x/api/run'))).json()).toEqual({ week: [expect.objectContaining({ name: 'Ann', score })], ever: [expect.objectContaining({ name: 'Ann', score })] })
    } finally {
      const live = await (globalThis as unknown as { __tbMongo?: Promise<MongoClient> }).__tbMongo
      await live?.db(`${dbName}_live`).dropDatabase()
      await live?.close()
    }
  })

  it('play a run without a ticket, or with a bad one, as they always did', async () => {
    const run = await import('@/app/api/run/route')
    const tape = played(11, 4)
    const body = { name: 'Ben', rules: RULES, seed: 11, lesson: false, keys: tape.keys }
    for (const [n, ticket] of [undefined, 'nonsense', giveTicket('not ours').ticket].entries()) {
      const res = await run.POST(post({ ...body, player: id(n), ticket }, '8.8.8.8'))
      expect(res.status).toBe(200)
      expect(((await res.json()) as { prize: Standing }).prize).toMatchObject({ can: false })
    }
  })

  it('put down a run in its shortest form, however it was sent', async () => {
    const [run, tickets] = await Promise.all([import('@/app/api/run/route'), import('@/app/api/run/ticket/route')])
    const { seed, ticket } = (await (await tickets.POST(post({}, '2.2.2.2'))).json()) as { seed: number; ticket: string }
    const tape = played(seed, 12)
    vi.setSystemTime(Date.now() + tape.seconds * 1000 + 1_000)
    // Every number with empty digits after it.
    const digits = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
    const long = [...tape.keys].map(c => (digits.indexOf(c) < 32 ? `${digits[digits.indexOf(c) + 32]}gA` : c)).join('')
    expect(long.length).toBeGreaterThan(tape.keys.length)
    expect(replay({ rules: RULES, seed, lesson: false, keys: unpack(long)! })?.score).toBe(tape.score)
    const body = { name: 'Ann', player: id(1), rules: RULES, seed, lesson: false, ticket }
    expect((await run.POST(post({ ...body, keys: long }, '2.2.2.2'))).status).toBe(200)
    const best = async () => (await (await g.__runBoard!).best(prizeBoard(Date.now()), 9)).map(e => e.proof?.keys)
    expect(await best()).toEqual([tape.keys])
    // It is still the same run, so its ticket still holds.
    expect(await (await run.POST(post({ ...body, keys: tape.keys }, '2.2.2.2'))).json()).toMatchObject({ prize: { can: true } })
  })

  it('answer whatever is thrown at them, and say nothing about anybody', async () => {
    const [run, tickets, claims] = await Promise.all([import('@/app/api/run/route'), import('@/app/api/run/ticket/route'), import('@/app/api/run/claim/route')])
    const good = { name: 'Ann', player: id(1), rules: RULES, seed: 1, lesson: false, keys: '' }
    const odd = ['', 'null', '5', '"x"', '[]', 'true', '['.repeat(400), '{"__proto__":{"player":"x"}}', '{"player":{"$ne":null}}', ...[null, '', 7, {}, { $gt: '' }].map(address => JSON.stringify({ player: id(1), address })), ...[-1, 1.5, 2 ** 31, '7', null, {}].map(seed => JSON.stringify({ ...good, seed })), ...['A', 'g', '\ud800', '\0', '_'.repeat(50_000)].map(keys => JSON.stringify({ ...good, keys })), ...[{ $ne: 1 }, ['x'], 7, 'x'.repeat(5_000)].map(ticket => JSON.stringify({ ...good, ticket }))]
    const froms = ['', ',', '::', ':::', '%', 'a:b:c:d:e:f:g:h:i', '[::1]:80', 'x'.repeat(9_000), '::ffff:1.2.3.4']
    for (const [i, body] of odd.entries()) {
      for (const { POST } of [run, tickets, claims]) {
        const res = await POST(new Request('https://x/api/run', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': froms[i] ?? `3.3.3.${i}` }, body }))
        expect([200, 400, 409, 413, 422], body.slice(0, 60)).toContain(res.status)
        if (res.status !== 200) expect(Object.keys((await res.json()) as object)).toEqual(['error'])
      }
    }
  })

  it('leave an address alone that belongs to somebody else', async () => {
    const { POST } = await import('@/app/api/run/claim/route')
    const [mine, theirs, store] = [newAddress(), newAddress(), await g.__runBoard!]
    await enter(store, id(1), entry(500, 'Ann', Date.now()), 'x', proof())
    expect((await POST(post({ player: id(1), address: mine }, '1.1.1.1'))).status).toBe(200)
    for (const player of [id(2), id(1).toUpperCase().replace('4', 'A'), `${id(1)} `, '-'.repeat(36), { $ne: '' }, undefined]) expect([400, 409]).toContain((await POST(post({ player, address: theirs, board: prizeBoard(Date.now()) }, '1.1.1.2'))).status)
    expect((await store.best(prizeBoard(Date.now()), 9)).map(e => e.address)).toEqual([mine])
  })

  it('count every try at an address, also the bad ones', async () => {
    const { POST } = await import('@/app/api/run/claim/route')
    const got = []
    for (let i = 0; i < 20; i++) got.push((await POST(post({ player: id(1), address: `nonsense ${i}` }, '7.7.7.7'))).status)
    expect(got).toEqual([...Array(15).fill(400), ...Array(5).fill(429)])
  })

  it('stay quick under a flood, and shut for whoever keeps asking', async () => {
    const { limiter } = await import('@/app/api/run/guard')
    const tooOften = limiter()
    const start = performance.now()
    for (let i = 0; i < 50_000; i++) expect(tooOften('one', monday + i)).toBe(i >= 15)
    expect(performance.now() - start).toBeLessThan(5_000)
    expect(tooOften('another', monday)).toBe(false)
    expect(tooOften('one', monday + 50_000 + 61_000)).toBe(false)
  })

  it('keep the owner’s list shut where there is no secret', async () => {
    const { GET } = await import('@/app/api/run/winners/route')
    const ask = () => GET(new Request('https://x/api/run/winners', { headers: { authorization: 'Bearer ' } }))
    expect((await ask()).status).toBe(503)
    site.config = { cronSecret: null, mongoUri: null }
    expect((await ask()).status).toBe(503)
  })

  it('give out only so many tickets a minute', async () => {
    const { POST } = await import('@/app/api/run/ticket/route')
    const got = []
    for (let i = 0; i < 20; i++) got.push((await POST(post({}, '7.7.7.7'))).status)
    expect(got.filter(s => s === 200)).toHaveLength(15)
    expect((await POST(post({}, '6.6.6.6'))).status).toBe(200)
    vi.setSystemTime(Date.now() + 61_000)
    expect((await POST(post({}, '7.7.7.7'))).status).toBe(200)
  })
})

describe('money', () => {
  it('can’t be reached from anywhere in the game', () => {
    const at = (path: string) => fileURLToPath(new URL(path, import.meta.url))
    const files = ['.', '../app/api/run', '../components/run'].flatMap(dir => readdirSync(at(dir), { recursive: true, encoding: 'utf8' }).filter(f => /\.tsx?$/.test(f) && !f.includes('.test.')).map(f => at(`${dir}/${f}`)))
    expect(files.length).toBeGreaterThan(30)
    for (const file of files) {
      const text = readFileSync(file, 'utf8')
      expect(text.match(/liveConfig|payoutKey|PRIVATE_KEY|parseSecretKey|fromSecretKey|Keypair|Transaction\b/), file).toBeNull()
      // From the live side, only these: nothing that knows how to pay.
      for (const [, from] of text.matchAll(/from '@\/live\/([^']+)'/g)) expect(['address', 'config', 'parse', 'public', 'vote'], file).toContain(from)
    }
  })
})

describe('which runs are worth sending', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('one that can win isn’t held back by a better one that can’t', async () => {
    vi.resetModules()
    const kept = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) })
    vi.stubGlobal('fetch', async (_: string, { body }: { body: string }) => Response.json({ place: { week: 1, ever: 1 }, prize: null, held: 'ticket' in JSON.parse(body), board: { week: [], ever: [] } }))
    const { beatsWhatWasSent, sendRun } = await import('./post')
    const run = { rules: RULES, seed: 1, lesson: false, keys: '' }
    expect(beatsWhatWasSent(1)).toBe(true)
    await sendRun('Ann', 900, run)
    // Without a ticket it is as it always was: only a better one is sent.
    expect([beatsWhatWasSent(900), beatsWhatWasSent(901)]).toEqual([false, true])
    expect(beatsWhatWasSent(500, 'ticket')).toBe(true)
    await sendRun('Ann', 500, { ...run, ticket: 'ticket' })
    expect([beatsWhatWasSent(500, 'ticket'), beatsWhatWasSent(501, 'ticket'), beatsWhatWasSent(501)]).toEqual([false, true, false])
  })
})

describe('a course fetched ahead of time', () => {
  const settled = () => new Promise(r => setTimeout(r, 0))
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('is there at once for the next run, and never holds one up', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: monday })
    vi.resetModules()
    let n = 0
    const fetched = vi.fn(async () => Response.json({ seed: ++n, ticket: `t${n}` }))
    vi.stubGlobal('fetch', fetched)
    const { courseAhead, takeCourse } = await import('./post')
    // Nothing yet: the run starts on a course of its own.
    expect(takeCourse()).toBeNull()
    await settled()
    for (let i = 0; i < 50; i++) courseAhead()
    expect(fetched).toHaveBeenCalledTimes(1)
    expect(takeCourse()).toEqual({ seed: 1, ticket: 't1' })
    await settled()
    expect(takeCourse()).toEqual({ seed: 2, ticket: 't2' })
    await settled()
    // Left alone for too long, it is swapped for a new one.
    vi.setSystemTime(monday + 6 * minute)
    expect(takeCourse()).toBeNull()
    await settled()
    expect(takeCourse()).toEqual({ seed: 4, ticket: 't4' })
  })

  it.each([
    ['offline', async () => Promise.reject(new TypeError('Failed to fetch'))],
    ['refused', async () => Response.json({ error: 'no' }, { status: 429 })],
    ['nonsense', async () => new Response('<html>')],
    ['somebody else’s numbers', async () => Response.json({ seed: -4, ticket: 'x' })],
  ])('is simply not there when it can’t be had (%s)', async (_, answer) => {
    vi.useFakeTimers({ toFake: ['Date'], now: monday })
    vi.resetModules()
    const fetched = vi.fn(answer)
    vi.stubGlobal('fetch', fetched)
    const { takeCourse } = await import('./post')
    for (let i = 0; i < 5; i++) {
      expect(takeCourse()).toBeNull()
      await settled()
    }
    // It doesn't keep asking either.
    expect(fetched).toHaveBeenCalledTimes(1)
    vi.setSystemTime(monday + 16_000)
    takeCourse()
    expect(fetched).toHaveBeenCalledTimes(2)
  })
})
