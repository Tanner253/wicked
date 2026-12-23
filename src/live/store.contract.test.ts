import { afterAll, describe, expect, it } from 'vitest'
import { splitPot } from '@/engine/payout'
import type { StoredHolder } from './fold'
import type { LedgerEvent } from './parse'
import type { LiveStore, RoundDoc } from './store'
import { testStores } from './testing'

/**
 * What settlement relies on from a store, checked against the in-memory store
 * always and against MongoDB when TEST_MONGODB_URI is set.
 */

const START = 1_800_000_000_000

const event = (id: string, wallet: string, kind: LedgerEvent['kind'], at: number, slot: number): LedgerEvent => ({
  id,
  sig: id.split(':')[0],
  slot,
  ix: 0,
  at,
  wallet,
  kind,
  tokens: 100,
  sol: kind === 'buy' || kind === 'sell' ? 1 : 0,
  venue: kind === 'buy' || kind === 'sell' ? 'curve' : null,
  pre: null,
  post: null,
})

const holder = (wallet: string, slot: number, n: number, balance: number): StoredHolder => ({
  wallet,
  balance,
  bought: balance,
  spent: 1,
  firstBuyAt: START,
  sold: false,
  movedOut: false,
  gotTransfer: false,
  lastWinRound: null,
  recent: [{ at: START, tokens: balance, sol: 1, cap: 0.5 / balance }],
  capCutSol: 0.25,
  paidSol: 0,
  buys: [],
  slot,
  n,
})

const round = (n: number, lockId = 'a'): RoundDoc => ({
  round: n,
  status: 'settling',
  endsAt: START + n * 900_000,
  at: 0,
  lockId,
  lockedAt: 0,
  attempts: 1,
  potBefore: 0,
  price: 0,
  split: splitPot(0, 0),
  winners: [],
  tx: null,
  error: null,
})

function contract(name: string, open: () => Promise<LiveStore>) {
  describe(`${name} store contract`, () => {
    it('creates meta once and applies guarded updates at most once', async () => {
      const s = await open()
      expect((await s.meta(START)).start).toBe(START)
      expect((await s.meta(START + 5)).start).toBe(START)
      expect(await s.applyMeta({ accountedBelow: 1 }, { potSol: -1 }, { lastAccountedRound: 1 })).toBe(true)
      expect(await s.applyMeta({ accountedBelow: 1 }, { potSol: -1 }, { lastAccountedRound: 1 })).toBe(false)
      expect((await s.meta(START)).potSol).toBe(-1)

      const claim = { sig: 'c1', raw: 'r', lastValidBlockHeight: 1, sentAt: 1 }
      expect(await s.applyMeta({ noClaim: true }, {}, { claim })).toBe(true)
      expect(await s.applyMeta({ noClaim: true }, {}, { claim: { ...claim, sig: 'c2' } })).toBe(false)
      expect(await s.applyMeta({ claimSig: 'c2' }, { potSol: 5 }, { claim: null })).toBe(false)
      expect(await s.applyMeta({ claimSig: 'c1' }, { potSol: 5 }, { claim: null, claimedSigs: ['c1', 'c0'] })).toBe(true)
      expect(await s.applyMeta({ noClaim: true, notClaimed: 'c0' }, {}, { claim })).toBe(false)
      expect(await s.applyMeta({ noClaim: true, notClaimed: 'c3' }, {}, {})).toBe(true)
      expect(await s.meta(START)).toMatchObject({ potSol: 4, claim: null })
      expect(await s.applyMeta({ syncedBefore: 100 }, {}, { lastSyncAt: 100 })).toBe(true)
      expect(await s.applyMeta({ syncedBefore: 100 }, {}, { lastSyncAt: 100 })).toBe(false)

      // A buyback starts only while none is pending and what it spends is still there.
      await s.incMeta({ burnOwedSol: 0.25, unburnedTokens: 10 })
      const burn = { sig: 'b1', raw: 'r', lastValidBlockHeight: 1, sentAt: 1, stage: 'buy' as const, sol: 0.25, tokens: 0 }
      expect(await s.applyMeta({ noBurn: true, burnOwedAtLeast: 0.26 }, {}, { burn })).toBe(false)
      expect(await s.applyMeta({ noBurn: true, unburnedAtLeast: 11 }, {}, { burn })).toBe(false)
      expect(await s.applyMeta({ noBurn: true, burnOwedAtLeast: 0.25, unburnedAtLeast: 10 }, {}, { burn })).toBe(true)
      expect(await s.applyMeta({ noBurn: true, burnOwedAtLeast: 0.25 }, {}, { burn: { ...burn, sig: 'b2' } })).toBe(false)
      expect((await s.meta(START)).burn?.sig).toBe('b1')
    })

    it('moves the fee cursor only from where the caller found it, and keeps how far accounts were checked', async () => {
      const s = await open()
      await s.meta(START)
      const at = (cursor: string | null, before: string | null = null) => ({ feeWalk: { cursor, before } })
      expect(await s.applyMeta(at('x'), { potSol: 1 }, { feeCursor: 'y' })).toBe(false)
      expect(await s.applyMeta(at(null), {}, { feeCursor: '' })).toBe(true)
      expect(await s.applyMeta(at(null), {}, { feeCursor: 'z' })).toBe(false)
      expect(await s.applyMeta(at('', 'p'), { potSol: 1 })).toBe(false)
      expect(await s.applyMeta(at(''), { potSol: 1 }, { feeBefore: 'p' })).toBe(true)
      expect(await s.applyMeta(at(''), { potSol: 1 }, { feeBefore: 'q' })).toBe(false)
      expect(await s.applyMeta(at('', 'p'), {}, { feeCursor: 'a', feeCursorSlot: 5, feeBefore: null })).toBe(true)
      expect(await s.meta(START)).toMatchObject({ potSol: 1, feeCursor: 'a', feeCursorSlot: 5, feeBefore: null })
      await s.noteIngested(500, 9)
      await s.noteIngested(400, 7)
      expect(await s.meta(START)).toMatchObject({ ingestedUntil: 500, ingestedSlot: 9 })
      const mark = (top: string, gaps: { before: string; until: string | null; untilSlot: number }[] = []) => ({ top, topSlot: 5, gaps, doneSlot: 6 })
      expect(await s.auditMarks(['A'])).toEqual(new Map())
      await s.setAuditMarks(new Map())
      await s.setAuditMarks(new Map([['A', mark('s1')]]))
      await s.setAuditMarks(new Map([['A', mark('s2', [{ before: 's0', until: null, untilSlot: 0 }])], ['B', mark('s3')]]))
      expect(await s.auditMarks(['A', 'B', 'C'])).toEqual(new Map([['A', mark('s2', [{ before: 's0', until: null, untilSlot: 0 }])], ['B', mark('s3')]]))
      expect(await s.auditMarks([])).toEqual(new Map())
    })

    it('stores each event once and remembers seen signatures', async () => {
      const s = await open()
      await s.meta(START)
      const a = event('s1:0', 'W1', 'buy', START + 1, 10)
      const b = event('s2:0', 'W1', 'sell', START + 2, 11)
      expect(await s.insertEvents([a, a, b])).toHaveLength(2)
      expect(await s.insertEvents([a, event('s3:0', 'W2', 'buy', START + 3, 12)])).toHaveLength(1)
      expect((await s.eventsOf(['W1'])).map(e => e.id).sort()).toEqual(['s1:0', 's2:0'])
      // Two-millisecond slots: s1 alone, then s2 and s3 together, where the later trade wins.
      expect((await s.pricePoints(START, START + 10, 2)).map(p => p.at)).toEqual([START + 1, START + 3])
      expect((await s.pricePoints(START, START + 10, 2))[0].price).toBeCloseTo(0.01)
      expect((await s.lastTradeAt(START + 2))?.id).toBe('s2:0')
      // A dust trade is skipped when a minimum size is asked for.
      await s.insertEvents([{ ...event('s4:0', 'W2', 'buy', START + 4, 13), sol: 0.001 }])
      expect((await s.lastTradeAt(START + 5))?.id).toBe('s4:0')
      expect((await s.lastTradeAt(START + 5, 0.01))?.id).toBe('s3:0')
      expect(await s.lastTradeAt(START, 0.01)).toBeNull()
      await s.markSeen(['s1', 's1', 'x'])
      await s.markSeen(['x'])
      expect([...(await s.knownSignatures(['s1', 's2', 'x']))].sort()).toEqual(['s1', 'x'])
    })

    it('lists trades in a window, lists uncapped buys, and stores caps', async () => {
      const s = await open()
      await s.meta(START)
      await s.insertEvents([
        event('c1:0', 'W1', 'buy', START + 10, 20),
        { ...event('c2:0', 'W2', 'buy', START + 20, 21), sol: 0.001 },
        event('c3:0', 'W1', 'sell', START + 30, 22),
        event('c4:0', 'W2', 'in', START + 40, 23),
        event('c5:0', 'W2', 'buy', START + 50, 24),
      ])
      // 20 ms buckets: 1 SOL for 100 tokens each, except that the dust buy shares a bucket with the sale.
      expect(await s.tradeBuckets(START + 10, START + 50, 20, 0.01)).toEqual([
        { at: START + 10, price: 0.01 },
        { at: START + 30, price: 1.001 / 200 },
        { at: START + 50, price: 0.01 },
      ])
      // Alone in its bucket, the dust buy makes no price; the window cuts the bucket it ends in.
      expect(await s.tradeBuckets(START + 11, START + 29, 20, 0.01)).toEqual([])
      expect(await s.tradeBuckets(START + 11, START + 30, 20, 0.01)).toEqual([{ at: START + 30, price: 1.001 / 200 }])
      expect(await s.tradeBuckets(START, START + 50, 20, 1.5)).toEqual([])
      // Buys and sells only, newest first.
      expect((await s.recentTrades(10)).map(e => e.id)).toEqual(['c5:0', 'c3:0', 'c2:0', 'c1:0'])
      expect((await s.recentTrades(2)).map(e => e.id)).toEqual(['c5:0', 'c3:0'])
      expect((await s.uncappedBuys(START + 40, 10)).map(e => e.id)).toEqual(['c1:0', 'c2:0'])
      expect((await s.uncappedBuys(START + 60, 2)).map(e => e.id)).toEqual(['c1:0', 'c2:0'])
      await s.setCaps([{ id: 'c1:0', cap: 0.005 }])
      expect((await s.uncappedBuys(START + 60, 10)).map(e => e.id)).toEqual(['c2:0', 'c5:0'])
      expect((await s.eventsOf(['W1'])).find(e => e.id === 'c1:0')?.cap).toBe(0.005)
    })

    it('sums trades up into candles that keep the top and the bottom', async () => {
      const s = await open()
      await s.meta(START)
      expect(await s.firstTradeAt()).toBeNull()
      const at = (id: string, ms: number, sol: number, tokens = 100, kind: LedgerEvent['kind'] = 'buy') => ({ ...event(id, 'W1', kind, START + ms, ms), sol, tokens })
      await s.insertEvents([
        at('k0:0', 1, 0, 50, 'in'),
        at('k1:0', 5, 1),
        at('k2:0', 15, 5),
        at('k3:0', 25, 0.5, 100, 'sell'),
        // Two trades of one slot make one price between them.
        at('k4:0', 35, 2),
        at('k5:0', 36, 4),
        // Alone in its slot, dust makes no price, however high.
        at('k6:0', 45, 0.001, 0.0001),
        at('k7:0', 125, 1.5),
      ])
      expect(await s.firstTradeAt()).toBe(START + 5)
      expect(await s.candles(START, START + 200, 10, 100, 0.01)).toEqual([
        { at: START + 36, price: 0.03, high: { at: START + 15, price: 0.05 }, low: { at: START + 25, price: 0.005 } },
        { at: START + 125, price: 0.015, high: { at: START + 125, price: 0.015 }, low: { at: START + 125, price: 0.015 } },
      ])
      expect(await s.candles(START + 20, START + 40, 10, 100, 0.01)).toMatchObject([{ price: 0.03, high: { price: 0.03 }, low: { price: 0.005 } }])
      expect(await s.candles(START + 126, START + 200, 10, 100, 0.01)).toEqual([])
    })

    it('only ever raises how far the ledger is known to reach', async () => {
      const s = await open()
      expect((await s.meta(START)).ingestedUntil).toBe(0)
      await s.noteIngested(START + 5_000)
      await s.noteIngested(START + 1_000)
      expect((await s.meta(START)).ingestedUntil).toBe(START + 5_000)
    })

    it('keeps the holder folded from the most events, and its wins', async () => {
      const s = await open()
      await s.meta(START)
      await s.saveHolders([holder('W1', 10, 2, 500)])
      await s.recordWins([{ wallet: 'W1', sol: 0.2 }], 3)
      await s.saveHolders([holder('W1', 9, 5, 1)])
      await s.saveHolders([holder('W1', 10, 1, 2)])
      expect((await s.holders()).find(h => h.wallet === 'W1')).toMatchObject({ balance: 500, lastWinRound: 3 })
      await s.saveHolders([holder('W1', 11, 3, 700), holder('W2', 1, 1, 50)])
      expect((await s.holders()).find(h => h.wallet === 'W1')).toMatchObject({
        balance: 700,
        lastWinRound: 3,
        paidSol: 0.2,
        recent: [{ at: START, tokens: 700, sol: 1, cap: 0.5 / 700 }],
        capCutSol: 0.25,
      })
      // A retried confirmation of round 3, or an older round, adds nothing; a later win adds up.
      await s.recordWins([{ wallet: 'W1', sol: 0.2 }], 3)
      await s.recordWins([{ wallet: 'W1', sol: 0.5 }], 2)
      expect((await s.holders()).find(h => h.wallet === 'W1')).toMatchObject({ lastWinRound: 3, paidSol: 0.2 })
      await s.recordWins([{ wallet: 'W1', sol: 0.1 }], 5)
      const w1 = (await s.holders()).find(h => h.wallet === 'W1')!
      expect(w1.lastWinRound).toBe(5)
      expect(w1.paidSol).toBeCloseTo(0.3, 12)
      expect(await s.holderCount()).toBe(2)

      const pause = () => new Promise(r => setTimeout(r, 5))
      await pause()
      const since = Date.now()
      await pause()
      await s.saveHolders([holder('W3', 1, 1, 10)])
      await s.recordWins([{ wallet: 'W2', sol: 0.05 }], 4)
      const changed = await s.holdersChangedSince(since)
      expect(changed.map(h => h.wallet).sort()).toEqual(['W2', 'W3'])
      expect(changed.find(h => h.wallet === 'W2')).toMatchObject({ lastWinRound: 4, paidSol: 0.05, balance: 50 })
      expect(Object.keys(changed[0]).sort()).toEqual(Object.keys(holder('X', 1, 1, 1)).sort())
    })

    it('locks a round once and updates it only under its guard', async () => {
      const s = await open()
      await s.meta(START)
      expect(await s.insertRound(round(1))).toBe(true)
      expect(await s.insertRound(round(1, 'b'))).toBe(false)
      expect(await s.updateRound(1, { attempts: 2 }, { status: ['settling'], lockId: 'b' })).toBe(false)
      expect(await s.updateRound(1, { status: 'sending' }, { status: ['settling'], lockId: 'a' })).toBe(true)
      expect(await s.updateRound(1, { status: 'paid' }, { status: ['settling'] })).toBe(false)
      expect(await s.updateRound(1, { status: 'paid' }, { status: ['sending'] })).toBe(true)
      await s.insertRound(round(2))
      expect((await s.rounds(5)).map(r => [r.round, r.status])).toEqual([
        [2, 'settling'],
        [1, 'paid'],
      ])
      await s.insertRound({ ...round(3), status: 'rollover' })
      await s.insertRound({ ...round(4), status: 'paid' })
      expect((await s.paidRounds(5)).map(r => r.round)).toEqual([4, 1])
      expect((await s.paidRounds(1)).map(r => r.round)).toEqual([4])
      const won = (wallet: string) => ({ wallet, place: 1, sol: 0.1, tokens: 0, drawdownPct: -20 })
      await s.insertRound({ ...round(5), status: 'paid', winners: [won('A'), won('B')] })
      await s.insertRound({ ...round(6), status: 'failed', winners: [won('A')] })
      await s.insertRound({ ...round(7), status: 'paid', winners: [won('A')] })
      expect((await s.roundsPaying('A', 5)).map(r => r.round)).toEqual([7, 5])
      expect((await s.roundsPaying('A', 1)).map(r => r.round)).toEqual([7])
      expect((await s.roundsPaying('B', 5)).map(r => r.round)).toEqual([5])
      expect(await s.roundsPaying('C', 5)).toEqual([])
    })

    it('keeps one record of each burn, the latest first', async () => {
      const s = await open()
      await s.meta(START)
      const burn = (sig: string, at: number) => ({ sig, buy: { sig: `buy ${sig}`, sol: 0.2 }, tokens: 1_000, at })
      expect(await s.burns(5)).toEqual([])
      await Promise.all([s.saveBurn(burn('a', 1)), s.saveBurn(burn('a', 1)), s.saveBurn(burn('b', 3)), s.saveBurn({ ...burn('c', 2), buy: null })])
      // Noted again later, by a run that found it still pending.
      await s.saveBurn(burn('a', 9))
      expect(await s.burns(5)).toEqual([burn('b', 3), { ...burn('c', 2), buy: null }, burn('a', 1)])
      expect((await s.burns(1)).map(b => b.sig)).toEqual(['b'])
    })

    it('lets only the holder of a round’s current transaction move it on', async () => {
      const s = await open()
      await s.meta(START)
      const tx = { sig: 'new', raw: 'r', lastValidBlockHeight: 1, sentAt: 1 }
      await s.insertRound({ ...round(1), status: 'sending', tx })
      expect(await s.updateRound(1, { status: 'settling', tx: null }, { status: ['sending'], txSig: 'old' })).toBe(false)
      expect((await s.round(1))!.tx!.sig).toBe('new')
      expect(await s.updateRound(1, { status: 'paid' }, { status: ['sending'], txSig: 'new' })).toBe(true)
    })

    it('keeps one vote for each voter, the latest, and adds visitors up by ballot', async () => {
      const s = await open()
      await s.meta(START)
      const ballot = { winners: 5, split: 'even', roundMinutes: 30, minPot: 0.25 } as const
      expect(await s.castVote({ kind: 'holder', key: 'W1', ballot, at: 10, signature: 'sig' })).toBe('ok')
      expect(await s.castVote({ kind: 'holder', key: 'W1', ballot: { ...ballot, winners: 1 }, at: 20 })).toBe('ok')
      expect(await s.castVote({ kind: 'holder', key: 'W1', ballot, at: 20 })).toBe('older')
      expect(await s.castVote({ kind: 'holder', key: 'W1', ballot, at: 15 })).toBe('older')
      expect((await s.holderVotes()).map(v => [v.key, v.ballot.winners, v.at])).toEqual([['W1', 1, 20]])
      for (const [key, winners, from] of [['a', 5, 'ip1'], ['b', 5, 'ip1'], ['c', 10, 'ip2']] as const) await s.castVote({ kind: 'crowd', key, ballot: { ...ballot, winners }, at: 1, from })
      expect((await s.crowdVotes()).sort((x, y) => y.count - x.count)).toEqual([
        { ballot, count: 2 },
        { ballot: { ...ballot, winners: 10 }, count: 1 },
      ])
      // What the chain says a voter holds is kept with its vote, newest first, through a change of the vote.
      for (let n = 1; n <= 6; n++) await s.addChecks(new Map([['W1', n], ['W9', 3]]), n * 100)
      await s.addChecks(new Map(), 700)
      expect(await s.castVote({ kind: 'holder', key: 'W1', ballot, at: 30 })).toBe('ok')
      const [kept, ...rest] = await s.holderVotes()
      expect(rest).toEqual([])
      expect(kept).toMatchObject({ key: 'W1', at: 30, since: 10, ballot })
      expect(kept.checks).toEqual([6, 5, 4, 3, 2].map(n => ({ at: n * 100, held: n })))
    })

    it('has three places for visitors from one address, however many votes come at once', async () => {
      const s = await open()
      await s.meta(START)
      const ballot = { winners: 5, split: 'even', roundMinutes: 30, minPot: 0.25 } as const
      const count = async () => (await s.crowdVotes()).reduce((n, v) => n + v.count, 0)
      const cast = (key: string, at: number, from = 'ip', winners: 5 | 10 = 5) => s.castVote({ kind: 'crowd', key, ballot: { ...ballot, winners }, at, from })
      const all = await Promise.all(Array.from({ length: 60 }, (_, i) => cast(`b${i}`, 10_000)))
      expect(all.filter(x => x === 'ok')).toHaveLength(3)
      expect(all.filter(x => x === 'full')).toHaveLength(57)
      expect(await count()).toBe(3)
      // Somebody who has a place changes their vote in it, from anywhere, but not twice in a moment.
      const mine = `b${all.indexOf('ok')}`
      expect(await cast(mine, 11_000, 'ip', 10)).toBe('soon')
      expect(await cast(mine, 13_000, 'elsewhere', 10)).toBe('ok')
      expect(await cast('new', 13_000)).toBe('full')
      expect(await cast('new', 13_000, 'elsewhere')).toBe('ok')
      expect((await s.crowdVotes()).sort((x, y) => y.count - x.count).map(v => [v.ballot.winners, v.count])).toEqual([[5, 3], [10, 1]])
    })

    it('can be looked into without starting the coin’s books', async () => {
      const s = await open()
      expect(await s.peekMeta()).toBeNull()
      expect(await s.peekMeta()).toBeNull()
      const meta = await s.meta(START, 15)
      expect(await s.peekMeta()).toEqual(meta)
    })

    it('counts votes for an hour once, and switches only the result it read', async () => {
      const s = await open()
      await s.meta(START)
      const voteNext = { ballot: { winners: 5, split: 'even', roundMinutes: 30, minPot: 0.25 } as const, fromRound: 2, decidedAt: 77 }
      expect(await s.applyMeta({ voteCountedBefore: 100 }, {}, { voteCountedAt: 100, voteNext })).toBe(true)
      expect(await s.applyMeta({ voteCountedBefore: 100 }, {}, { voteCountedAt: 100, voteNext: null })).toBe(false)
      expect(await s.applyMeta({ voteNextAt: 76 }, {}, { voteNext: null })).toBe(false)
      expect(await s.applyMeta({ voteNextAt: 77, settledBelow: 0 }, {}, { voteNext: null })).toBe(false)
      expect(await s.applyMeta({ voteNextAt: 77, settledBelow: 1 }, {}, { voteNext: null })).toBe(true)
      expect(await s.applyMeta({ voteNextAt: 77 }, {}, { voteNext: null })).toBe(false)
    })

    it('keeps receipts by fingerprint, and claims each alert once until released', async () => {
      const s = await open()
      await s.saveReceipt(3, 'aaa', '{"a":1}')
      await s.saveReceipt(3, 'aaa', '{"a":1}')
      await s.saveReceipt(3, 'bbb', '{"b":1}')
      expect(await s.receipt(3, 'aaa')).toBe('{"a":1}')
      expect(await s.receipt(3, 'bbb')).toBe('{"b":1}')
      expect(await s.receipt(4, 'aaa')).toBeNull()
      expect(await s.claimAlert('tick:1')).toBe(true)
      expect(await s.claimAlert('tick:1')).toBe(false)
      await s.releaseAlert('tick:1')
      expect(await s.claimAlert('tick:1')).toBe(true)
    })
  })
}

for (const { name, open, close } of await testStores()) {
  contract(name, open)
  afterAll(close)
}
