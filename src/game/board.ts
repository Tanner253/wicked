import { randomBytes } from 'node:crypto'
import { MongoClient, MongoServerError, type Collection, type Filter } from 'mongodb'
import { boardConfig } from '@/live/config'
import { SHOWN, WEEK_MS, weekOf, type Board, type Entry, type Placed, type Standing } from './entries'
import { PLACES } from './prizes'

/**
 * The leaderboard: everybody's best run, this week's and of all time. Mostly
 * for fun: now and then the first three of a week can win something
 * (prizes.ts), and nothing else on the site reads it.
 *
 * Live, it is one collection of its own next to the site's. In the demo it is
 * kept in memory, and gone with the server.
 */

/** New names from one connection, a week. The board of all time has no weeks, and nobody gets onto it without the week's. */
const PER_CONNECTION = 20

/** The run itself, for people to look at again. Only a run that can win a prize has one. */
export interface Proof {
  rules: number
  seed: number
  lesson: boolean
  keys: string
  /** How long the player had the course beyond the run, in seconds (waitedFor in tickets.ts). */
  waited: number
}
/** A run with all that is known about it. `from` is the connection's scrambled code. */
export type Kept = Entry & { from: string; proof?: Proof; address?: string }
type Doc = Kept & { _id: string; board: string; until?: Date }
/** A used ticket, or under SECRET what they are signed with. */
type Used = { _id: string; by: string; until?: Date }
const SECRET = 'secret'

export interface Store {
  top(board: string): Promise<Entry[]>
  /** The player's best on that board stays or becomes this. Null if too many new names came from there. */
  put(board: string, player: string, entry: Entry, from: string, until?: Date, proof?: Proof): Promise<number | null>
  /** Where the player's best stands, in the order the board shows. */
  find(board: string, player: string): Promise<Standing | null>
  /** The player's run on that board, if there is one, goes by another name. */
  rename(board: string, player: string, name: string): Promise<void>
  /** Where a prize for that player would go. It stays when a better run takes the place of this one. */
  leave(board: string, player: string, address: string): Promise<void>
  /** The best runs with their addresses and tapes: for winners.ts, and never for a public answer. */
  best(board: string, n: number): Promise<Kept[]>
  /** True the first time a ticket is used, and when the same run is sent again. */
  use(ticket: string, by: string, until: Date): Promise<boolean>
  /** What tickets are signed with: the same for every server that shares the store. */
  secret(): Promise<string>
}

export class MemoryStore implements Store {
  private readonly docs = new Map<string, Doc>()
  private readonly used = new Map<string, Required<Used>>()
  private readonly made = randomBytes(32).toString('hex')

  private on = (board: string) => [...this.docs.values()].filter(d => d.board === board).sort((a, b) => b.score - a.score || a.at - b.at)

  async top(board: string) {
    return this.on(board).slice(0, SHOWN).map(shown)
  }

  async put(board: string, player: string, entry: Entry, from: string, until?: Date, proof?: Proof) {
    const id = `${board}:${player}`
    const old = this.docs.get(id)
    if (until && !old && this.on(board).filter(d => d.from === from).length >= PER_CONNECTION) return null
    const best = old && old.score >= entry.score ? { ...old, name: entry.name } : { ...old, ...entry, _id: id, board, from, proof }
    this.docs.set(id, best)
    return 1 + this.on(board).findIndex(d => d._id === id)
  }

  async rename(board: string, player: string, name: string) {
    const doc = this.docs.get(`${board}:${player}`)
    if (doc) doc.name = name
  }

  async find(board: string, player: string) {
    const all = this.on(board)
    const i = all.findIndex(d => d._id === `${board}:${player}`)
    return i < 0 ? null : standing(all[i], i + 1)
  }

  async leave(board: string, player: string, address: string) {
    const doc = this.docs.get(`${board}:${player}`)
    if (doc) doc.address = address
  }

  async best(board: string, n: number) {
    return this.on(board).slice(0, n).map(kept)
  }

  async use(ticket: string, by: string, until: Date) {
    if (this.used.size > 5_000) for (const [id, u] of this.used) if (u.until.getTime() < Date.now()) this.used.delete(id)
    const before = this.used.get(ticket)
    if (!before) this.used.set(ticket, { _id: ticket, by, until })
    return !before || before.by === by
  }

  async secret() {
    return this.made
  }
}

const shown = ({ name, score, candles, streak, at }: Entry): Entry => ({ name, score, candles, streak, at })
const kept = ({ proof, address, from, ...entry }: Kept): Kept => ({ ...shown(entry), from, proof, address })
const standing = ({ proof, address }: Kept, place: number): Standing => ({ place, can: !!proof, left: !!address })
const DUPLICATE = 11000

export class MongoStore implements Store {
  constructor(
    private readonly docs: Collection<Doc>,
    private readonly used: Collection<Used>,
  ) {}

  private first = (board: string, n: number, without = {}) => this.docs.find({ board }, { projection: without }).sort({ score: -1, at: 1 }).limit(n).toArray()

  async top(board: string) {
    return (await this.first(board, SHOWN, { proof: 0, address: 0 })).map(shown)
  }

  async put(board: string, player: string, entry: Entry, from: string, until?: Date, proof?: Proof) {
    const _id = `${board}:${player}`
    const old = await this.docs.findOne({ _id })
    if (until && !old && (await this.docs.countDocuments({ board, from }, { limit: PER_CONNECTION })) >= PER_CONNECTION) return null
    const better = () => this.docs.updateOne({ _id, score: { $lt: entry.score } }, { $set: { ...entry, board, from, ...(until && { until }), ...(proof && { proof }) } }, { upsert: true })
    // When what is there is better, the upsert runs into it: only the name is new.
    await better().catch(async err => {
      if (!(err instanceof MongoServerError) || err.code !== DUPLICATE) throw err
      await better().catch(() => this.docs.updateOne({ _id }, { $set: { name: entry.name } }))
    })
    // Among equals the first one leads, as on the board.
    return (await this.find(board, player))?.place ?? 1
  }

  async rename(board: string, player: string, name: string) {
    await this.docs.updateOne({ _id: `${board}:${player}` }, { $set: { name } })
  }

  async find(board: string, player: string) {
    const doc = await this.docs.findOne({ _id: `${board}:${player}` })
    if (!doc) return null
    const above: Filter<Doc> = { board, $or: [{ score: { $gt: doc.score } }, { score: doc.score, at: { $lt: doc.at } }] }
    return standing(doc, 1 + (await this.docs.countDocuments(above)))
  }

  async leave(board: string, player: string, address: string) {
    await this.docs.updateOne({ _id: `${board}:${player}` }, { $set: { address } })
  }

  async best(board: string, n: number) {
    return (await this.first(board, n)).map(kept)
  }

  async use(ticket: string, by: string, until: Date) {
    try {
      await this.used.insertOne({ _id: ticket, by, until })
      return true
    } catch (err) {
      if (!(err instanceof MongoServerError) || err.code !== DUPLICATE) throw err
      return (await this.used.findOne({ _id: ticket }))?.by === by
    }
  }

  async secret() {
    // Whichever server asks first makes it up. Having no `until`, it is never deleted.
    await this.used.updateOne({ _id: SECRET }, { $setOnInsert: { by: randomBytes(32).toString('hex') } }, { upsert: true }).catch(err => {
      if (!(err instanceof MongoServerError) || err.code !== DUPLICATE) throw err
    })
    const doc = await this.used.findOne({ _id: SECRET })
    if (!doc) throw new Error('No secret for tickets')
    return doc.by
  }
}

const g = globalThis as unknown as { __tbMongo?: Promise<MongoClient>; __runBoard?: Promise<Store> }

/** Null when the site is live but has no database. */
export async function openBoard(): Promise<Store | null> {
  const config = boardConfig()
  if (!config) return (g.__runBoard ??= Promise.resolve(new MemoryStore()))
  const { mongoUri, mongoDb } = config
  if (!mongoUri) return null
  g.__runBoard ??= (async () => {
    // The same connection the rest of the site uses (live/mongo.ts), whoever opens it first.
    g.__tbMongo ??= new MongoClient(mongoUri, { maxPoolSize: 10, serverSelectionTimeoutMS: 8_000 }).connect().catch(err => {
      g.__tbMongo = undefined
      throw err
    })
    const db = (await g.__tbMongo).db(mongoDb)
    const docs = db.collection<Doc>('v2_run_scores')
    const used = db.collection<Used>('v2_run_tickets')
    await Promise.all([docs.createIndex({ board: 1, score: -1, at: 1 }), docs.createIndex({ board: 1, from: 1 }), docs.createIndex({ until: 1 }, { expireAfterSeconds: 0 }), used.createIndex({ until: 1 }, { expireAfterSeconds: 0 })])
    return new MongoStore(docs, used)
  })().catch(err => {
    g.__runBoard = undefined
    throw err
  })
  return g.__runBoard
}

export async function readBoard(store: Store, now = Date.now()): Promise<Board> {
  const [week, ever] = await Promise.all([store.top(weekOf(now)), store.top('ever')])
  return { week, ever }
}

/**
 * A week's runs that can win a prize have a board of their own, which only the
 * site's owner sees. On the shared one, three robots that never had a ticket
 * could take the first three places and shut out everybody who did.
 */
export const prizeBoard = (at: number) => `prize-${weekOf(at)}`

/** `proof` comes with a run that can win. */
export async function enter(store: Store, player: string, entry: Entry, from: string, proof?: Proof): Promise<Placed | null> {
  const until = new Date(entry.at + 5 * WEEK_MS)
  const week = await store.put(weekOf(entry.at), player, entry, from, until)
  const ever = week === null ? null : await store.put('ever', player, entry, from)
  if (week === null || ever === null) return null
  const board = prizeBoard(entry.at)
  await store.rename(board, player, entry.name)
  if (proof) {
    const first = await store.top(board)
    // Places only ever get worse. A run that isn't among the first now never will be, so its tape isn't worth the room.
    if (first.length < SHOWN || entry.score > first[SHOWN - 1].score) await store.put(board, player, entry, from, until, proof)
  }
  return { week, ever }
}

/** The player's place among the first three of this week's runs that can win, or null. With an address, that is where a prize for it would go. */
export async function claim(store: Store, player: string, address: string | null, now = Date.now()): Promise<Standing | null> {
  const board = prizeBoard(now)
  const mine = await store.find(board, player)
  if (!mine || mine.place > PLACES) {
    // Among the first three that everybody sees, but unable to win: the page tells that player so.
    const seen = await store.find(weekOf(now), player)
    return seen && seen.place <= PLACES ? seen : null
  }
  if (address === null) return mine
  await store.leave(board, player, address)
  return { ...mine, left: true }
}
