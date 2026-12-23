import { MongoServerError, type Collection, type Db } from 'mongodb'
import type { ListingBurn } from './burn-check'
import { newDoc, termsOf, type ListingBook, type ListingDoc, type NewListing, type Saved, type Seen, type Wanted } from './listings'
import { mongoClient } from './mongo'
import type { Want } from './want-message'

/** Listings in MongoDB: one document per coin, whose id is the coin's address, so a coin can't be listed twice. */

type Row = ListingDoc & { _id: string }
const DUPLICATE = 11000
const strip = (row: Row): ListingDoc => {
  const { _id, ...doc } = row
  void _id
  return doc
}

/** By database: the driver hands out a new `Db` for every call. */
const indexed = new Map<string, Promise<unknown>>()

export class MongoListings implements ListingBook {
  private constructor(private readonly db: Db) {}

  /** Reading never creates anything: the rounds of the site's own coin look here too (server.ts), also while there are no listings. */
  static async open(uri: string, dbName: string | undefined): Promise<MongoListings> {
    return new MongoListings((await mongoClient(uri)).db(dbName))
  }

  /** Before the first thing is written. */
  private ready(): Promise<unknown> {
    const name = this.db.databaseName
    if (!indexed.has(name)) indexed.set(name, this.ensureIndexes().catch(() => indexed.delete(name)))
    return indexed.get(name)!
  }

  private ensureIndexes() {
    return Promise.all([
      // Counts of the past are of no use: each goes when its window is over.
      this.hitsCol.createIndex({ until: 1 }, { expireAfterSeconds: 0 }),
      this.burnsCol.createIndex({ mint: 1, at: 1 }),
      this.col.createIndex({ heldUntil: 1 }),
      this.wantsCol.createIndex({ mint: 1 }),
      this.wantedCol.createIndex({ n: -1 }),
    ])
  }

  private get col(): Collection<Row> {
    return this.db.collection('v2_listings')
  }
  /** One document per burn, whose id is the transaction, so no transaction can count twice. */
  private get burnsCol(): Collection<ListingBurn & { _id: string }> {
    return this.db.collection('v2_listing_burns')
  }
  /** One document per coin and wallet, so no wallet counts twice. */
  private get wantsCol(): Collection<Want & { _id: string; signature: string }> {
    return this.db.collection('v2_listing_wants')
  }
  private get wantedCol(): Collection<Wanted & { _id: string }> {
    return this.db.collection('v2_listing_wanted')
  }
  private get hitsCol(): Collection<{ _id: string; n: number; until: Date }> {
    return this.db.collection('v2_listing_hits')
  }

  async bytes() {
    // Data and indexes as they are before compression: what a small Atlas plan counts against its limit.
    const s = await this.db.command({ dbStats: 1 }).catch(() => null)
    return s ? Number(s.dataSize) + Number(s.indexSize) || null : null
  }

  async get(mint: string) {
    const row = await this.col.findOne({ _id: mint })
    return row && strip(row)
  }

  async all(status?: ListingDoc['status']) {
    return (await this.col.find(status ? { status } : {}).sort({ createdAt: 1 }).toArray()).map(strip)
  }

  async holding(now: number) {
    return (await this.col.find({ heldUntil: { $gt: now } }).toArray()).map(strip)
  }

  async save(listing: NewListing, now: number): Promise<Saved> {
    await this.ready()
    try {
      await this.col.insertOne({ _id: listing.mint, ...newDoc(listing, now) })
      return 'created'
    } catch (err) {
      if (!(err instanceof MongoServerError && err.code === DUPLICATE)) throw err
    }
    // One step, so terms can't slip in after round 1 has started, and an old signature can't undo a newer one.
    const res = await this.col.updateOne({ _id: listing.mint, status: 'waiting', signedAt: { $lt: listing.signedAt } }, { $set: termsOf(listing) })
    if (res.matchedCount === 1) return 'changed'
    return (await this.get(listing.mint))?.status === 'waiting' ? 'stale' : 'locked'
  }

  async activate(mint: string, now: number) {
    return (await this.col.updateOne({ _id: mint, status: 'waiting' }, { $set: { status: 'active', activatedAt: now } })).matchedCount === 1
  }

  async takeCheck(mint: string, before: number, now: number) {
    return (await this.col.updateOne({ _id: mint, checkedAt: { $lt: before } }, { $set: { checkedAt: now } })).matchedCount === 1
  }

  async noteSeen(mint: string, seen: Partial<Seen>) {
    if (Object.keys(seen).length) await this.col.updateOne({ _id: mint }, { $set: seen })
  }

  async addBurn(burn: ListingBurn) {
    await this.ready()
    try {
      await this.burnsCol.insertOne({ _id: burn.signature, ...burn })
      return 'counted'
    } catch (err) {
      if (!(err instanceof MongoServerError && err.code === DUPLICATE)) throw err
    }
    return (await this.burnsCol.findOne({ _id: burn.signature }))?.mint === burn.mint ? 'counted' : 'taken'
  }

  async burnFor(mint: string) {
    return this.burnsCol.findOne({ mint }, { sort: { at: 1 }, projection: { _id: 0 } }) as Promise<ListingBurn | null>
  }

  async noteBurn(mint: string, burn: ListingBurn, heldUntil: number) {
    await this.col.updateOne({ _id: mint, burn: null }, { $set: { burn, heldUntil } })
  }

  async takeTurn(mint: string, before: number, now: number) {
    return (await this.col.updateOne({ _id: mint, turnAt: { $lt: before } }, { $set: { turnAt: now } })).matchedCount === 1
  }

  async noteSlow(mint: string, at: number) {
    await this.col.updateOne({ _id: mint }, { $set: { slowAt: at } })
  }

  async addWant({ mint, wallet, at, signature }: Want & { signature: string }, { name, ticker }: Pick<Wanted, 'name' | 'ticker'>) {
    await this.ready()
    const first = await this.wantsCol.insertOne({ _id: `${mint}:${wallet}`, mint, wallet, at, signature }).then(
      () => true,
      err => {
        if (err instanceof MongoServerError && err.code === DUPLICATE) return false
        throw err
      },
    )
    // Counted, not added to, so a server that stopped halfway leaves nothing wrong behind. It never goes down.
    const n = await this.wantsCol.countDocuments({ mint })
    const put = () => this.wantedCol.updateOne({ _id: mint }, { $set: { mint, name, ticker }, $max: { n } }, { upsert: true })
    // Two first ones at once: one inserts, the other meets the duplicate and updates it.
    await put().catch(err => (err instanceof MongoServerError && err.code === DUPLICATE ? put() : Promise.reject(err)))
    return { n, first }
  }

  async wants(mint: string) {
    return (await this.wantedCol.findOne({ _id: mint }))?.n ?? 0
  }

  async mostWanted(least: number, limit: number) {
    const rows = await this.wantedCol.find({ n: { $gte: least } }).sort({ n: -1 }).limit(limit).toArray()
    return rows.map(({ mint, name, ticker, n }) => ({ mint, name, ticker, n }))
  }

  async hit(key: string, windowMs: number, now: number) {
    await this.ready()
    const slot = Math.floor(now / windowMs)
    const count = () => this.hitsCol.findOneAndUpdate({ _id: `${key}:${slot}` }, { $inc: { n: 1 }, $setOnInsert: { until: new Date((slot + 1) * windowMs) } }, { upsert: true, returnDocument: 'after' })
    // Two first ones at once: one inserts, the other meets the duplicate and counts on it.
    const row = await count().catch(err => {
      if (err instanceof MongoServerError && err.code === DUPLICATE) return count()
      throw err
    })
    return row?.n ?? 1
  }

  private get tickCol(): Collection<{ _id: 'last'; at: number; notes: string[] }> {
    return this.db.collection('v2_listing_tick')
  }
  async noteTick(at: number, notes: string[]) {
    await this.tickCol.updateOne({ _id: 'last' }, { $set: { at, notes } }, { upsert: true })
  }
  async lastTick() {
    const row = await this.tickCol.findOne({ _id: 'last' })
    return row && { at: row.at, notes: row.notes }
  }
}
