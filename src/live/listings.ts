import type { ListingSettings } from '@/engine/listing'
import type { ListingBurn } from './burn-check'
import type { Want } from './want-message'

/**
 * Where listings are kept: other projects' coins, each with its own payout
 * wallet. MongoListings (listings-mongo.ts) in production, MemoryListings here
 * for tests. A listing holds public facts only. Its wallet's key is worked out
 * when it is needed (listing-wallet.ts) and never written down.
 *
 * A listing waits until its $WICK is burned and the chain shows the coin's
 * creator fees going to its wallet. Only the coin's creator can point them
 * there, so until then it does nothing, and whoever may do it can still sign
 * other settings. From then on it is active, round 1 has started, and its
 * settings never change again.
 *
 * Burns are kept apart from listings, by transaction: each counts once, for
 * the coin it names, for good. Nothing that goes wrong later uses one up.
 */
export interface ListingDoc {
  mint: string
  /** The payout wallet's public address, and which secret it was made from. */
  wallet: string
  seedId: string
  /** The coin's own on-chain name and ticker. */
  name: string
  ticker: string
  settings: ListingSettings
  /** Wallets the project named that are never shown in line or paid. */
  team: string[]
  /** Who signed these terms, when, and the signature: anybody can check it. */
  owner: string
  signedAt: number
  signature: string
  /** The $WICK burned to list it, once the chain has shown that. */
  burn: ListingBurn | null
  status: 'waiting' | 'active'
  createdAt: number
  activatedAt: number | null
  /** Until when it counts as one of the coins there is room for. */
  heldUntil: number
  /** The last look at the chain. */
  checkedAt: number
  /** Who controls the coin's creator fees by then. A project can change hands after somebody signed for it. */
  ownerNow: string
  /** Share of the coin's creator fees that goes to the wallet, in hundredths of a percent. */
  shareBps: number
  /** The coin's fee split can never be changed again. */
  locked: boolean
  walletSol: number | null
  /** The creator fees that had come in when they last earned it more time in its place. */
  feesSeen: number
  /** When its last turn in the minute tick began, and when one last ran out of time. */
  turnAt: number
  slowAt: number
}

export type NewListing = Pick<ListingDoc, 'mint' | 'wallet' | 'seedId' | 'name' | 'ticker' | 'settings' | 'team' | 'owner' | 'signedAt' | 'signature'>
export type Seen = Pick<ListingDoc, 'shareBps' | 'locked' | 'walletSol' | 'feesSeen' | 'ownerNow' | 'heldUntil'>

/** A coin whose holders asked for a pot, and how many of them did. */
export interface Wanted {
  mint: string
  name: string
  ticker: string
  n: number
}

/** `locked`: round 1 has started. `stale`: newer terms were signed already. */
export type Saved = 'created' | 'changed' | 'locked' | 'stale'

export interface ListingBook {
  get(mint: string): Promise<ListingDoc | null>
  /** Oldest first. */
  all(status?: ListingDoc['status']): Promise<ListingDoc[]>
  /** Those that hold a place at `now`. */
  holding(now: number): Promise<ListingDoc[]>
  /** Creates the listing, or puts newer terms on one that still waits. Never changes its wallet. */
  save(listing: NewListing, now: number): Promise<Saved>
  /** Starts it: from here its terms are fixed. True for the one call that did. */
  activate(mint: string, now: number): Promise<boolean>
  /** Takes the next look at the chain, if the last one was before `before`. One caller gets it. */
  takeCheck(mint: string, before: number, now: number): Promise<boolean>
  noteSeen(mint: string, seen: Partial<Seen>): Promise<void>
  /** Keeps a burn. `taken` if that transaction already counts for another coin; the same one again changes nothing. */
  addBurn(burn: ListingBurn): Promise<'counted' | 'taken'>
  /** The first burn kept for a coin, whether or not the coin is listed yet. */
  burnFor(mint: string): Promise<ListingBurn | null>
  /** Puts it on the coin's listing, unless that has one. */
  noteBurn(mint: string, burn: ListingBurn, heldUntil: number): Promise<void>
  /** Takes the listing's turn in the tick, if its last began before `before`. One caller gets it. */
  takeTurn(mint: string, before: number, now: number): Promise<boolean>
  noteSlow(mint: string, at: number): Promise<void>
  /** Keeps a holder's signature for a pot. One wallet counts once per coin, however often it signs. */
  addWant(want: Want & { signature: string }, coin: Pick<Wanted, 'name' | 'ticker'>): Promise<{ n: number; first: boolean }>
  /** How many wallets signed for this coin. */
  wants(mint: string): Promise<number>
  /** The coins most wallets signed for, at least `least` of them. */
  mostWanted(least: number, limit: number): Promise<Wanted[]>
  /** Counts one more of something in the current window, and says how many that makes. */
  hit(key: string, windowMs: number, now: number): Promise<number>
  /** How big the whole database is, $WICK's own books included. Null when it won't say. */
  bytes(): Promise<number | null>
  /** What the last tick over all listings did, for the setup check. */
  noteTick(at: number, notes: string[]): Promise<void>
  lastTick(): Promise<{ at: number; notes: string[] } | null>
}

export const newDoc = (l: NewListing, now: number): ListingDoc => ({
  ...l,
  burn: null,
  status: 'waiting',
  createdAt: now,
  activatedAt: null,
  heldUntil: 0,
  checkedAt: 0,
  ownerNow: l.owner,
  shareBps: 0,
  locked: false,
  walletSol: null,
  feesSeen: 0,
  turnAt: 0,
  slowAt: 0,
})

/** What new terms may change on a listing that waits: everything signed, never the wallet. */
export const termsOf = ({ name, ticker, settings, team, owner, signedAt, signature }: NewListing) => ({ name, ticker, settings, team, owner, ownerNow: owner, signedAt, signature })

export class MemoryListings implements ListingBook {
  readonly docs = new Map<string, ListingDoc>()
  readonly burns = new Map<string, ListingBurn>()
  private readonly hits = new Map<string, number>()
  readonly wantsOf = new Map<string, Wanted & { by: Map<string, string> }>()

  async get(mint: string) {
    return structuredClone(this.docs.get(mint) ?? null)
  }
  async all(status?: ListingDoc['status']) {
    return structuredClone([...this.docs.values()].filter(d => !status || d.status === status).sort((a, b) => a.createdAt - b.createdAt))
  }
  async holding(now: number) {
    return (await this.all()).filter(d => d.heldUntil > now)
  }
  async save(listing: NewListing, now: number): Promise<Saved> {
    const doc = this.docs.get(listing.mint)
    if (!doc) {
      this.docs.set(listing.mint, structuredClone(newDoc(listing, now)))
      return 'created'
    }
    if (doc.status !== 'waiting') return 'locked'
    if (doc.signedAt >= listing.signedAt) return 'stale'
    Object.assign(doc, structuredClone(termsOf(listing)))
    return 'changed'
  }
  async activate(mint: string, now: number) {
    const doc = this.docs.get(mint)
    if (doc?.status !== 'waiting') return false
    Object.assign(doc, { status: 'active', activatedAt: now })
    return true
  }
  async takeCheck(mint: string, before: number, now: number) {
    const doc = this.docs.get(mint)
    if (!doc || doc.checkedAt >= before) return false
    doc.checkedAt = now
    return true
  }
  async noteSeen(mint: string, seen: Partial<Seen>) {
    Object.assign(this.docs.get(mint) ?? {}, seen)
  }
  async addBurn(burn: ListingBurn) {
    const known = this.burns.get(burn.signature)
    if (!known) this.burns.set(burn.signature, { ...burn })
    return known && known.mint !== burn.mint ? 'taken' : 'counted'
  }
  async burnFor(mint: string) {
    return [...this.burns.values()].filter(b => b.mint === mint).sort((a, b) => a.at - b.at)[0] ?? null
  }
  async noteBurn(mint: string, burn: ListingBurn, heldUntil: number) {
    const doc = this.docs.get(mint)
    if (doc && !doc.burn) Object.assign(doc, { burn: { ...burn }, heldUntil })
  }
  async takeTurn(mint: string, before: number, now: number) {
    const doc = this.docs.get(mint)
    if (!doc || doc.turnAt >= before) return false
    doc.turnAt = now
    return true
  }
  async noteSlow(mint: string, at: number) {
    Object.assign(this.docs.get(mint) ?? {}, { slowAt: at })
  }
  async addWant({ mint, wallet, signature }: Want & { signature: string }, { name, ticker }: Pick<Wanted, 'name' | 'ticker'>) {
    const doc = this.wantsOf.get(mint) ?? { mint, name, ticker, n: 0, by: new Map<string, string>() }
    this.wantsOf.set(mint, doc)
    const first = !doc.by.has(wallet)
    if (first) doc.by.set(wallet, signature)
    Object.assign(doc, { name, ticker, n: doc.by.size })
    return { n: doc.n, first }
  }
  async wants(mint: string) {
    return this.wantsOf.get(mint)?.n ?? 0
  }
  async mostWanted(least: number, limit: number) {
    return [...this.wantsOf.values()].filter(w => w.n >= least).sort((a, b) => b.n - a.n).slice(0, limit).map(({ mint, name, ticker, n }) => ({ mint, name, ticker, n }))
  }
  async hit(key: string, windowMs: number, now: number) {
    const id = `${key}:${Math.floor(now / windowMs)}`
    const n = (this.hits.get(id) ?? 0) + 1
    this.hits.set(id, n)
    return n
  }
  size: number | null = null
  async bytes() {
    return this.size
  }
  private ticked: { at: number; notes: string[] } | null = null
  async noteTick(at: number, notes: string[]) {
    this.ticked = { at, notes: [...notes] }
  }
  async lastTick() {
    return this.ticked
  }
}
