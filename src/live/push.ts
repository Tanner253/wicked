import { MongoServerError, type Collection, type Db } from 'mongodb'
import { shortAddress, sol } from '@/lib/format'
import { makeKeys, sendPush, type PushKeys, type Sent, type Subscription } from './web-push'

/**
 * Alerts for people who don't have the site open: the pot is nearly full, a
 * full pot found nobody to pay, a full pot is about to pay and whether your
 * wallet is in line for it, your wallet was paid. A browser signs itself
 * up on the token's page, with the wallet its owner typed in there or without
 * one, and is forgotten when they switch alerts off or the browser is gone.
 *
 * Nothing here can hold up a round: it runs next to the minute's work on it,
 * and a message that doesn't get through isn't sent again.
 */

/** A browser that wants to be told. */
export interface Device extends Subscription {
  /** Whose payouts to tell it about, if it said. */
  wallet: string | null
}

export interface PushStore {
  /** The site's own pair, made the first time somebody asks. */
  keys(): Promise<PushKeys>
  /** Whether this browser is already signed up. */
  has(endpoint: string): Promise<boolean>
  /** Signs it up, or changes its wallet. `many`: enough came from that connection. `full`: enough in all. */
  put(device: Device, from: string, now: number): Promise<'ok' | 'many' | 'full'>
  drop(endpoint: string): Promise<void>
  /** Those that follow one of these wallets. */
  following(wallets: readonly string[]): Promise<Device[]>
  all(): Promise<Device[]>
  /** True for the first to ask: whoever that is does the telling. Remembered for `ms`. */
  claim(what: string, now: number, ms?: number): Promise<boolean>
}

/** New browsers from one connection, and in all. More than this a minute has no room for. */
export const PER_CONNECTION = 10
export const MOST = 5_000
/** A browser that hasn't opened the site for this long is forgotten. */
const KEPT_MS = 90 * 86_400_000
const DAY_MS = 86_400_000

export class MemoryPush implements PushStore {
  private readonly devices = new Map<string, Device & { from: string }>()
  private readonly claims = new Set<string>()
  private made: PushKeys | null = null

  async keys() {
    return (this.made ??= makeKeys())
  }
  async has(endpoint: string) {
    return this.devices.has(endpoint)
  }
  async put(device: Device, from: string) {
    const known = this.devices.get(device.endpoint)
    if (!known && [...this.devices.values()].filter(d => d.from === from).length >= PER_CONNECTION) return 'many'
    if (!known && this.devices.size >= MOST) return 'full'
    this.devices.set(device.endpoint, { ...device, from: known?.from ?? from })
    return 'ok'
  }
  async drop(endpoint: string) {
    this.devices.delete(endpoint)
  }
  async following(wallets: readonly string[]) {
    return (await this.all()).filter(d => d.wallet != null && wallets.includes(d.wallet))
  }
  async all() {
    return [...this.devices.values()].map(({ endpoint, p256dh, auth, wallet }) => ({ endpoint, p256dh, auth, wallet }))
  }
  async claim(what: string) {
    if (this.claims.has(what)) return false
    this.claims.add(what)
    return true
  }
}

type Row = Omit<Device, 'endpoint'> & { _id: string; from: string; until: Date }
/** What has been told, and under KEYS the site's pair, which has no `until` and stays. */
type Note = { _id: string; until?: Date; keys?: PushKeys }
const KEYS = 'keys'

const taken = (err: unknown) => err instanceof MongoServerError && err.code === 11000

/** By database: the driver hands out a new `Db` for every call. */
const indexed = new Map<string, Promise<unknown>>()

export class MongoPush implements PushStore {
  constructor(private readonly db: Db) {}

  private get devices(): Collection<Row> {
    return this.db.collection('v2_push_devices')
  }
  private get notes(): Collection<Note> {
    return this.db.collection('v2_push_notes')
  }

  /** Before the first thing is written. */
  private ready(): Promise<unknown> {
    const name = this.db.databaseName
    if (!indexed.has(name))
      indexed.set(
        name,
        Promise.all([
          this.devices.createIndex({ until: 1 }, { expireAfterSeconds: 0 }),
          this.devices.createIndex({ wallet: 1 }),
          this.devices.createIndex({ from: 1 }),
          this.notes.createIndex({ until: 1 }, { expireAfterSeconds: 0 }),
        ]).catch(() => indexed.delete(name)),
      )
    return indexed.get(name)!
  }

  async keys() {
    const kept = await this.notes.findOne({ _id: KEYS })
    if (kept?.keys) return kept.keys
    // Whichever server asks first makes them up.
    await this.notes.updateOne({ _id: KEYS }, { $setOnInsert: { keys: makeKeys() } }, { upsert: true }).catch(err => {
      if (!taken(err)) throw err
    })
    const made = await this.notes.findOne({ _id: KEYS })
    if (!made?.keys) throw new Error('No keys for alerts')
    return made.keys
  }

  async has(endpoint: string) {
    return (await this.devices.countDocuments({ _id: endpoint }, { limit: 1 })) > 0
  }

  async put({ endpoint, ...rest }: Device, from: string, now: number) {
    await this.ready()
    const fresh = { ...rest, until: new Date(now + KEPT_MS) }
    if ((await this.devices.updateOne({ _id: endpoint }, { $set: fresh })).matchedCount) return 'ok'
    if ((await this.devices.countDocuments({ from }, { limit: PER_CONNECTION })) >= PER_CONNECTION) return 'many'
    if ((await this.devices.estimatedDocumentCount()) >= MOST) return 'full'
    await this.devices.updateOne({ _id: endpoint }, { $set: fresh, $setOnInsert: { from } }, { upsert: true }).catch(err => {
      if (!taken(err)) throw err
    })
    return 'ok'
  }

  async drop(endpoint: string) {
    await this.devices.deleteOne({ _id: endpoint })
  }

  private read = async (filter: { wallet?: { $in: string[] } }): Promise<Device[]> =>
    (await this.devices.find(filter).limit(MOST).toArray()).map(({ _id, p256dh, auth, wallet }) => ({ endpoint: _id, p256dh, auth, wallet }))

  following(wallets: readonly string[]) {
    return this.read({ wallet: { $in: [...wallets] } })
  }
  all() {
    return this.read({})
  }

  async claim(what: string, now: number, ms = DAY_MS) {
    await this.ready()
    try {
      await this.notes.insertOne({ _id: what, until: new Date(now + ms) })
      return true
    } catch (err) {
      if (taken(err)) return false
      throw err
    }
  }
}

export interface Message {
  title: string
  body: string
  /** A new message with the same tag takes the place of the old one. */
  tag: string
  /** The page it opens. */
  url: string
  /** For how many seconds it is worth showing. A phone that is off for longer never gets it. */
  lasts: number
}

/** The coin as messages speak of it. */
export interface About {
  ticker: string
  page: string
}

/** Someone the round would pay, or has paid. */
export interface Share {
  wallet: string
  sol: number
}

/** Dollars where the price of SOL is known: that is what people think in. */
export const amount = (n: number, usd: number | null) => (usd == null ? `${sol(n)} SOL` : `$${(n * usd).toFixed(2)}`)

const minutes = (ms: number) => Math.max(1, Math.round(ms / 60_000))

export const helloMessage = (about: About, wallet: string | null): Message => ({
  title: 'Alerts are on',
  body: wallet ? `You’ll hear when the pot is nearly full or a new high opens it, before it pays, and when it pays ${shortAddress(wallet)}.` : `You’ll hear when the $${about.ticker} pot is nearly full or a new high opens it, and before it pays.`,
  tag: 'wicked-on',
  url: about.page,
  lasts: 60,
})

/** `front` is who a full pot would pay right now, first to last. No amount: what it gets is only known once the pot is full. */
export function nearMessage(about: About, pot: Pot, front: readonly string[], wallet: string | null, o: { fill: number; usd: number | null }): Message {
  const at = wallet == null ? -1 : front.indexOf(wallet)
  const toGo = `${amount(pot.needs - pot.holds, o.usd)} to go`
  return {
    title: `The $${about.ticker} pot is ${Math.floor((pot.holds / pot.needs) * 100)}% full`,
    body:
      at >= 0
        ? `You’re #${at + 1} in line right now. ${toGo} until it pays.`
        : front.length > 0
          ? `${toGo}. Once it’s full, the next 0:00 pays the holders who are down the most.`
          : `${toGo}. Nobody is in line right now: once it’s full, it waits for a holder who is down enough.`,
    tag: `wicked-near-${o.fill}`,
    url: about.page,
    lasts: 3_600,
  }
}

/** A new all-time high has switched payouts back on. `front` as above. */
export function openMessage(about: About, pot: Pot, front: readonly string[], wallet: string | null, o: { openedAt: number; usd: number | null }): Message {
  const at = wallet == null ? -1 : front.indexOf(wallet)
  const pays = pot.holds >= pot.needs ? 'From now on, 0:00 pays whoever is in line.' : `It pays once it holds ${amount(pot.needs, o.usd)}.`
  return {
    title: `New all-time high: the $${about.ticker} pot is open`,
    body: `${amount(pot.holds, o.usd)} is in it. ${at >= 0 ? `You’re #${at + 1} in line right now.` : pays}`,
    tag: `wicked-open-${o.openedAt}`,
    url: about.page,
    lasts: 3_600,
  }
}

/** A full pot that had nobody to pay. `next` is who a dip puts in line, first to last. */
export function waitingMessage(about: About, holds: number, next: readonly string[], wallet: string | null, o: { fill: number; msLeft: number; usd: number | null }): Message {
  const at = wallet == null ? -1 : next.indexOf(wallet)
  return {
    title: `The $${about.ticker} pot is full`,
    body: `${amount(holds, o.usd)} is waiting, and nobody was in line at 0:00. ${at < 0 ? 'The first round that finds a holder who is down enough pays.' : at === 0 ? 'If the price dips, you’re the first to get in line.' : `If the price dips, you’re #${at + 1} to get in line.`}`,
    tag: `wicked-full-${o.fill}`,
    url: about.page,
    // The next 0:00 may pay it.
    lasts: Math.max(1, Math.floor(o.msLeft / 1000)),
  }
}

export function lineMessage(about: About, line: readonly Share[], wallet: string | null, o: { round: number; msLeft: number; usd: number | null }): Message {
  const at = wallet == null ? -1 : line.findIndex(w => w.wallet === wallet)
  const min = minutes(o.msLeft)
  const total = line.reduce((s, w) => s + w.sol, 0)
  return {
    tag: `wicked-line-${o.round}`,
    url: about.page,
    // After 0:00 it would be wrong.
    lasts: Math.max(1, Math.floor(o.msLeft / 1000)),
    ...(at >= 0
      ? { title: `You’re #${at + 1} in line`, body: `${amount(line[at].sol, o.usd)} is yours in ${min} min if the price stays here.` }
      : { title: `The $${about.ticker} pot is full`, body: `${line.length} ${line.length === 1 ? 'holder is' : 'holders are'} in line for ${amount(total, o.usd)}. It pays in ${min} min.` }),
  }
}

export const paidMessage = (about: About, round: number, win: Share, usd: number | null): Message => ({
  title: 'Got wicked, got paid',
  body: `Round ${round} sent you ${amount(win.sol, usd)}${usd == null ? '' : ` (${sol(win.sol)} SOL)`}. It’s in your wallet.`,
  tag: `wicked-paid-${round}`,
  url: `${about.page}/payouts/${round}`,
  lasts: 86_400,
})

/** A push service only knows a new address some seconds after it gave it out, and calls it expired until then. */
const NEW_WAITS_MS = [0, 1_500, 2_500, 4_000]

/** The first message to a browser, which is the proof that there is one at the other end. */
export async function greet(send: Send, to: Subscription, message: Message, sleep = (ms: number) => new Promise(r => setTimeout(r, ms))): Promise<boolean> {
  for (const wait of NEW_WAITS_MS) {
    if (wait) await sleep(wait)
    if ((await send(to, message)) === 'ok') return true
  }
  return false
}

/** At once, and in all. Past the time a round's minute has left, the rest go without. */
const AT_ONCE = 40
const LONGEST_MS = 40_000

export type Send = (to: Subscription, message: Message) => Promise<Sent>

/** Sends each its own message, and forgets the browsers that are gone. Says how many got one. */
export async function tell(store: PushStore, devices: readonly Device[], write: (d: Device) => Message | null, send: Send, now: () => number = Date.now): Promise<number> {
  const until = now() + LONGEST_MS
  const queue = [...devices]
  let told = 0
  const worker = async () => {
    for (let d = queue.pop(); d && now() < until; d = queue.pop()) {
      const message = write(d)
      if (!message) continue
      const sent = await send(d, message)
      if (sent === 'ok') told++
      if (sent === 'gone') await store.drop(d.endpoint).catch(() => undefined)
    }
  }
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, queue.length) }, worker))
  return told
}

/** The last minutes in which somebody can still open the page and watch. The minute check falls into them at least twice. */
export const TELL_FROM_MS = 190_000
export const TELL_UNTIL_MS = 50_000
/** After that long a payout is old news. */
export const NEWS_MS = 10 * 60_000
/** That payouts are back on stays worth knowing for longer. */
const OPENED_MS = 60 * 60_000
/** A pot this full is worth a word, once until the next payout. */
export const NEAR = 0.8
const FILL_MS = 60 * DAY_MS

/** What the pot holds, and what it takes to pay. */
export interface Pot {
  holds: number
  needs: number
}

export interface Round {
  /** The round under way, and how long it has. */
  round: number
  msLeft: number
  /** Whom it would pay if the price stays. Empty if nobody, or if the pot isn't full. */
  line: () => Promise<readonly Share[]>
  /** When a new high switched payouts back on (lock.ts), if it did. */
  openedAt: number | null
  /** Null where a pot of any size pays, or while payouts are off. */
  pot: Pot | null
  /** Which fill of the pot this is: the last round that paid, or 0. */
  fill: () => Promise<number>
  /** The wallets a full pot would pay, in order. */
  front: () => Promise<readonly string[]>
  /** The 0:00 (unix ms) of the round before this one, if its pot was full and it had nobody to pay. */
  idleAt: number | null
  /** The wallets only the price keeps out of line, the first a dip reaches in front. */
  next: () => Promise<readonly string[]>
  /** The last round that is over. */
  last: { round: number; paidAt: number; winners: readonly Share[] } | null
}

/** Tells whoever has to be told now. Each message goes out once, however many servers look at the round. */
export async function tellRound(store: PushStore, about: About, r: Round, o: { usd: () => Promise<number | null>; send: Send; now?: number }): Promise<{ near: number; full: number; line: number; paid: number; open: number }> {
  const now = o.now ?? Date.now()
  const told = { near: 0, full: 0, line: 0, paid: 0, open: 0 }
  if (r.last && now - r.last.paidAt < NEWS_MS && (await store.claim(`paid:${about.page}:${r.last.round}`, now))) {
    const { round, winners } = r.last
    const devices = await store.following(winners.map(w => w.wallet))
    const usd = devices.length ? await o.usd() : null
    told.paid = await tell(store, devices, d => paidMessage(about, round, winners.find(w => w.wallet === d.wallet)!, usd), o.send)
  }
  if (r.msLeft <= TELL_FROM_MS && r.msLeft >= TELL_UNTIL_MS) {
    const line = await r.line()
    if (line.length && (await store.claim(`line:${about.page}:${r.round}`, now))) {
      const devices = await store.all()
      const usd = devices.length ? await o.usd() : null
      told.line = await tell(store, devices, d => lineMessage(about, line, d.wallet, { round: r.round, msLeft: r.msLeft, usd }), o.send)
    }
  }
  const { pot } = r
  if (pot && r.openedAt != null && now - r.openedAt < OPENED_MS && (await store.claim(`open:${about.page}:${r.openedAt}`, now))) {
    const devices = await store.all()
    const [front, usd] = devices.length ? await Promise.all([r.front(), o.usd()]) : [[], null]
    told.open = await tell(store, devices, d => openMessage(about, pot, front, d.wallet, { openedAt: r.openedAt!, usd }), o.send)
  }
  // Not in the last minutes: if it fills up in them, the message about the line says more.
  if (pot && r.msLeft > TELL_FROM_MS && pot.holds < pot.needs && pot.holds >= pot.needs * NEAR) {
    const fill = await r.fill()
    if (await store.claim(`near:${about.page}:${fill}`, now, FILL_MS)) {
      const devices = await store.all()
      const [front, usd] = devices.length ? await Promise.all([r.front(), o.usd()]) : [[], null]
      told.near = await tell(store, devices, d => nearMessage(about, pot, front, d.wallet, { fill, usd }), o.send)
    }
  }
  // Once per fill as well: with everybody in profit, it can be so for many rounds.
  if (pot && r.idleAt != null && now - r.idleAt < NEWS_MS && r.msLeft > TELL_FROM_MS) {
    const fill = await r.fill()
    if (await store.claim(`full:${about.page}:${fill}`, now, FILL_MS)) {
      const devices = await store.all()
      const [next, usd] = devices.length ? await Promise.all([r.next(), o.usd()]) : [[], null]
      told.full = await tell(store, devices, d => waitingMessage(about, pot.holds, next, d.wallet, { fill, msLeft: r.msLeft, usd }), o.send)
    }
  }
  return told
}

export const sender =
  (keys: PushKeys, site: string): Send =>
  (to, { lasts, ...message }) =>
    sendPush(to, message, { keys, site, ttl: lasts })
