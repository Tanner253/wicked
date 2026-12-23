import { createHash } from 'node:crypto'
import { MongoBulkWriteError, MongoClient, MongoServerError, type Collection, type Db, type Document } from 'mongodb'
import type { AuditMark } from './audit'
import type { StoredHolder } from './fold'
import type { LedgerEvent } from './parse'
import type { Ballot } from '@/engine/ballot'
import { emptyMeta, CHECKS_KEPT, PER_ADDRESS, VOTE_AGAIN_MS, type Candle, type Cast, type LiveMeta, type LiveStore, type PricePoint, type MetaGuard, type NumericMeta, type RoundDoc, type RoundGuard, type VoteDoc, type BurnDoc } from './store'

/**
 * Live mode's MongoDB store. Its own `v2_` collections, so it can share a
 * database with the old app without touching that app's data. Every document
 * carries the mint and every id starts with it.
 */

const DUPLICATE = 11000
/** A mark only saves fetching a transaction twice. By then the walkers are long past it. */
const SEEN_FOR_S = 6 * 3_600
const g = globalThis as unknown as { __tbMongo?: Promise<MongoClient> }

function client(uri: string): Promise<MongoClient> {
  // One client per server instance, reused across requests.
  g.__tbMongo ??= new MongoClient(uri, { maxPoolSize: 10, serverSelectionTimeoutMS: 8_000 }).connect().catch(err => {
    g.__tbMongo = undefined
    throw err
  })
  return g.__tbMongo
}
/** Shared with the listings' own store (listings-mongo.ts). */
export const mongoClient = client

type Doc<T> = T & { _id: string; mint: string }

const toStoredHolder = (d: Document): StoredHolder => {
  const { _id, mint, updatedAt, ...h } = d
  void _id
  void mint
  void updatedAt
  return h as StoredHolder
}

const strip = <T extends Document>(d: T | null): Omit<T, '_id' | 'mint'> | null => {
  if (!d) return null
  const { _id, mint, ...rest } = d
  void _id
  void mint
  return rest
}

let indexed: Promise<unknown> | null = null

export class MongoStore implements LiveStore {
  private constructor(
    private readonly mint: string,
    private readonly db: Db,
    /** What this coin's marks in v2_seen start with. */
    private readonly seenPrefix: string,
  ) {}

  static async open(uri: string, dbName: string | undefined, mint: string, { listing = false } = {}): Promise<MongoStore> {
    const db = (await client(uri)).db(dbName)
    // Anybody can have a coin listed, and can make one whose address starts with the same eight characters as another.
    // Sharing marks, it could hide a sale from that coin's ledger. A listing's marks start with a hash, which can't be matched.
    const store = new MongoStore(mint, db, listing ? createHash('sha256').update(mint).digest('base64url').slice(0, 16) : mint.slice(0, 8))
    indexed ??= store.ensureIndexes().catch(() => (indexed = null))
    await indexed
    return store
  }

  /** Only looks at the coin's meta, if it has one: no indexes, nothing created. Pages are built with this. */
  static async peek(uri: string, dbName: string | undefined, mint: string): Promise<LiveMeta | null> {
    return new MongoStore(mint, (await client(uri)).db(dbName), mint.slice(0, 8)).peekMeta()
  }

  private get eventsCol(): Collection<Doc<LedgerEvent>> {
    return this.db.collection('v2_events')
  }
  private get holdersCol(): Collection<Doc<StoredHolder>> {
    return this.db.collection('v2_holders')
  }
  private get roundsCol(): Collection<Doc<RoundDoc>> {
    return this.db.collection('v2_rounds')
  }
  private get metaCol(): Collection<Doc<LiveMeta>> {
    return this.db.collection('v2_meta')
  }

  private ensureIndexes() {
    return Promise.all([
      this.eventsCol.createIndex({ mint: 1, wallet: 1 }),
      this.eventsCol.createIndex({ mint: 1, slot: -1, ix: -1 }),
      // slot and ix included, so the newest trades come straight off the index instead of sorting every trade the coin ever had.
      this.eventsCol.createIndex({ mint: 1, kind: 1, at: -1, slot: -1, ix: -1 }),
      this.eventsCol.createIndex({ mint: 1, sig: 1 }),
      this.eventsCol.createIndex({ mint: 1, kind: 1, cap: 1, at: 1 }),
      this.holdersCol.createIndex({ mint: 1, balance: -1 }),
      this.holdersCol.createIndex({ mint: 1, updatedAt: 1 }),
      this.roundsCol.createIndex({ mint: 1, round: -1 }),
      this.votesCol.createIndex({ mint: 1, kind: 1, key: 1 }),
      this.burnsCol.createIndex({ mint: 1, at: -1 }),
      this.seenCol.createIndex({ at: 1 }, { expireAfterSeconds: SEEN_FOR_S }),
    ])
  }

  private id = (key: string | number) => `${this.mint}:${key}`

  async meta(start: number, roundMinutes?: number): Promise<LiveMeta> {
    const upsert = () =>
      this.metaCol.findOneAndUpdate({ _id: this.mint }, { $setOnInsert: { ...emptyMeta(start, roundMinutes), mint: this.mint } }, { upsert: true, returnDocument: 'after' })
    // Two first calls at once: one inserts, the other hits the duplicate and reads it.
    const doc = await upsert().catch(err => {
      if (err instanceof MongoServerError && err.code === DUPLICATE) return upsert()
      throw err
    })
    return strip(doc) as LiveMeta
  }

  async peekMeta(): Promise<LiveMeta | null> {
    const doc = await this.metaCol.findOne({ _id: this.mint })
    return doc && (strip(doc) as LiveMeta)
  }

  async setMeta(patch: Partial<LiveMeta>) {
    await this.metaCol.updateOne({ _id: this.mint }, { $set: patch })
  }

  async incMeta(inc: Partial<Record<NumericMeta, number>>) {
    await this.metaCol.updateOne({ _id: this.mint }, { $inc: inc })
  }

  async applyMeta(guard: MetaGuard, inc: Partial<Record<NumericMeta, number>>, set: Partial<LiveMeta> = {}) {
    const filter: Document = { _id: this.mint }
    if (guard.accountedBelow != null) filter.lastAccountedRound = { $lt: guard.accountedBelow }
    if (guard.settledBelow != null) filter.lastSettledRound = { $lt: guard.settledBelow }
    if (guard.claimSig != null) filter['claim.sig'] = guard.claimSig
    if (guard.burnSig != null) filter['burn.sig'] = guard.burnSig
    if (guard.noClaim) filter.claim = null
    if (guard.notClaimed != null) filter.claimedSigs = { $ne: guard.notClaimed }
    if (guard.noBurn) filter.burn = null
    if (guard.noTestPay) filter.testPay = null
    if (guard.testPaySig != null) filter['testPay.tx.sig'] = guard.testPaySig
    if (guard.voteNextAt != null) filter['voteNext.decidedAt'] = guard.voteNextAt
    // Not `$lt`: a coin nobody has counted votes for has no such field yet.
    if (guard.voteCountedBefore != null) filter.voteCountedAt = { $not: { $gte: guard.voteCountedBefore } }
    if (guard.burnOwedAtLeast != null) filter.burnOwedSol = { $gte: guard.burnOwedAtLeast }
    if (guard.unburnedAtLeast != null) filter.unburnedTokens = { $gte: guard.unburnedAtLeast }
    if (guard.syncedBefore != null) filter.lastSyncAt = { $lt: guard.syncedBefore }
    if (guard.feesCheckedBefore != null) filter.pendingFeesAt = { $lt: guard.feesCheckedBefore }
    if (guard.walletCheckedBefore != null) filter.walletCheckedAt = { $lt: guard.walletCheckedBefore }
    if (guard.feeWalk) Object.assign(filter, { feeCursor: guard.feeWalk.cursor, feeBefore: guard.feeWalk.before })
    const update: Document = {}
    if (Object.keys(inc).length) update.$inc = inc
    if (Object.keys(set).length) update.$set = set
    if (Object.keys(update).length === 0) return (await this.metaCol.countDocuments(filter)) === 1
    const res = await this.metaCol.updateOne(filter, update)
    return res.matchedCount === 1
  }

  async insertEvents(events: readonly LedgerEvent[]): Promise<LedgerEvent[]> {
    if (events.length === 0) return []
    const unique = [...new Map(events.map(e => [e.id, e])).values()]
    const known = new Set(
      (await this.eventsCol.find({ _id: { $in: unique.map(e => this.id(e.id)) } }, { projection: { _id: 1 } }).toArray()).map(d => d._id),
    )
    const fresh = unique.filter(e => !known.has(this.id(e.id)))
    if (fresh.length === 0) return []
    try {
      await this.eventsCol.insertMany(fresh.map(e => ({ ...e, _id: this.id(e.id), mint: this.mint })), { ordered: false })
      return fresh
    } catch (err) {
      // Another request stored some of them first: those are not new here.
      if (!(err instanceof MongoBulkWriteError)) throw err
      const errors = Array.isArray(err.writeErrors) ? err.writeErrors : [err.writeErrors]
      if (errors.some(w => w.code !== DUPLICATE)) throw err
      const lost = new Set(errors.map(w => w.index))
      return fresh.filter((_, i) => !lost.has(i))
    }
  }

  /**
   * Every coin's events together, from the collection's own counter: free, and
   * close enough for a limit. Only once that is over `limit` are this coin's
   * own counted, as far as one past it, so listings never use up its limit.
   */
  async eventCount(limit?: number): Promise<number> {
    const all = await this.eventsCol.estimatedDocumentCount()
    return limit == null || all <= limit ? all : this.eventsCol.countDocuments({ mint: this.mint }, { limit: limit + 1 })
  }

  async eventsOf(wallets: readonly string[]): Promise<LedgerEvent[]> {
    const docs = await this.eventsCol.find({ mint: this.mint, wallet: { $in: [...wallets] } }).toArray()
    return docs.map(d => strip(d) as LedgerEvent)
  }

  async recentEvents(limit: number): Promise<LedgerEvent[]> {
    const docs = await this.eventsCol.find({ mint: this.mint }).sort({ slot: -1, ix: -1 }).limit(limit).toArray()
    return docs.map(d => strip(d) as LedgerEvent)
  }

  async pricePoints(from: number, to: number, bucketMs: number): Promise<PricePoint[]> {
    const docs = await this.eventsCol
      .aggregate<{ at: number; sol: number; tokens: number }>([
        { $match: { mint: this.mint, kind: { $in: ['buy', 'sell'] }, at: { $gte: from, $lte: to }, tokens: { $gt: 0 } } },
        { $sort: { at: 1, slot: 1, ix: 1 } },
        { $group: { _id: { $floor: { $divide: ['$at', bucketMs] } }, at: { $last: '$at' }, sol: { $last: '$sol' }, tokens: { $last: '$tokens' } } },
        { $sort: { _id: 1 } },
      ])
      .toArray()
    return docs.map(d => ({ at: d.at, price: d.sol / d.tokens }))
  }

  async recentTrades(limit: number): Promise<LedgerEvent[]> {
    const docs = await this.eventsCol
      .find({ mint: this.mint, kind: { $in: ['buy', 'sell'] }, tokens: { $gt: 0 } })
      .sort({ at: -1, slot: -1, ix: -1 })
      .limit(limit)
      .toArray()
    return docs.map(d => strip(d) as LedgerEvent)
  }

  async lastTradeAt(at: number, minSol?: number): Promise<LedgerEvent | null> {
    const doc = await this.eventsCol
      .find({ mint: this.mint, kind: { $in: ['buy', 'sell'] }, at: { $lte: at }, ...(minSol != null ? { sol: { $gte: minSol } } : {}) })
      .sort({ at: -1, slot: -1, ix: -1 })
      .limit(1)
      .next()
    return strip(doc) as LedgerEvent | null
  }

  async tradeBuckets(from: number, to: number, bucketMs: number, minSol: number): Promise<PricePoint[]> {
    const docs = await this.eventsCol
      .aggregate<{ at: number; sol: number; tokens: number }>([
        { $match: { mint: this.mint, kind: { $in: ['buy', 'sell'] }, at: { $gte: from, $lte: to }, tokens: { $gt: 0 } } },
        { $group: { _id: { $floor: { $divide: ['$at', bucketMs] } }, at: { $max: '$at' }, sol: { $sum: '$sol' }, tokens: { $sum: '$tokens' } } },
        { $match: { sol: { $gte: minSol } } },
        { $sort: { _id: 1 } },
      ])
      .toArray()
    return docs.map(d => ({ at: d.at, price: d.sol / d.tokens }))
  }

  async candles(from: number, to: number, slotMs: number, bucketMs: number, minSol: number): Promise<Candle[]> {
    // Documents compare by their first field first, so the highest one is the highest price, with the time it was reached.
    const point = { price: '$price', at: '$at' }
    return this.eventsCol
      .aggregate<Candle>([
        { $match: { mint: this.mint, kind: { $in: ['buy', 'sell'] }, at: { $gte: from, $lte: to }, tokens: { $gt: 0 } } },
        { $group: { _id: { $floor: { $divide: ['$at', slotMs] } }, at: { $max: '$at' }, sol: { $sum: '$sol' }, tokens: { $sum: '$tokens' } } },
        { $match: { sol: { $gte: minSol } } },
        { $project: { at: 1, price: { $divide: ['$sol', '$tokens'] } } },
        { $sort: { _id: 1 } },
        { $group: { _id: { $floor: { $divide: ['$at', bucketMs] } }, at: { $last: '$at' }, price: { $last: '$price' }, high: { $max: point }, low: { $min: point } } },
        { $sort: { _id: 1 } },
        { $project: { _id: 0 } },
      ])
      .toArray()
  }

  async firstTradeAt(): Promise<number | null> {
    const first = await this.eventsCol.findOne({ mint: this.mint, kind: { $in: ['buy', 'sell'] }, tokens: { $gt: 0 } }, { sort: { at: 1 }, projection: { at: 1 } })
    return first?.at ?? null
  }

  async noteIngested(at: number, slot = 0) {
    await this.metaCol.updateOne({ _id: this.mint }, { $max: { ingestedUntil: at, ingestedSlot: slot } })
  }

  async uncappedBuys(maturedBy: number, limit: number): Promise<LedgerEvent[]> {
    // `cap: null` matches a missing cap, and uses the { mint, kind, cap, at } index.
    const filter: Document = { mint: this.mint, kind: 'buy', cap: null, at: { $lte: maturedBy } }
    const docs = await this.eventsCol.find(filter).sort({ at: 1 }).limit(limit).toArray()
    return docs.map(d => strip(d) as LedgerEvent)
  }

  async setCaps(caps: readonly { id: string; cap: number }[]) {
    if (caps.length === 0) return
    await this.eventsCol.bulkWrite(
      caps.map(({ id, cap }) => ({ updateOne: { filter: { _id: this.id(id) }, update: { $set: { cap } } } })),
      { ordered: false },
    )
  }

  private get seenCol(): Collection<{ _id: string; at: Date }> {
    return this.db.collection('v2_seen')
  }
  /**
   * There is a mark for every transaction that names the coin, and spam can
   * make that millions a day, so a mark is kept short: 24 of a signature's
   * characters still tell more apart than anyone could ever make collide.
   */
  private seenId = (sig: string) => `${this.seenPrefix}${sig.slice(0, 24)}`

  async knownSignatures(sigs: readonly string[]): Promise<Set<string>> {
    if (sigs.length === 0) return new Set()
    const byId = new Map(sigs.map(s => [this.seenId(s), s]))
    const docs = await this.seenCol.find({ _id: { $in: [...byId.keys()] } }, { projection: { _id: 1 } }).toArray()
    return new Set(docs.map(d => byId.get(d._id)!))
  }

  async markSeen(sigs: readonly string[]) {
    if (sigs.length === 0) return
    const at = new Date()
    try {
      await this.seenCol.insertMany([...new Set(sigs.map(this.seenId))].map(_id => ({ _id, at })), { ordered: false })
    } catch (err) {
      if (!(err instanceof MongoBulkWriteError)) throw err
      const errors = Array.isArray(err.writeErrors) ? err.writeErrors : [err.writeErrors]
      if (errors.some(w => w.code !== DUPLICATE)) throw err
    }
  }

  private get auditsCol(): Collection<{ _id: string; mint: string } & AuditMark> {
    return this.db.collection('v2_audits')
  }

  async auditMarks(accounts: readonly string[]): Promise<Map<string, AuditMark>> {
    if (accounts.length === 0) return new Map()
    const docs = await this.auditsCol.find({ _id: { $in: accounts.map(a => this.id(a)) } }).toArray()
    const prefix = this.mint.length + 1
    return new Map(docs.map(d => [d._id.slice(prefix), { top: d.top, topSlot: d.topSlot, gaps: d.gaps, doneSlot: d.doneSlot }]))
  }

  async setAuditMarks(marks: ReadonlyMap<string, AuditMark>) {
    if (marks.size === 0) return
    const ops = [...marks].map(([account, mark]) => ({ updateOne: { filter: { _id: this.id(account) }, update: { $set: { mint: this.mint, ...mark } }, upsert: true } }))
    await this.auditsCol.bulkWrite(ops, { ordered: false })
  }

  async saveHolders(holders: readonly StoredHolder[]) {
    if (holders.length === 0) return
    const ops = holders.map(h => {
      // Wins come from payouts, not events: recordWins owns them.
      const { lastWinRound, paidSol, ...fields } = h
      void lastWinRound
      void paidSol
      return {
        updateOne: {
          // Only overwrite a holder folded from fewer events.
          filter: { _id: this.id(h.wallet), $or: [{ slot: { $lt: h.slot } }, { slot: h.slot, n: { $lte: h.n } }] },
          update: { $set: { ...fields, mint: this.mint, updatedAt: Date.now() }, $setOnInsert: { lastWinRound: null, paidSol: 0 } },
          upsert: true,
        },
      }
    })
    try {
      await this.holdersCol.bulkWrite(ops, { ordered: false })
    } catch (err) {
      // A duplicate key here means the stored holder was newer, which is fine.
      if (!(err instanceof MongoBulkWriteError)) throw err
      const errors = Array.isArray(err.writeErrors) ? err.writeErrors : [err.writeErrors]
      if (errors.some(w => w.code !== DUPLICATE)) throw err
    }
  }

  async holders(): Promise<StoredHolder[]> {
    const docs = await this.holdersCol.find({ mint: this.mint, $or: [{ balance: { $gt: 0 } }, { bought: { $gt: 0 } }] }).toArray()
    return docs.map(toStoredHolder)
  }

  async holdersChangedSince(since: number): Promise<StoredHolder[]> {
    const docs = await this.holdersCol.find({ mint: this.mint, updatedAt: { $gte: since } }).toArray()
    return docs.map(toStoredHolder)
  }

  holderCount(): Promise<number> {
    return this.holdersCol.countDocuments({ mint: this.mint, balance: { $gt: 0 } })
  }

  async recordWins(winners: readonly { wallet: string; sol: number }[], round: number) {
    if (winners.length === 0) return
    const updatedAt = Date.now()
    await this.holdersCol.bulkWrite(
      winners.map(({ wallet, sol }) => ({
        updateOne: {
          // `lastWinRound: null` also matches a missing one. A winner already marked for this round was counted.
          filter: { _id: this.id(wallet), $or: [{ lastWinRound: null }, { lastWinRound: { $lt: round } }] },
          update: { $set: { lastWinRound: round, updatedAt }, $inc: { paidSol: sol } },
        },
      })),
      { ordered: false },
    )
  }

  async rounds(limit: number): Promise<RoundDoc[]> {
    const docs = await this.roundsCol.find({ mint: this.mint }).sort({ round: -1 }).limit(limit).toArray()
    return docs.map(d => strip(d) as RoundDoc)
  }

  async paidRounds(limit: number): Promise<RoundDoc[]> {
    const docs = await this.roundsCol.find({ mint: this.mint, status: 'paid' }).sort({ round: -1 }).limit(limit).toArray()
    return docs.map(d => strip(d) as RoundDoc)
  }

  async roundsPaying(wallet: string, limit: number): Promise<RoundDoc[]> {
    const docs = await this.roundsCol.find({ mint: this.mint, status: 'paid', 'winners.wallet': wallet }).sort({ round: -1 }).limit(limit).toArray()
    return docs.map(d => strip(d) as RoundDoc)
  }

  private get burnsCol(): Collection<Doc<BurnDoc>> {
    return this.db.collection('v2_burns')
  }

  async saveBurn(burn: BurnDoc) {
    try {
      await this.burnsCol.updateOne({ _id: this.id(burn.sig) }, { $setOnInsert: { ...burn, mint: this.mint } }, { upsert: true })
    } catch (err) {
      // Two runs noted the same burn at the same moment.
      if (!(err instanceof MongoServerError && err.code === DUPLICATE)) throw err
    }
  }

  async burns(limit: number): Promise<BurnDoc[]> {
    const docs = await this.burnsCol.find({ mint: this.mint }).sort({ at: -1 }).limit(limit).toArray()
    return docs.map(d => strip(d) as BurnDoc)
  }

  async round(n: number): Promise<RoundDoc | null> {
    return strip(await this.roundsCol.findOne({ _id: this.id(n) })) as RoundDoc | null
  }

  async insertRound(doc: RoundDoc): Promise<boolean> {
    try {
      await this.roundsCol.insertOne({ ...doc, _id: this.id(doc.round), mint: this.mint })
      return true
    } catch (err) {
      if (err instanceof MongoServerError && err.code === DUPLICATE) return false
      throw err
    }
  }

  async updateRound(n: number, patch: Partial<RoundDoc>, guard?: RoundGuard) {
    const filter: Document = { _id: this.id(n) }
    if (guard?.status) filter.status = { $in: [...guard.status] }
    if (guard?.lockId) filter.lockId = guard.lockId
    if (guard?.txSig) filter['tx.sig'] = guard.txSig
    const res = await this.roundsCol.updateOne(filter, { $set: patch })
    return res.matchedCount === 1
  }

  private get receiptsCol(): Collection<{ _id: string; mint: string; json: string }> {
    return this.db.collection('v2_receipts')
  }

  async saveReceipt(n: number, sha: string, json: string) {
    await this.receiptsCol.updateOne({ _id: this.id(`${n}:${sha}`) }, { $setOnInsert: { mint: this.mint, json } }, { upsert: true })
  }

  async receipt(n: number, sha: string): Promise<string | null> {
    return (await this.receiptsCol.findOne({ _id: this.id(`${n}:${sha}`) }))?.json ?? null
  }

  private get votesCol(): Collection<Doc<VoteDoc>> {
    return this.db.collection('v2_votes')
  }

  async castVote(vote: VoteDoc): Promise<Cast> {
    if (vote.kind === 'crowd') return this.castCrowd(vote)
    try {
      await this.votesCol.updateOne({ _id: this.id(`holder:${vote.key}`), at: { $lt: vote.at } }, { $set: { ...vote, mint: this.mint }, $setOnInsert: { since: vote.at } }, { upsert: true })
      return 'ok'
    } catch (err) {
      // The voter has one that isn't older, so the filter missed it and the insert collided with it.
      if (err instanceof MongoServerError && err.code === DUPLICATE) return 'older'
      throw err
    }
  }

  private async castCrowd(vote: VoteDoc): Promise<Cast> {
    const mine = { mint: this.mint, kind: 'crowd' as const, key: vote.key }
    const changed = await this.votesCol.updateOne({ ...mine, at: { $lte: vote.at - VOTE_AGAIN_MS } }, { $set: { ballot: vote.ballot, at: vote.at } })
    if (changed.matchedCount > 0) return 'ok'
    if (await this.votesCol.findOne(mine, { projection: { _id: 1 } })) return 'soon'
    for (let place = 0; place < PER_ADDRESS; place++) {
      try {
        await this.votesCol.insertOne({ ...vote, _id: this.id(`crowd:${vote.from}:${place}`), mint: this.mint })
        return 'ok'
      } catch (err) {
        // Taken: try the next place.
        if (!(err instanceof MongoServerError && err.code === DUPLICATE)) throw err
      }
    }
    return 'full'
  }

  async addChecks(held: ReadonlyMap<string, number>, at: number) {
    if (held.size === 0) return
    await this.votesCol.bulkWrite(
      [...held].map(([wallet, tokens]) => ({ updateOne: { filter: { _id: this.id(`holder:${wallet}`) }, update: { $push: { checks: { $each: [{ at, held: tokens }], $position: 0, $slice: CHECKS_KEPT } } } } })),
      { ordered: false },
    )
  }

  async holderVotes(): Promise<VoteDoc[]> {
    const docs = await this.votesCol.find({ mint: this.mint, kind: 'holder' }).toArray()
    return docs.map(d => strip(d) as VoteDoc)
  }

  async crowdVotes(): Promise<{ ballot: Ballot; count: number }[]> {
    const docs = await this.votesCol
      .aggregate<{ _id: Ballot; count: number }>([
        { $match: { mint: this.mint, kind: 'crowd' } },
        { $group: { _id: { winners: '$ballot.winners', split: '$ballot.split', roundMinutes: '$ballot.roundMinutes', minPot: '$ballot.minPot' }, count: { $sum: 1 } } },
      ])
      .toArray()
    return docs.map(d => ({ ballot: d._id, count: d.count }))
  }

  private get alertsCol(): Collection<{ _id: string; mint: string; at: Date }> {
    return this.db.collection('v2_alerts')
  }

  async claimAlert(key: string): Promise<boolean> {
    try {
      await this.alertsCol.insertOne({ _id: this.id(key), mint: this.mint, at: new Date() })
      return true
    } catch (err) {
      if (err instanceof MongoServerError && err.code === DUPLICATE) return false
      throw err
    }
  }

  async releaseAlert(key: string) {
    await this.alertsCol.deleteOne({ _id: this.id(key) })
  }
}
