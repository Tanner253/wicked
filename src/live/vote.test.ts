import { generateKeyPairSync, sign } from 'node:crypto'
import bs58 from 'bs58'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { Rng } from '@/demo/rng'
import { COUNT_EVERY_MS, reached, SIGNED_FOR_MS, tally, voteMessage, type Ballot } from '@/engine/ballot'
import { rulesFor, SETTING_OPTIONS, wickRules } from '@/engine/listing'
import { firstRoundStart, roundAt, roundEnd } from './clock'
import type { StoredHolder } from './fold'
import { settleDue } from './settle'
import { buildSnapshot } from './snapshot'
import { FINAL_STATUSES, type LiveStore } from './store'
import { FakeChain, FakeRpc, newWallet, testStores } from './testing'
import { applyVote, checkVoters, clockNow, countVotes, rulesNow, scramble, signedBy, standings, votersNow, weightOf, type Standings } from './vote'

const MIN = 60_000
const RULES = wickRules({ winners: 3 })
const START = firstRoundStart(1_800_000_000_000, 60)
const NOW: Ballot = { winners: 3, split: 'top', roundMinutes: 15, minPot: 0.25 }

const holder = (wallet: string, over: Partial<StoredHolder> = {}): StoredHolder => ({
  wallet, balance: 1_000_000, bought: 1_000_000, spent: 30, firstBuyAt: START - 600 * MIN, sold: false, movedOut: false, gotTransfer: false,
  lastWinRound: null, recent: [], capCutSol: 0, paidSol: 0, buys: [], slot: 1, n: 1, ...over,
})

const votes = (ballot: Ballot, voters = 5): Standings => ({ deciding: { ...tally([{ ballot, weight: 100, voters }]) }, quorum: { voters: 5, weight: 50 }, crowd: null })

async function books(open: () => Promise<LiveStore>, holders = 12) {
  const store = await open()
  await store.meta(START, 15)
  await store.setMeta({ potSol: 1, lastPrice: 1e-5, historyDone: true })
  await store.noteIngested(START + 100 * 24 * 60 * MIN)
  await store.saveHolders(Array.from({ length: holders }, (_, i) => holder(`W${i}`, { spent: 30 + i })))
  await store.insertEvents([{ id: 'p:0', sig: 'p', slot: 2, ix: 0, at: START - MIN, wallet: 'X', kind: 'buy', tokens: 1000, sol: 0.01, venue: 'curve', pre: null, post: 1000 }])
  return store
}

const settle = (store: LiveStore, now: number, chain = new FakeChain()) =>
  settleDue({ mint: 'MINT', store, chain, rpc: new FakeRpc(), rules: RULES, now: () => now, config: { payoutsEnabled: true, minPayoutSol: 1e-6, platformWallet: null, burnEnabled: false, minBurnSol: 0.2, reserveSol: 0.02 } })

function suite(name: string, open: () => Promise<LiveStore>) {
  describe(`a vote's way to the pot (${name})`, () => {
    it('is announced for the next round, and takes over once the round before it is settled', async () => {
      const store = await books(open)
      const to: Ballot = { winners: 10, split: 'even', roundMinutes: 60, minPot: 0.5 }
      const counted = START + 20_000
      expect(await countVotes(store, RULES, async () => votes(to), counted)).toEqual(['vote: 10 winner(s), even, 60 min, pot 0.5 SOL from round 2'])
      // Counted once an hour, however often it is asked.
      expect(await countVotes(store, RULES, () => Promise.reject(new Error('asked again')), counted + MIN)).toEqual([])
      expect(await applyVote(store, RULES, counted + MIN)).toEqual([])
      expect(clockNow(RULES, await store.meta(0), counted + MIN)).toEqual({ rules: RULES, start: START })

      // Round 1 has ended but isn't settled: pages already show round 2 as it will run, and nothing is stored yet.
      const after = START + 15 * MIN + 2_000
      const shown = clockNow(RULES, await store.meta(0), after)
      expect(shown.rules.shares).toHaveLength(10)
      expect(roundAt(after, shown.start, 60)).toBe(2)
      expect(roundEnd(2, shown.start, 60)).toBe(START + 75 * MIN)
      expect(await applyVote(store, RULES, after)).toEqual([])

      const chain = new FakeChain()
      await settle(store, after, chain)
      const first = (await store.round(1))!
      expect(first).toMatchObject({ status: 'paid', endsAt: START + 15 * MIN, ran: NOW })
      expect(first.winners).toHaveLength(3)
      expect(await applyVote(store, RULES, after + 1_000)).toEqual(['vote: round 2 on runs with 10 winner(s), even, 60 min, pot 0.5 SOL'])
      expect(await applyVote(store, RULES, after + 2_000)).toEqual([])
      const meta = await store.meta(0)
      expect(meta).toMatchObject({ voted: to, voteNext: null, roundMinutes: 60, start: shown.start, began: START })
      expect(meta.voteLog).toEqual([{ at: START + 15 * MIN, round: 2, from: NOW, to }])
      expect(clockNow(RULES, meta, after)).toEqual(shown)

      // Nothing is due where the old rounds would have ended, and round 2 pays ten at the end of its hour.
      await settle(store, START + 30 * MIN + 5_000, chain)
      expect(await store.round(2)).toBeNull()
      await store.incMeta({ potSol: 1 })
      await settle(store, START + 75 * MIN + 2_000, chain)
      const second = (await store.round(2))!
      expect(second).toMatchObject({ status: 'paid', endsAt: START + 75 * MIN, ran: to })
      // The three just paid sit it out, so nine of the twelve are left for ten places.
      expect(second.winners).toHaveLength(9)
      expect(chain.built).toHaveLength(2)
    })

    it('changes nothing without enough votes, or when they want what is in place', async () => {
      const store = await books(open)
      expect(await countVotes(store, RULES, async () => votes({ ...NOW, winners: 10 }, 4), START + 1)).toEqual([])
      expect((await store.meta(0)).voteNext).toBeNull()
      expect(await countVotes(store, RULES, async () => votes(NOW), START + COUNT_EVERY_MS)).toEqual([])
      expect((await store.meta(0)).voteNext).toBeNull()
      expect((await store.meta(0)).voteCountedAt).toBe(START + COUNT_EVERY_MS)
    })

    it('two servers at once count and switch only once', async () => {
      const store = await books(open)
      const to: Ballot = { ...NOW, roundMinutes: 60 }
      expect((await Promise.all([1, 2, 3].map(() => countVotes(store, RULES, async () => votes(to), START + 1)))).flat()).toHaveLength(1)
      await settle(store, START + 15 * MIN + 2_000)
      expect((await Promise.all([1, 2, 3].map(() => applyVote(store, RULES, START + 15 * MIN + 3_000)))).flat()).toHaveLength(1)
      expect((await store.meta(0)).voteLog).toHaveLength(1)
    })

    it('keeps the schedule it was announced with, however late the server gets to it', async () => {
      const store = await books(open)
      await store.setMeta({ roundMinutes: 60, voted: { ...NOW, roundMinutes: 60 }, voteNext: { ballot: { ...NOW, winners: 5 }, fromRound: 2, decidedAt: 7 } })
      // Round 2 began at 1:00. Nobody is there until 1:35, when rounds 2 and 3 of 15 minutes have ended and round 4 is under way.
      const late = START + 95 * MIN
      for (const at of [60, 62, 74, 76, 89, 91, 95]) {
        const { rules, start } = clockNow(RULES, await store.meta(0), START + at * MIN)
        expect([rules.shares.length, rules.roundMinutes, roundEnd(2, start, 15)]).toEqual([5, 15, START + 75 * MIN])
      }
      const chain = new FakeChain()
      expect((await settle(store, late, chain)).due).toBe(3)
      expect((await store.rounds(9)).map(r => [r.round, r.status, r.endsAt, r.ran?.roundMinutes, r.ran?.winners])).toEqual([
        [3, 'paid', START + 90 * MIN, 15, 5],
        [2, 'missed', START + 75 * MIN, 15, 5],
        [1, 'missed', START + 60 * MIN, 60, 3],
      ])
      expect(chain.built).toHaveLength(1)
      expect(await store.meta(0)).toMatchObject({ voteNext: null, voted: { ...NOW, winners: 5 }, roundMinutes: 15, lastSettledRound: 3 })
    })

    it('the last round before a longer one is still paid when its trades come in late', async () => {
      const store = await books(open)
      await store.setMeta({ voteNext: { ballot: { ...NOW, roundMinutes: 60 }, fromRound: 2, decidedAt: 7 } })
      const chain = new FakeChain()
      // By the old length round 2 would have ended too, and round 1 been given up.
      expect((await settle(store, START + 33 * MIN, chain)).due).toBe(1)
      expect(await store.round(1)).toMatchObject({ status: 'paid', endsAt: START + 15 * MIN })
      expect(await applyVote(store, RULES, START + 33 * MIN)).toHaveLength(1)
      expect(await store.round(2)).toBeNull()
    })

    it('gives at least a minute’s notice, counting what the count itself took', async () => {
      const store = await books(open)
      const to: Ballot = { ...NOW, winners: 5 }
      expect(await countVotes(store, RULES, async () => votes(to), START + 14.5 * MIN)).toEqual(['vote: 5 winner(s), top, 15 min, pot 0.25 SOL from round 3'])
    })

    it('leaves one winner alone when votes only differ on how to split it', async () => {
      const store = await books(open)
      await store.setMeta({ voted: { ...NOW, winners: 1, split: 'even' } })
      expect(await countVotes(store, RULES, async () => votes({ ...NOW, winners: 1, split: 'balanced' }), START + 1)).toEqual([])
      expect((await store.meta(0)).voteNext).toBeNull()
      // How to split it counts again as soon as there are more of them.
      expect(await countVotes(store, RULES, async () => votes({ ...NOW, winners: 5, split: 'balanced' }), START + COUNT_EVERY_MS)).toHaveLength(1)
      expect((await store.meta(0)).voteNext!.ballot).toMatchObject({ winners: 5, split: 'balanced' })
    })

    it('puts the count off while it can’t be made', async () => {
      const store = await books(open)
      const to: Ballot = { ...NOW, winners: 5 }
      await expect(countVotes(store, RULES, () => Promise.reject(new Error('unread')), START + 1)).rejects.toThrow('unread')
      expect(await countVotes(store, RULES, async () => votes(to), START + MIN)).toHaveLength(1)
    })
  })

  it(`never skips, repeats, overlaps or renumbers a round, whatever is voted and however often the server is down (${name})`, async () => {
    for (let seed = 1; seed <= (name === 'memory' ? 24 : 2); seed++) {
      const rng = new Rng(seed)
      const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rng.next() * xs.length)]
      const store = await books(open)
      const chain = new FakeChain()
      chain.walletSol = async () => 1e6
      const shownEnds = new Map<number, Set<number>>()
      let now = START + 21_000
      let downUntil = 0
      while (now < START + 24 * 60 * MIN) {
        const seen = await store.meta(0)
        const c = clockNow(RULES, seen, now)
        const showing = roundAt(now, c.start, c.rules.roundMinutes)
        shownEnds.set(showing, (shownEnds.get(showing) ?? new Set()).add(roundEnd(showing, c.start, c.rules.roundMinutes)))
        await store.incMeta({ potSol: 0.05 })
        if (now >= downUntil) {
          await settle(store, now, chain)
          await applyVote(store, RULES, now)
          await countVotes(store, RULES, async () => votes({ winners: pick(SETTING_OPTIONS.winners), split: pick(SETTING_OPTIONS.split), roundMinutes: pick(SETTING_OPTIONS.roundMinutes), minPot: pick(SETTING_OPTIONS.minPot) }), now)
          if (rng.next() < 0.02) downUntil = now + rng.next() * 100 * MIN
        }
        now += MIN
      }
      const rounds = (await store.rounds(1_000)).reverse()
      expect(rounds.length).toBeGreaterThan(20)
      let end = START
      rounds.forEach((r, i) => {
        expect(r.round).toBe(i + 1)
        expect(FINAL_STATUSES.has(r.status)).toBe(true)
        // Each round starts where the last one ended and runs exactly as long as its rules say.
        expect(r.endsAt - end).toBe(r.ran!.roundMinutes * MIN)
        end = r.endsAt
        if (r.status === 'paid') expect(r.winners.length).toBeLessThanOrEqual(r.ran!.winners)
        // Every countdown anybody ever saw for it was the right one, whether or not the server was there.
        expect([...(shownEnds.get(r.round) ?? [])]).toEqual([r.endsAt])
      })
      expect(new Set(chain.built.map(b => b.sig)).size).toBe(rounds.filter(r => r.status === 'paid').length)
      expect(rounds.filter(r => r.status === 'paid').length).toBeGreaterThan(10)
      expect((await store.meta(0)).voteLog!.length).toBeGreaterThan(3)
    }
  }, 60_000)
}

for (const { name, open, close } of await testStores()) {
  suite(name, open)
  afterAll(close)
}

it('shows pages the round as it will run, from 0:00 on', async () => {
  const [memory] = await testStores()
  const store = await books(memory.open)
  await store.setMeta({ voteNext: { ballot: { winners: 5, split: 'balanced', roundMinutes: 30, minPot: 1 }, fromRound: 2, decidedAt: 1 } })
  const at = async (now: number) => (await buildSnapshot(store, { mint: 'M', rules: RULES, now, payoutsOn: true, exclude: [] })).snapshot
  const before = await at(START + 14 * MIN)
  expect([before.start, before.rules.roundMinutes, before.rules.shares.length]).toEqual([START, 15, 3])
  // Sent ahead, so a browser switches at 0:00 without asking.
  expect(before.next).toMatchObject({ at: START + 15 * MIN, rules: wickRules({ winners: 5, split: 'balanced', roundMinutes: 30, minPot: 1 }) })
  const after = await at(START + 15 * MIN + 1_000)
  expect(after.rules).toEqual(wickRules({ winners: 5, split: 'balanced', roundMinutes: 30, minPot: 1 }))
  expect([before.minPot, after.minPot]).toEqual([0.25, 1])
  expect(after.next).toBeUndefined()
  expect(after.start).toBe(before.next!.start)
  expect(roundEnd(2, after.start, 30)).toBe(START + 45 * MIN)
  // Round 1 is the one being settled.
  expect(after.stage).toMatchObject({ round: 1, status: 'settling' })
})

describe('what a vote weighs', () => {
  const now = START
  const wallet = newWallet()
  const w = (over: Partial<StoredHolder>) => weightOf(holder(wallet, over), rulesFor(), 1_000_000_000, now)
  it('one for each token bought and held for the hold time, and still held', () => {
    expect(w({})).toBe(1_000_000)
    expect(w({ balance: 400_000 })).toBe(400_000)
    expect(w({ balance: 0 })).toBe(0)
    expect(w({ recent: [{ at: now - 5 * MIN, tokens: 300_000, sol: 1 }] })).toBe(700_000)
    expect(w({ recent: [{ at: now - 15 * MIN, tokens: 300_000, sol: 1 }] })).toBe(1_000_000)
  })
  it('nothing for tokens it was sent, or for a program', () => {
    expect(w({ balance: 9_000_000, gotTransfer: true })).toBe(1_000_000)
    expect(w({ balance: 9_000_000, bought: 0, gotTransfer: true })).toBe(0)
    expect(weightOf(holder('W1'), rulesFor(), 1e9, now)).toBe(0)
    expect(weightOf(undefined, rulesFor(), 1e9, now)).toBe(0)
  })
  it('nothing for a bag borrowed by a wallet that sold its own', () => {
    expect(w({ sold: true, gone: 1_000_000, gotTransfer: true })).toBe(0)
    expect(w({ balance: 9_000_000, sold: true, gone: 1_000_000, gotTransfer: true })).toBe(0)
    expect(w({ balance: 9_000_000, movedOut: true, gone: 400_000, gotTransfer: true })).toBe(600_000)
    // What it still has of its own counts, and a holder folded before `gone` was kept waits for its next trade.
    expect(w({ balance: 700_000, sold: true, gone: 300_000 })).toBe(700_000)
    expect(w({ balance: 700_000, sold: true })).toBe(0)
  })
  it('all of it after tidying up the wallet’s own accounts, and nothing under the smallest bag that is paid', () => {
    expect(w({ movedOut: true, gone: 0 })).toBe(1_000_000)
    expect(w({ balance: 999, bought: 999 })).toBe(0)
    expect(w({ balance: 1_000, bought: 1_000 })).toBe(1_000)
  })
  it('never more than 1% of the supply', () => {
    expect(w({ balance: 80_000_000, bought: 80_000_000 })).toBe(10_000_000)
  })
})

describe('whose votes decide', () => {
  const [a, b, team] = [newWallet(), newWallet(), newWallet()]
  const input = (store: LiveStore, practice: boolean) => ({ rules: rulesFor(), practice, supply: 1e9, now: START, exclude: new Set([team]), holders: () => store.holders() })
  const at = (store: LiveStore, now: number) => ({ ...input(store, false), now })
  /** The tick's share of the vote for some minutes, with the chain saying what each wallet holds then. */
  const watch = async (store: LiveStore, from: number, minutes: number, held: (wallet: string, now: number) => number | null, secret = 's') => {
    const chain = new FakeChain()
    const asked = vi.spyOn(chain, 'tokenBalances')
    for (let now = from; now < from + minutes * MIN; now += MIN) {
      asked.mockImplementation(async wallets => new Map(wallets.flatMap(w => (held(w, now) == null ? [] : [[w, { amount: held(w, now)!, accounts: [], slot: 100 }] as const]))))
      await checkVoters(store, chain, await votersNow(store, at(store, now)), { now, by: Number.POSITIVE_INFINITY, secret })
    }
    return asked.mock.calls.map(c => c[0].length)
  }
  const open = async () => (await testStores())[0].open()
  const HOUR = COUNT_EVERY_MS

  it('holders on our coin, by what they hold when it is counted; visitors apart; the team never', async () => {
    const store = await open()
    await store.saveHolders([holder(a, { balance: 3_000_000, bought: 3_000_000 }), holder(b), holder(team, { balance: 9e6, bought: 9e6 })])
    for (const key of [a, b, team, newWallet()]) await store.castVote({ kind: 'holder', key, ballot: { ...NOW, winners: key === a ? 5 : 1 }, at: START - HOUR })
    for (const key of ['x', 'y', 'z']) await store.castVote({ kind: 'crowd', key, ballot: { ...NOW, winners: 10 }, at: 1, from: 'ip' })
    await watch(store, START - HOUR, 60, () => 1e9)
    const s = await standings(store, at(store, START))
    expect(s.deciding).toMatchObject({ voters: 2, weight: 4_000_000, answers: { winners: { 5: 3_000_000, 1: 1_000_000 } } })
    expect(s.quorum).toEqual({ voters: 5, weight: 10_000_000 })
    expect(s.crowd).toMatchObject({ voters: 3, answers: { winners: { 10: 3 } } })
    // Selling takes the weight along.
    await store.saveHolders([holder(a, { balance: 0, bought: 3_000_000, sold: true, gone: 3_000_000, slot: 2 })])
    expect((await standings(store, at(store, START))).deciding).toMatchObject({ voters: 1, weight: 1_000_000 })
  })

  it('tokens borrowed for the count, or passed from wallet to wallet, weigh nothing', async () => {
    for (let n = 0; n < 40; n++) {
      const store = await open()
      const gang = Array.from({ length: 5 }, newWallet)
      // By the ledger all five bought theirs and still have them: a plain transfer out never shows there.
      await store.saveHolders(gang.map(w => holder(w, { balance: 1e7, bought: 1e7 })))
      for (const key of gang) await store.castVote({ kind: 'holder', key, ballot: { ...NOW, winners: 1 }, at: START - 2 * HOUR })
      // The bag is there around every count, and in turn for three minutes in each wallet otherwise.
      await watch(store, START - 2 * HOUR, 121, (w, now) => (now % HOUR >= HOUR - 2 * MIN || now % HOUR < 2 * MIN || Math.floor(now / 3 / MIN) % 5 === gang.indexOf(w) ? 1e7 : 0), `secret ${n}`)
      const s = await standings(store, at(store, START + MIN))
      expect(reached(s.deciding, s.quorum)).toBe(false)
    }
  })

  it('a first vote counts after half an hour, and changing it later doesn’t start that again', async () => {
    const store = await open()
    await store.saveHolders([holder(a)])
    const cast = (time: number, winners: 1 | 5) => store.castVote({ kind: 'holder', key: a, ballot: { ...NOW, winners }, at: time })
    await cast(START - 20 * MIN, 5)
    await watch(store, START - 20 * MIN, 20, () => 1e6)
    expect((await standings(store, at(store, START))).deciding.voters).toBe(0)
    await watch(store, START, 15, () => 1e6)
    await cast(START + 14 * MIN, 1)
    expect((await standings(store, at(store, START + 15 * MIN))).deciding).toMatchObject({ voters: 1, weight: 1e6, answers: { winners: { 1: 1e6 } } })
  })

  it('a voter that can’t be read is left out and holds nobody up; most of them unread, and nothing is decided', async () => {
    const store = await open()
    const many = Array.from({ length: 30 }, newWallet)
    await store.saveHolders(many.map(w => holder(w)))
    for (const key of many) await store.castVote({ kind: 'holder', key, ballot: { ...NOW, winners: 5 }, at: START - HOUR })
    const reads = await watch(store, START - HOUR, 60, w => (w === many[0] ? null : 1e6))
    const s = await standings(store, at(store, START))
    expect(s.deciding).toMatchObject({ voters: 29, weight: 29e6 })
    expect(reached(s.deciding, s.quorum)).toBe(true)
    // Four checks an hour each, and once a minute at most for the one that never answers.
    expect(reads.reduce((x, y) => x + y, 0)).toBeLessThanOrEqual(29 * 4 + 60)

    await watch(store, START, 60, w => (many.indexOf(w) < 20 ? null : 1e6))
    const dark = await standings(store, at(store, START + HOUR))
    expect(dark.deciding.voters).toBe(10)
    expect(reached(dark.deciding, dark.quorum)).toBe(false)
  })

  it('checks a thousand voters without a rush, in every quarter hour', async () => {
    const store = await open()
    const many = Array.from({ length: 1_000 }, newWallet)
    await store.saveHolders(many.map(w => holder(w)))
    for (const key of many) await store.castVote({ kind: 'holder', key, ballot: NOW, at: START - HOUR })
    const chain = new FakeChain()
    const asked = vi.spyOn(chain, 'tokenBalances')
    for (let m = 0; m < 15; m++) {
      const read = await checkVoters(store, chain, await votersNow(store, at(store, START + m * MIN)), { now: START + m * MIN, by: Number.POSITIVE_INFINITY, secret: 's' })
      expect(read).toBeLessThan(120)
    }
    expect(asked.mock.calls.flatMap(c => c[0])).toHaveLength(1_000)
    expect(new Set(asked.mock.calls.flatMap(c => c[0])).size).toBe(1_000)
    // Out of time: nobody is read, and the next minute goes on with them.
    expect(await checkVoters(store, chain, await votersNow(store, at(store, START + 29 * MIN)), { now: START + 29 * MIN, by: Date.now() - 1, secret: 's' })).toBe(0)
  })

  it('visitors in a practice run, where holders of ours don’t exist', async () => {
    const [memory] = await testStores()
    const store = await memory.open()
    await store.castVote({ kind: 'crowd', key: 'x', ballot: { ...NOW, winners: 10 }, at: 1, from: 'ip' })
    expect(await standings(store, input(store, true))).toMatchObject({ deciding: { voters: 1, weight: 1 }, quorum: { voters: 1, weight: 1 }, crowd: null })
  })
})

describe('a signed vote', () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const wallet = bs58.encode(publicKey.export({ format: 'der', type: 'spki' }).subarray(-32))
  const v = { ballot: NOW, wallet, at: START, mint: 'MINT', ticker: 'WICK' }
  const signature = bs58.encode(sign(null, Buffer.from(voteMessage(v)), privateKey))
  it('counts only as exactly what was signed, by that wallet, for a few minutes', () => {
    expect(signedBy({ ...v, signature }, START + 1_000)).toBe(true)
    expect(signedBy({ ...v, signature }, START + SIGNED_FOR_MS + 1)).toBe(false)
    expect(signedBy({ ...v, signature }, START - 2 * MIN)).toBe(false)
    expect(signedBy({ ...v, signature, ballot: { ...NOW, winners: 1 } }, START)).toBe(false)
    expect(signedBy({ ...v, signature, at: START + 1 }, START)).toBe(false)
    expect(signedBy({ ...v, signature, mint: 'OTHER' }, START)).toBe(false)
    expect(signedBy({ ...v, signature, wallet: newWallet() }, START)).toBe(false)
    for (const bad of ['', '!!', bs58.encode(new Uint8Array(64)), bs58.encode(new Uint8Array(3))]) expect(signedBy({ ...v, signature: bad }, START)).toBe(false)
    expect(signedBy({ ...v, signature, at: Number.NaN }, START)).toBe(false)
  })
  it('refuses made-up signatures for the eight addresses that have no key', () => {
    // Points so small that a signature can be guessed: Node's own check takes about one in eight of these.
    const keyless = [
      '4uQeVj5tqViQh7yWWGStvkEG1Zmhx6uasJtWCJziofM', 'Gx9dDNxzpALCowVuZb7pBceBLJugLA8sPa6TJDXrpfeW', '11111111111111111111111111111111', '11111111111111111111111111111113D',
      '3ctC68zTqpRDQShoondiQKDHwZDAUjRyxiPNdg8cD6Pe', '3ctC68zTqpRDQShoondiQKDHwZDAUjRyxiPNdg8cD6Rr', 'EQAqmjhcsBQhpBv5GJkYgEB7emGHZNoo1j1yAjiFLNvD', 'EQAqmjhcsBQhpBv5GJkYgEB7emGHZNoo1j1yAjiFLNxR',
    ]
    for (const wallet of keyless) {
      for (const guess of keyless) {
        const forged = bs58.encode(Buffer.concat([bs58.decode(guess), Buffer.alloc(32)]))
        for (let k = 0; k < 10; k++) expect(signedBy({ ...v, wallet, at: START - k, signature: forged }, START)).toBe(false)
      }
    }
  })
})

it('an internet address is only ever kept scrambled, and an IPv6 home counts as one', () => {
  const s = (ip: string, secret = 'k') => scramble(ip, secret)
  expect(s('203.0.113.7')).not.toContain('203')
  expect(s('203.0.113.7')).toBe(s('::ffff:203.0.113.7'))
  expect(s('203.0.113.7')).not.toBe(s('203.0.113.8'))
  expect(s('203.0.113.7')).not.toBe(s('203.0.113.7', 'other'))
  expect(s('2001:db8:1:2::9')).toBe(s('2001:0db8:0001:0002:aaaa:bbbb:cccc:dddd'))
  expect(s('2001:db8:1:2::9')).not.toBe(s('2001:db8:1:3::9'))
  expect(s('::1')).toBe(s('0:0:0:0:0:0:0:1'))
})

it('rules without a vote are the listing’s own', () => {
  expect(rulesNow(RULES, {})).toBe(RULES)
})
