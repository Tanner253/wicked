import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { MongoClient } from 'mongodb'
import { greet, lineMessage, MemoryPush, MongoPush, nearMessage, openMessage, paidMessage, PER_CONNECTION, tell, tellRound, waitingMessage, type About, type Device, type Message, type PushStore, type Round } from './push'
import type { Sent } from './web-push'

/** Against the in-memory store always, and against MongoDB when TEST_MONGODB_URI is set (a database of its own, dropped afterwards). */

const about: About = { ticker: 'WICK', page: '/t/wick' }
const T = Date.UTC(2026, 11, 24)
const device = (name: string, wallet: string | null = null): Device => ({ endpoint: `https://fcm.googleapis.com/${name}`, p256dh: 'p', auth: 'a', wallet })

const uri = process.env.TEST_MONGODB_URI
const client = uri ? new MongoClient(uri) : null
const names: string[] = []
const stores: [string, () => PushStore][] = [['memory', () => new MemoryPush()]]
if (client)
  stores.push([
    'mongo',
    () => {
      names.push(`tb_v2_push_test_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`)
      return new MongoPush(client.db(names.at(-1)))
    },
  ])
beforeAll(async () => void (await client?.connect()))
afterAll(async () => {
  await Promise.all(names.map(n => client!.db(n).dropDatabase()))
  await client?.close()
})

describe.each(stores)('who wants alerts, in %s', (_, open) => {
  it('is kept once per browser, with the wallet it named last', async () => {
    const s = open()
    expect(await s.has(device('a').endpoint)).toBe(false)
    expect(await s.put(device('a', 'W1'), 'home', T)).toBe('ok')
    expect(await s.put(device('b'), 'home', T)).toBe('ok')
    expect(await s.put(device('a', 'W2'), 'work', T)).toBe('ok')
    expect(await s.has(device('a').endpoint)).toBe(true)
    expect(await s.following(['W1'])).toEqual([])
    expect(await s.following(['W2', 'W3'])).toEqual([device('a', 'W2')])
    expect(await s.all()).toHaveLength(2)
    await s.drop(device('a').endpoint)
    expect(await s.all()).toEqual([device('b')])
  })

  it('is limited to so many from one connection, but a known browser can always change', async () => {
    const s = open()
    for (let i = 0; i < PER_CONNECTION; i++) expect(await s.put(device(`d${i}`), 'farm', T)).toBe('ok')
    expect(await s.put(device('more'), 'farm', T)).toBe('many')
    expect(await s.put(device('d0', 'W'), 'farm', T)).toBe('ok')
    expect(await s.put(device('more'), 'elsewhere', T)).toBe('ok')
  })

  it('makes one pair of keys for good, and lets one server do the telling', async () => {
    const s = open()
    const [a, b] = await Promise.all([s.keys(), s.keys()])
    expect(a).toEqual(b)
    expect(await s.keys()).toEqual(a)
    expect((await Promise.all([s.claim('x', T), s.claim('x', T), s.claim('x', T)])).filter(Boolean)).toHaveLength(1)
    expect(await s.claim('y', T, 60 * 86_400_000)).toBe(true)
    expect(await s.claim('y', T, 60 * 86_400_000)).toBe(false)
  })
})

describe('what they are told', () => {
  const line = [{ wallet: 'W1', sol: 0.07 }, { wallet: 'W2', sol: 0.03 }]

  it('is about their own place, or else about the pot', () => {
    const o = { round: 131, msLeft: 179_000, usd: 60 }
    expect(lineMessage(about, line, 'W2', o)).toEqual({ title: 'You’re #2 in line', body: '$1.80 is yours in 3 min if the price stays here.', tag: 'wicked-line-131', url: '/t/wick', lasts: 179 })
    for (const wallet of [null, 'W9']) expect(lineMessage(about, line, wallet, o)).toMatchObject({ title: 'The $WICK pot is full', body: '2 holders are in line for $6.00. It pays in 3 min.' })
    expect(lineMessage(about, line.slice(0, 1), null, { ...o, usd: null }).body).toBe('1 holder is in line for 0.070 SOL. It pays in 3 min.')
  })

  it('is what the payout sent', () => {
    expect(paidMessage(about, 122, line[0], 60)).toEqual({ title: 'Got wicked, got paid', body: 'Round 122 sent you $4.20 (0.070 SOL). It’s in your wallet.', tag: 'wicked-paid-122', url: '/t/wick/payouts/122', lasts: 86_400 })
    expect(paidMessage(about, 122, line[0], null).body).toBe('Round 122 sent you 0.070 SOL. It’s in your wallet.')
  })
})

describe('a pot that is nearly full', () => {
  it('says how far it has to go, and your place if you have one', () => {
    const pot = { holds: 0.2049, needs: 0.25 }
    expect(nearMessage(about, pot, ['W2', 'W1'], 'W1', { fill: 122, usd: 60 })).toEqual({ title: 'The $WICK pot is 81% full', body: 'You’re #2 in line right now. $2.71 to go until it pays.', tag: 'wicked-near-122', url: '/t/wick', lasts: 3_600 })
    for (const wallet of [null, 'W9']) expect(nearMessage(about, pot, ['W2', 'W1'], wallet, { fill: 122, usd: null }).body).toBe('0.045 SOL to go. Once it’s full, the next 0:00 pays the holders who are down the most.')
    // Everybody is in profit: a full pot wouldn’t pay either.
    expect(nearMessage(about, pot, [], 'W1', { fill: 122, usd: null }).body).toBe('0.045 SOL to go. Nobody is in line right now: once it’s full, it waits for a holder who is down enough.')
    // Never "100% full" while it isn't.
    expect(nearMessage(about, { holds: 0.24999, needs: 0.25 }, [], null, { fill: 0, usd: null }).title).toBe('The $WICK pot is 99% full')
  })
})

describe('telling them', () => {
  const sending = (answer: (d: string) => Sent = () => 'ok') => {
    const out: [string, Message][] = []
    return { out, send: async (to: { endpoint: string }, m: Message) => (out.push([to.endpoint.split('/').pop()!, m]), answer(to.endpoint)) }
  }
  const filled = async () => {
    const s: PushStore = new MemoryPush()
    await s.put(device('one', 'W1'), 'a', T)
    await s.put(device('two', 'W2'), 'a', T)
    await s.put(device('pot'), 'a', T)
    return s
  }
  const round = (over: Partial<Round> = {}): Round => ({ round: 131, msLeft: 179_000, last: null, line: async () => [{ wallet: 'W1', sol: 0.1 }], openedAt: null, pot: null, fill: async () => 122, front: async () => ['W2', 'W1'], idleAt: null, next: async () => ['W2', 'W5', 'W1'], ...over })
  const usd = async () => null
  const empty: Message = { title: '', body: '', tag: '', url: '', lasts: 60 }

  it('happens once per round, however often it is looked at', async () => {
    const s = await filled()
    const { out, send } = sending()
    expect(await tellRound(s, about, round(), { usd, send, now: T })).toEqual({ near: 0, full: 0, line: 3, paid: 0, open: 0 })
    expect(await tellRound(s, about, round({ msLeft: 119_000 }), { usd, send, now: T })).toEqual({ near: 0, full: 0, line: 0, paid: 0, open: 0 })
    expect(out.map(([d, m]) => [d, m.title]).sort()).toEqual([['one', 'You’re #1 in line'], ['pot', 'The $WICK pot is full'], ['two', 'The $WICK pot is full']])
  })

  it('leaves everybody alone while the round pays nobody, or has long to go', async () => {
    const s = await filled()
    const { out, send } = sending()
    await tellRound(s, about, round({ line: async () => [] }), { usd, send, now: T })
    await tellRound(s, about, round({ msLeft: 400_000, line: () => Promise.reject(new Error('not asked for')) }), { usd, send, now: T })
    await tellRound(s, about, round({ msLeft: 20_000 }), { usd, send, now: T })
    expect(out).toEqual([])
    // The pot filled a minute later: that is still in time.
    await tellRound(s, about, round({ msLeft: 119_000 }), { usd, send, now: T })
    expect(out).toHaveLength(3)
  })

  it('tells the winners of a payout, and only them', async () => {
    const s = await filled()
    const { out, send } = sending()
    const last = { round: 130, paidAt: T - 30_000, winners: [{ wallet: 'W2', sol: 0.05 }, { wallet: 'W7', sol: 0.02 }] }
    expect(await tellRound(s, about, round({ msLeft: 800_000, last }), { usd, send, now: T })).toEqual({ near: 0, full: 0, line: 0, paid: 1, open: 0 })
    expect(out).toEqual([['two', paidMessage(about, 130, last.winners[0], null)]])
    await tellRound(s, about, round({ msLeft: 740_000, last }), { usd, send, now: T })
    expect(out).toHaveLength(1)
  })

  it('says once per payout that the pot is nearly full, with each their place', async () => {
    const s = await filled()
    const { out, send } = sending()
    const at = (holds: number, over: Partial<Round> = {}) => tellRound(s, about, round({ msLeft: 800_000, pot: { holds, needs: 0.25 }, ...over }), { usd, send, now: T })
    // Too early, already full, or so late that the line's own message is about to go out.
    await at(0.19, { fill: () => Promise.reject(new Error('not asked for')) })
    await at(0.25)
    await at(0.21, { msLeft: 30_000 })
    expect(out).toEqual([])
    expect(await at(0.2)).toEqual({ near: 3, full: 0, line: 0, paid: 0, open: 0 })
    expect(out.map(([d, m]) => [d, m.body.split('.')[0]]).sort()).toEqual([['one', 'You’re #2 in line right now'], ['pot', '0'], ['two', 'You’re #1 in line right now']])
    // Rounds later, still filling up: they have heard. After the next payout it is news again.
    expect(await at(0.24, { round: 140 })).toMatchObject({ near: 0 })
    expect(await at(0.21, { round: 150, fill: async () => 141 })).toMatchObject({ near: 3 })
  })

  it('says once per fill that a full pot found nobody, with who a dip puts in line first', async () => {
    const s = await filled()
    const { out, send } = sending()
    const at = (over: Partial<Round> = {}) => tellRound(s, about, round({ msLeft: 860_000, pot: { holds: 0.376, needs: 0.25 }, idleAt: T - 40_000, line: async () => [], ...over }), { usd: async () => 60, send, now: T })
    // It paid or wasn't full, it was a while ago, or this round is nearly over too.
    await at({ idleAt: null, fill: () => Promise.reject(new Error('not asked for')) })
    await at({ idleAt: T - 11 * 60_000 })
    await at({ msLeft: 100_000 })
    expect(out).toEqual([])
    expect(await at()).toEqual({ near: 0, full: 3, line: 0, paid: 0, open: 0 })
    const said = Object.fromEntries(out.map(([d, m]) => [d, m]))
    expect(said.two).toEqual({ title: 'The $WICK pot is full', body: '$22.56 is waiting, and nobody was in line at 0:00. If the price dips, you’re the first to get in line.', tag: 'wicked-full-122', url: '/t/wick', lasts: 860 })
    expect(said.one.body).toMatch(/you’re #3 to get in line\.$/)
    expect(said.pot.body).toMatch(/The first round that finds a holder who is down enough pays\.$/)
    expect(await at({ round: 140 })).toMatchObject({ full: 0 })
    expect(await at({ round: 150, fill: async () => 149 })).toMatchObject({ full: 3 })
    expect(waitingMessage(about, 0.376, [], 'W1', { fill: 0, msLeft: 200, usd: null })).toMatchObject({ body: expect.stringContaining('0.376 SOL is waiting'), lasts: 1 })
  })

  it('says once that a new high has opened the pot, with each their place', async () => {
    const s = await filled()
    const { out, send } = sending()
    const at = (over: Partial<Round> = {}, now = T) => tellRound(s, about, round({ msLeft: 400_000, line: async () => [], pot: { holds: 1.03, needs: 0.25 }, openedAt: T - 50_000, ...over }), { usd: async () => 60, send, now })
    // Still locked, or open for hours.
    await at({ openedAt: null, pot: null })
    await at({}, T + 61 * 60_000)
    expect(out).toEqual([])
    expect(await at()).toEqual({ near: 0, full: 0, line: 0, paid: 0, open: 3 })
    const said = Object.fromEntries(out.map(([d, m]) => [d, m]))
    expect(said.pot).toEqual({ title: 'New all-time high: the $WICK pot is open', body: '$61.80 is in it. From now on, 0:00 pays whoever is in line.', tag: `wicked-open-${T - 50_000}`, url: '/t/wick', lasts: 3_600 })
    expect(said.one.body).toBe('$61.80 is in it. You’re #2 in line right now.')
    expect(await at({}, T + 60_000)).toMatchObject({ open: 0 })
    expect(openMessage(about, { holds: 0.1, needs: 0.25 }, [], null, { openedAt: 0, usd: null }).body).toBe('0.100 SOL is in it. It pays once it holds 0.250 SOL.')
  })

  it('says nothing about a payout from long ago', async () => {
    const s = await filled()
    const { out, send } = sending()
    await tellRound(s, about, round({ msLeft: 800_000, last: { round: 122, paidAt: T - 2 * 3_600_000, winners: [{ wallet: 'W2', sol: 1 }] } }), { usd, send, now: T })
    expect(out).toEqual([])
  })

  it('forgets a browser that is gone, and keeps one that only didn’t answer', async () => {
    const s = await filled()
    const { send } = sending(d => (d.endsWith('one') ? 'gone' : d.endsWith('two') ? 'failed' : 'ok'))
    expect(await tell(s, await s.all(), () => empty, send)).toBe(1)
    expect((await s.all()).map(d => d.endpoint.split('/').pop())).toEqual(['two', 'pot'])
  })

  it('greets a new browser again until its push service knows it, but not for ever', async () => {
    const waited: number[] = []
    const sleep = async (ms: number) => void waited.push(ms)
    const answers: Sent[] = ['gone', 'gone', 'ok']
    expect(await greet(async () => answers.shift()!, device('new'), empty, sleep)).toBe(true)
    expect(waited).toEqual([1_500, 2_500])
    expect(await greet(async () => 'gone', device('never'), empty, sleep)).toBe(false)
  })

  it('stops when the minute is used up', async () => {
    const s = await filled()
    let clock = T
    const send = async (): Promise<Sent> => ((clock += 60_000), 'ok')
    const many = Array.from({ length: 200 }, (_, i) => device(`m${i}`))
    expect(await tell(s, many, () => empty, send, () => clock)).toBeLessThan(200)
  })
})
