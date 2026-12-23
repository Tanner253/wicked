import 'server-only'
import { createHmac } from 'node:crypto'
import { DEFAULT_SETTINGS, LISTING_BURN_WICK, parseSettings } from '@/engine/listing'
import { isAddress, signatureIn } from './address'
import { BurnReader, readBurn, type BurnSource, type ListingBurn } from './burn-check'
import { RawRpc, SolanaChain } from './chain'
import { firstRoundStart, roundAt, roundEnd } from './clock'
import { CoinReader, shareOf, type CoinFacts, type CoinSource } from './coin-check'
import { alertOn } from './alerts'
import { errorText, hideSecrets } from './errors'
import type { Problem } from './health'
import { CLOCK_AHEAD_MS, MAX_TEAM, SIGNATURE_GOOD_MS, listingMessage } from './listing-message'
import { MIN_SHARE_BPS, hueOf, type CoinLook, type ListedToken, type ListingProgress, type PublicListing, type Wanting } from './listing-public'
import { openWallet, signedBy } from './listing-wallet'
import { NOT_LIVE_YET, configFor, listingsConfig, needsBurn, shut, type ListingsConfig } from './listings-config'
import { MongoListings } from './listings-mongo'
import type { ListingBook, ListingDoc, Wanted } from './listings'
import { imitates } from './look-alike'
import { INGEST_MARGIN_MS } from './mature'
import { MongoStore } from './mongo'
import { isWallet, type RawTransaction } from './parse'
import { closeOf } from './prices'
import { PAYOUT_WALLET } from './public'
import { NO_ROOM, TOO_MUCH, getLive, liveReceipt, problems, roundOf, snapshot, tick, type Live, type LiveRound, type Turn } from './server'
import type { LiveSnapshot } from './snapshot'
import { FINAL_STATUSES, type LiveMeta, type LiveStore } from './store'
import { rulesNow } from './vote'
import { wantMessage } from './want-message'

/**
 * Other projects' coins. Each one runs on everything $WICK runs on (server.ts:
 * the ledger, the rounds, settlement), with books and a payout wallet of its
 * own. This file is what is new with many: letting a project in, noticing that
 * its fees have arrived, and sharing the minute between all of them.
 */

/** Something the person asking can be told as it is. Anything else is only ever "try again". */
export class Refused extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message)
  }
}

const MIN = 60_000
const DAY = 24 * 60 * MIN

/** Looks at coins, signatures sent in, and burns handed out: by one address, and by everybody together. */
const LOOKS = { window: MIN, each: 20, all: 1_200 }
const SIGNINGS = { window: 10 * MIN, each: 10, all: 6_000 }
/** Those by a wallet that does control its coin. Counted apart, so signatures by anybody else can't use these up. */
const OWNERS = { window: 10 * MIN, each: 10, all: 600 }
/** Holders asking for a pot. Each costs two looks at the chain. */
const WANTS = { window: 10 * MIN, each: 10, all: 1_200 }
const BUILDS = { window: 10 * MIN, each: 20, all: 1_200 }
/** Transactions pointed at as a burn. A page asks every five seconds until its burn is final. No limit for everybody together: any signature would use it up, and then nobody's burn could be counted. */
const CHECKS = { window: 10 * MIN, each: 240, all: Infinity }

/** How long a coin keeps its place once its $WICK is burned, and after its creator fees stop coming. */
const PLACE_MS = 7 * DAY
/** Creator fees that earn a running coin another week in its place, in SOL. */
const FEES_THAT_COUNT = 0.01
/** How often a running coin that lost its place still has a turn: often enough that a round has more than one try before the next one ends. */
const RESTING_MS = 5 * MIN
/** Transactions looked at in one search for a coin's burn. Each is read once. */
const BURNS_READ = 25
/** How long the tick looks for the burn of a listing nobody has open: whoever signed the terms may have burned and closed the page. */
const BURN_LOOK_MS = 60 * MIN
/** Most SOL one buyback spends: a listing may have saved up its share since before $WICK was live. */
const MAX_BUY_SOL = 0.5

/** How fresh the chain facts on a listing's page are. */
const WAITING_FRESH_MS = 8_000
const ACTIVE_FRESH_MS = 60_000
/** The list of active coins, kept in this instance's memory: an address nobody listed costs no read. */
const LIST_FRESH_MS = 10_000

/** The minute, shared. Vercel ends the function at 60 seconds. */
const TICK_LAST_START_MS = 40_000
const TICK_END_MS = 54_000
/** Listings served at once, and how many of those may be coins that keep running out of time. */
const LANES = 6
const SLOW_LANES = 2
const SLOW_FOR_MS = 10 * MIN
/** What one coin gets. After it, its lane goes on to the next coin, whatever it is still waiting for. */
const COIN_MS = 20_000
const TURN = { pollMs: 8_000, retryMs: 6_000 }
const ALERT_AFTER_MS = 35_000
/** Two ticks that start this close together are one minute's, and a coin gets one turn from them. */
const ANOTHER_TICK_MS = 5_000
/** Signatures a coin needs before it is shown to people who didn't look for it. */
const WANTED_FROM = 3
/** Waiting listings looked at in one minute. An old one is looked at once an hour. */
const LOOKS_PER_TICK = 12
const LOOKING_MS = 10_000

export interface ListingDeps {
  config: ListingsConfig
  book: ListingBook
  coins: CoinSource
  /** Null until $WICK is live: there is nothing to burn before that. */
  burns: BurnSource | null
  /** Opens an active listing's books and wallet. */
  open: (doc: ListingDoc) => Promise<Live>
  /** Tells the operator what is wrong, over all listings. Each problem once every few hours. */
  alert?: (problems: Problem[]) => Promise<string[]>
  now?: () => number
  sleep?: (ms: number) => Promise<unknown>
}

export interface CatalogEntry {
  token: ListedToken
  snapshot: LiveSnapshot
}

export class Listings {
  private readonly opened = new Map<string, Promise<Live>>()
  private list: { at: number; docs: Promise<ListingDoc[]> } | null = null
  /** Transactions that were looked at and are no burn for the coin. */
  private readonly notBurns = new Set<string>()
  /** Listings start one after the other here, so two can't both take the last place. */
  private starting: Promise<unknown> = Promise.resolve()
  private readonly now: () => number
  private readonly sleep: (ms: number) => Promise<unknown>

  constructor(private readonly d: ListingDeps) {
    this.now = d.now ?? Date.now
    this.sleep = d.sleep ?? (ms => new Promise(r => setTimeout(r, ms)))
  }

  get config() {
    return this.d.config
  }

  // --- Letting a project in ---

  /** Who may list this coin here at all, before the chain is asked anything. */
  private entry(mint: unknown): string {
    const { config } = this.d
    if (typeof mint !== 'string' || !isAddress(mint)) throw new Refused('That isn’t a Solana address.')
    const no = shut(config, mint)
    if (no) throw new Refused(no.why, no.status)
    return mint
  }

  /**
   * Counts a try. What one address does past its own limit isn't counted for
   * everybody, and neither is what `real` turns down, so a few addresses
   * sending junk can't shut the door on the rest.
   */
  private async limit<T = void>(kind: string, { window, each, all }: typeof LOOKS, caller: string, real?: () => T | Promise<T>): Promise<T> {
    const now = this.now()
    const tooMany = () => new Refused(`Too many tries. Wait ${window === MIN ? 'a minute' : 'ten minutes'} and try again.`, 429)
    if ((await this.d.book.hit(`${kind}:${caller}`, window, now)) > each) throw tooMany()
    const it = (await real?.()) as T
    if (all < Infinity && (await this.d.book.hit(kind, window, now)) > all) throw tooMany()
    return it
  }

  /** Why the coin can't be listed, going by the chain and by who else is here. */
  private problemWith(facts: CoinFacts, listing: ListingDoc | null): string | null {
    if (facts.problem) return facts.problem
    if (imitates(facts.name, facts.ticker)) return 'This coin’s name or ticker looks like the one of the coin this site runs on, so it can’t be listed here.'
    if (facts.split?.locked && !(listing && shareOf(facts, listing.wallet) > 0)) return 'This coin’s fee split on pump.fun is locked, so its fees can’t be pointed anywhere new.'
    return null
  }

  /** What somebody who pastes an address sees: the coin, whether it can be listed, and its listing if it has one. */
  async look(mint: unknown, caller: string): Promise<CoinLook> {
    const address = this.entry(mint)
    await this.limit('look', LOOKS, caller)
    const burnNeeded = needsBurn(this.d.config, address)
    const listing = await this.d.book.get(address)
    if (listing) {
      const { name, ticker, owner } = listing
      return { coin: { mint: address, name, ticker, owner }, problem: null, burnNeeded, listing: await this.publicOf(await this.refresh(listing)), wants: await this.d.book.wants(address) }
    }
    const [facts, full, wants] = await Promise.all([this.d.coins.coin(address), this.full(address), this.d.book.wants(address)])
    return { coin: facts.owner ? { mint: address, name: facts.name, ticker: facts.ticker, owner: facts.owner } : null, problem: this.problemWith(facts, null) ?? (full ? FULL : null), burnNeeded, listing: null, wants }
  }

  // --- Holders who ask for a pot ---

  /** Counts a holder who wants a pot for a coin that isn't here yet. The signature proves the wallet, the chain proves the bag. */
  async want(mint: unknown, input: Record<string, unknown>, caller: string): Promise<Wanting> {
    const { config, book, coins } = this.d
    const address = this.entry(mint)
    const { wallet, signature, at } = input
    if (typeof wallet !== 'string' || !isAddress(wallet) || typeof signature !== 'string' || typeof at !== 'number' || !Number.isSafeInteger(at)) throw new Refused('The signature is missing.')
    const now = this.now()
    await this.limit('want', WANTS, caller, () => {
      if (at < now - SIGNATURE_GOOD_MS || at > now + CLOCK_AHEAD_MS) throw new Refused('That signature is too old, or your clock was off. Sign again.')
      if (!signedBy(wallet, wantMessage({ site: config.site, mint: address, wallet, at }), signature)) throw new Refused('That signature doesn’t match this coin and wallet. Sign again.')
    })
    if ((await book.get(address))?.status === 'active') throw new Refused('This coin is on Wicked already. Reload the page to see its pot.', 409)
    const [facts, bag] = await Promise.all([coins.coin(address), coins.bag(wallet, address)])
    const problem = this.problemWith(facts, null)
    if (problem) throw new Refused(problem)
    if (facts.owner === wallet) throw new Refused('That wallet controls this coin’s creator fees. It doesn’t have to ask: it can list the coin itself.', 409)
    const least = DEFAULT_SETTINGS.minBalance
    if (bag < least) throw new Refused(`That wallet holds less than ${least.toLocaleString('en-US')} $${facts.ticker}, so a pot couldn’t pay it. Sign with the wallet that holds yours.`, 403)
    if ((await spaceUsed(book, config, now)) >= NEARLY) throw new Refused('There is no room for more signatures right now. Try again tomorrow.', 503)
    return book.addWant({ mint: address, wallet, at, signature }, facts)
  }

  wants(mint: string): Promise<number> {
    return this.d.book.wants(mint)
  }

  /** The coins most holders ask for, without those that are here already or were taken off. */
  async mostWanted(limit: number): Promise<Wanted[]> {
    const [found, here] = await Promise.all([this.d.book.mostWanted(WANTED_FROM, limit * 3), this.active()])
    return found.filter(w => !this.d.config.blocked.has(w.mint) && !here.some(l => l.mint === w.mint)).slice(0, limit)
  }

  /**
   * Creates a listing, or changes the terms of one that hasn't started. What
   * comes in is untrusted: only the terms, a signature over exactly those
   * terms, and what the chain says about the signer count.
   */
  async create(input: unknown, caller: string): Promise<PublicListing> {
    const { config, book, coins } = this.d
    const body = (input && typeof input === 'object' && !Array.isArray(input) ? input : {}) as Record<string, unknown>
    const mint = this.entry(body.mint)
    const { settings, errors } = parseSettings(body.settings)
    if (errors.length) throw new Refused(errors[0])
    const team = this.team(body.team)
    const { signer, signature, signedAt } = body
    if (typeof signer !== 'string' || !isAddress(signer) || typeof signature !== 'string' || typeof signedAt !== 'number' || !Number.isSafeInteger(signedAt)) throw new Refused('The signature is missing.')
    const now = this.now()
    await this.limit('sign', SIGNINGS, caller, () => {
      if (signedAt < now - SIGNATURE_GOOD_MS || signedAt > now + CLOCK_AHEAD_MS) throw new Refused('That signature is too old, or your clock is off. Sign again.')
      if (!signedBy(signer, listingMessage({ site: config.site, mint, settings, team, signedAt }), signature)) throw new Refused('That signature doesn’t match these settings. Sign again.')
    })

    const [before, facts, paid] = await Promise.all([book.get(mint), coins.coin(mint), book.burnFor(mint)])
    const problem = this.problemWith(facts, before)
    if (problem) throw new Refused(problem)
    if (facts.owner !== signer) throw new Refused(`Only ${facts.owner} can list this coin: it is the wallet that controls the coin’s creator fees. Switch to it and sign again.`, 403)
    await this.limit('owner', OWNERS, mint)
    if (before?.status === 'active') throw new Refused('This coin is listed and its rounds have started, so its settings are fixed.', 409)
    // Everything that could still turn it away comes before the burn. Once that is made, a full house only means waiting.
    if (!paid && (await this.full(mint))) throw new Refused(FULL, 503)
    await this.usable(before)

    // A listing keeps the wallet it was given. The creator may have pointed the fees at it already.
    const seed = config.seeds.current!
    const { wallet, seedId } = before ?? { wallet: seed.walletFor(mint).publicKey.toBase58(), seedId: seed.id }
    const saved = await book.save({ mint, wallet, seedId, name: facts.name, ticker: facts.ticker, settings, team, owner: signer, signedAt, signature }, now)
    if (saved === 'locked') throw new Refused('This coin’s rounds have just started, so its settings are fixed.', 409)
    const doc = (await book.get(mint))!
    if (saved === 'stale' && doc.signature !== signature) throw new Refused('Newer settings were signed for this coin already.', 409)
    if (paid) await book.noteBurn(mint, paid, now + PLACE_MS)
    else if (!needsBurn(config, mint)) await book.noteSeen(mint, { heldUntil: now + PLACE_MS })
    return this.publicOf(await this.refresh((await book.get(mint)) ?? doc))
  }

  private team(input: unknown): string[] {
    if (input == null) return []
    if (!Array.isArray(input) || input.some(w => typeof w !== 'string' || !isAddress(w))) throw new Refused('Every team wallet must be a Solana address.')
    const team = [...new Set(input as string[])]
    if (team.length > MAX_TEAM) throw new Refused(`Name at most ${MAX_TEAM} team wallets.`)
    return team
  }

  /** The other coins that hold a place. */
  private async holding(mint: string): Promise<ListingDoc[]> {
    return (await this.d.book.holding(this.now())).filter(l => l.mint !== mint && !this.d.config.blocked.has(l.mint))
  }

  /**
   * Whether every place is held by some other coin, so nobody should burn for
   * this one yet. A place is held from the burn on, and for as long as the
   * coin's fees keep coming: signing alone is free, so it holds nothing.
   */
  private async full(mint: string): Promise<boolean> {
    // Nobody burns for a place whose trades there would soon be no room for.
    return (await this.holding(mint)).length >= this.d.config.max || (await spaceUsed(this.d.book, this.d.config, this.now())) >= NEARLY
  }

  /**
   * Whether a coin that has burned still has to wait. More can burn than there
   * are places, because a burn takes a moment, or is made without asking. Then
   * the first ones to burn go first: later ones never keep an earlier one out.
   * Two servers could each start one at the same moment and end up one over,
   * which costs a little time and nothing else.
   */
  private async waits(doc: ListingDoc): Promise<boolean> {
    const since = (l: ListingDoc) => l.burn?.at ?? l.createdAt
    const first = (l: ListingDoc) => l.status === 'active' || since(l) < since(doc) || (since(l) === since(doc) && l.mint < doc.mint)
    return (await this.holding(doc.mint)).filter(first).length >= this.d.config.max
  }

  /** Never sends a project on to burn, or to share its fees, while a wallet that was made here can't be opened. */
  private async usable(listing: ListingDoc | null) {
    const { book, config } = this.d
    if (listing ? !this.opens(listing) : (await book.all()).some(l => !config.seeds.all.some(s => s.id === l.seedId))) throw new Refused('Listings are paused while we fix a setting. Try again later.', 503)
  }

  private opens(listing: ListingDoc): boolean {
    try {
      return openWallet(this.d.config.seeds, listing) != null
    } catch {
      return false
    }
  }

  // --- The burn ---

  /** The burn for a coin, ready for one wallet to sign. Asks everything again first: a burn can't be taken back. */
  async burnTx(mint: unknown, from: unknown, caller: string): Promise<{ transaction: string }> {
    const address = this.entry(mint)
    if (typeof from !== 'string' || !isWallet(from)) throw new Refused('That isn’t a wallet’s address.')
    const { book, coins, burns } = this.d
    const enough = () => new Refused('Nothing more has to be burned for this coin.', 409)
    if (!needsBurn(this.d.config, address)) throw enough()
    if (!burns) throw new Refused(NOT_LIVE_YET, 503)
    const doc = await this.limit('burn', BUILDS, caller, async () => {
      const [doc, paid] = await Promise.all([book.get(address), book.burnFor(address)])
      if (!doc) throw new Refused('Sign this coin’s settings first. Nothing has to be burned before that.', 409)
      if (paid || doc.burn || doc.status === 'active') throw enough()
      return doc
    })
    const facts = await coins.coin(address)
    const problem = this.problemWith(facts, doc)
    if (problem) throw new Refused(problem)
    if (facts.owner !== doc.owner) throw new Refused('This coin’s creator fees are controlled by another wallet now. That one has to sign the settings first.', 409)
    if (await this.full(address)) throw new Refused(FULL, 503)
    await this.usable(doc)
    // One that was sent a moment ago, from another device or by a page that didn't stay to say so.
    const { burn, coming } = await this.findBurn(doc, true)
    if (burn) throw new Refused('This coin’s burn is on the chain already. Nothing more has to be burned.', 409)
    if (coming) throw new Refused('A burn for this coin is on its way already. It counts by itself, usually within a minute.', 409)
    const built = await burns.build(from, address, doc.wallet)
    if (built.transaction == null) throw new Refused(built.problem)
    return { transaction: built.transaction }
  }

  /**
   * Counts a burn somebody points at, by its transaction. Only what the chain
   * says about that transaction matters, so anybody may send it. It is kept for
   * the coin it names even when the listing isn't there yet, or can't go on.
   * Null while the transaction isn't final.
   */
  async credit(mint: unknown, signature: unknown, caller: string): Promise<{ listing: PublicListing | null } | null> {
    const { config, burns } = this.d
    if (typeof mint !== 'string' || !isAddress(mint)) throw new Refused('That isn’t a Solana address.')
    const sig = typeof signature === 'string' ? signatureIn(signature) : null
    if (!sig) throw new Refused('That isn’t a transaction. Paste its signature, or its link on Solscan.')
    if (!needsBurn(config, mint)) throw new Refused('Nothing has to be burned for this coin.', 409)
    if (!burns) throw new Refused(NOT_LIVE_YET, 503)
    // While nobody can list, only a coin that signed before has a use for it. A burn stays on the chain, so it can be shown later just as well.
    const no = shut(config, mint)
    if (no && !(await this.d.book.get(mint))) throw new Refused(no.why, no.status)
    await this.limit('check', CHECKS, caller)
    const tx = await burns.transaction(sig)
    if (!tx) return null
    const { burn, problem } = readBurn(tx, config.burnMint!, await burns.decimals(), mint)
    if (!burn) throw new Refused(problem)
    if (burn.signature !== sig) throw new Error('the RPC answered with another transaction')
    await this.keep(burn)
    return { listing: await this.status(mint) }
  }

  private async keep(burn: ListingBurn) {
    const { book } = this.d
    if ((await book.addBurn(burn)) === 'taken') throw new Refused('This transaction was already used to list another coin.', 409)
    await book.noteBurn(burn.mint, burn, this.now() + PLACE_MS)
  }

  /**
   * Finds a listing's burn without being told: kept already, or named on the
   * chain. The burns made here name the coin's payout wallet, so nothing is
   * lost if the page is closed before it could say which transaction it was.
   * `early` also says whether one is there that isn't final yet.
   */
  private async findBurn(doc: ListingDoc, early = false): Promise<{ burn: ListingBurn | null; coming: boolean }> {
    const { book, burns, config } = this.d
    let burn = await book.burnFor(doc.mint)
    let coming = false
    if (!burn && burns && config.burnMint) {
      if (this.notBurns.size > 20_000) this.notBurns.clear()
      const id = (sig: string) => `${doc.mint}:${sig}`
      const unread = (await burns.naming(doc.wallet, doc.mint)).filter(sig => !this.notBurns.has(id(sig)))
      for (const sig of unread.slice(0, BURNS_READ)) {
        const read = async (tx: RawTransaction) => readBurn(tx, config.burnMint!, await burns.decimals(), doc.mint).burn
        const tx = await burns.transaction(sig)
        if (tx) {
          burn = await read(tx)
          if (burn) break
          this.notBurns.add(id(sig))
        } else if (early) {
          const soon = await burns.transaction(sig, true)
          coming ||= soon != null && (await read(soon)) != null
        }
      }
    }
    if (burn) await this.keep(burn)
    return { burn, coming }
  }

  // --- Watching the chain ---

  /** A listing's page: what the chain said a moment ago, looked at again if that is too long ago. */
  async status(mint: unknown): Promise<PublicListing | null> {
    if (typeof mint !== 'string' || !isAddress(mint) || this.d.config.blocked.has(mint)) return null
    const doc = await this.d.book.get(mint)
    return doc && this.publicOf(await this.refresh(doc))
  }

  /** Looks at the chain if nobody has for a while, and starts the listing once its $WICK is burned and its fees come in. */
  private async refresh(doc: ListingDoc): Promise<ListingDoc> {
    const { book, coins, config } = this.d
    const now = this.now()
    const fresh = doc.status === 'active' ? ACTIVE_FRESH_MS : WAITING_FRESH_MS
    if (doc.checkedAt >= now - fresh || !(await book.takeCheck(doc.mint, now - fresh, now))) return doc
    const missing = doc.status === 'waiting' && !doc.burn && needsBurn(config, doc.mint)
    const [facts, sol, found] = await Promise.allSettled([coins.coin(doc.mint), coins.sol(doc.wallet), missing ? this.findBurn(doc) : null])
    const shareBps = facts.status === 'fulfilled' ? shareOf(facts.value, doc.wallet) : doc.shareBps
    const seen = {
      ...(facts.status === 'fulfilled' ? { shareBps, locked: facts.value.split?.locked ?? false, ownerNow: facts.value.owner ?? doc.ownerNow } : {}),
      ...(sol.status === 'fulfilled' ? { walletSol: sol.value } : {}),
    }
    await book.noteSeen(doc.mint, seen)
    const burn = doc.burn ?? (found.status === 'fulfilled' ? (found.value?.burn ?? null) : null)
    const next = { ...doc, ...seen, burn, checkedAt: now }
    if (doc.status === 'active' || facts.status === 'rejected' || facts.value.problem || config.blocked.has(doc.mint)) return next
    if (shareBps < MIN_SHARE_BPS || (needsBurn(config, doc.mint) && !burn)) return next
    // Only the terms of whoever controls the coin now: it may have changed hands since they were signed.
    if (facts.value.owner !== doc.owner) return next
    // Never start one whose wallet can't be opened: its pot would fill with nobody able to pay it out.
    openWallet(config.seeds, doc)
    const start = this.starting.then(async () => {
      if (!(await this.waits(next)) && (await book.activate(doc.mint, now))) this.list = null
      // One that is ready and has to wait keeps its turn in the line, however long that takes.
      await book.noteSeen(doc.mint, { heldUntil: now + PLACE_MS })
    })
    this.starting = start.catch(() => undefined)
    await start
    return (await book.get(doc.mint)) ?? next
  }

  // --- The coins that run ---

  /** Every active listing, oldest first. */
  active(): Promise<ListingDoc[]> {
    const now = this.now()
    if (!this.list || now - this.list.at > LIST_FRESH_MS) {
      const docs = this.d.book.all('active').then(all => all.filter(l => !this.d.config.blocked.has(l.mint)))
      const list = { at: now, docs }
      this.list = list
      docs.catch(() => {
        if (this.list === list) this.list = null
      })
    }
    return this.list.docs
  }

  private async find(mint: string) {
    return (await this.active()).find(l => l.mint === mint) ?? null
  }

  private openDoc(doc: ListingDoc): Promise<Live> {
    let live = this.opened.get(doc.mint)
    if (!live) {
      live = this.d.open(doc)
      this.opened.set(doc.mint, live)
      live.catch(() => this.opened.delete(doc.mint))
    }
    return live
  }

  /** An active listing's services, the same as the site's own coin has. Null for any other address. */
  async live(mint: string): Promise<Live | null> {
    const doc = await this.find(mint)
    return doc && this.openDoc(doc)
  }

  async token(mint: string): Promise<ListedToken | null> {
    const doc = await this.find(mint)
    return doc && tokenOf(doc)
  }

  /** How a running listing pays, and whether it does yet, for its share card. */
  async paysBy(mint: string) {
    const doc = await this.find(mint)
    return doc && { settings: doc.settings, payouts: this.paying() }
  }
  private paying = () => this.d.config.payoutsEnabled && this.d.config.errors.length === 0

  /** Every active listing at a glance, for the lists. One that fails, or takes too long, is left out until it answers. */
  async catalog(): Promise<CatalogEntry[]> {
    const docs = await this.active()
    const one = async (doc: ListingDoc): Promise<CatalogEntry> => ({ token: tokenOf(doc), snapshot: glance(await snapshot(await this.openDoc(doc))) })
    const got = await Promise.allSettled(docs.map(doc => within(one(doc), 8_000)))
    return got.flatMap(x => (x.status === 'fulfilled' ? [x.value] : []))
  }

  // --- The minute ---

  /**
   * One minute of every listing: looks at those that wait, then gives each
   * active one its turn. Turns run side by side, longest unserved first. A coin
   * that is out of time loses its lane, and from then on shares two of them
   * with others like it, so slow or spammed coins can't hold up the rest. Its
   * work goes on beside them until the minute is over. What is unfinished then
   * is safe to leave: every step is stored before it is sent, and the next turn
   * goes on from there.
   */
  async tick(): Promise<string[]> {
    const { book, config } = this.d
    const started = this.now()
    const notes: string[] = []
    const all = (await book.all()).filter(l => !config.blocked.has(l.mint))
    if (all.length === 0) {
      // So /api/live/status shows that the minute runs before the first project needs it. While sign-up is closed, nothing is written.
      if (config.open !== 'closed') await book.noteTick(started, notes)
      return notes
    }

    await within(this.lookAt(all, started, notes), LOOKING_MS, this.sleep).catch(() => undefined)

    // Rounds end on the quarter hour, and none can be paid before its last trades are in: wait for that once, together.
    const margin = firstRoundStart(started, 15) + INGEST_MARGIN_MS + 500 - this.now()
    const queue = (await book.all('active'))
      .filter(l => !config.blocked.has(l.mint) && (!resting(l, started) || started - l.turnAt >= RESTING_MS))
      // Those that hold a place first, then the one whose last turn is longest ago.
      .sort((a, b) => Number(resting(a, started)) - Number(resting(b, started)) || a.turnAt - b.turnAt)
    if (queue.length > 0 && margin > 0) await this.sleep(margin)

    const unfinished = new Set<Promise<unknown>>()
    const isSlow = (l: ListingDoc) => started - l.slowAt < SLOW_FOR_MS
    let slowNow = 0
    const next = (): ListingDoc | undefined => {
      const i = queue.findIndex(l => !isSlow(l))
      if (i >= 0) return queue.splice(i, 1)[0]
      return slowNow < SLOW_LANES ? queue.shift() : undefined
    }
    const lane = async () => {
      for (let doc = next(); doc && this.now() - started < TICK_LAST_START_MS; doc = next()) {
        const slow = isSlow(doc)
        if (slow) slowNow++
        try {
          await this.turn(doc, started, notes, unfinished)
        } catch (err) {
          notes.push(`${doc.ticker}: ${errorText(err)}`)
        } finally {
          if (slow) slowNow--
        }
      }
    }
    const lanes = Promise.all(Array.from({ length: LANES }, lane))
    // One message for all of them, sent early enough that the end of the function can't cut it off.
    const alerts = Promise.race([lanes, this.sleep(ALERT_AFTER_MS)])
      .then(async () => // That the tick was away can't be news from the tick itself.
        this.d.alert?.((await this.problems()).filter(p => p.id !== 'listings:tick')))
      .then(sent => void (sent?.length && notes.push(`alerted: ${sent.join(', ')}`)))
      .catch(err => void notes.push(`alerts: ${errorText(err)}`))
    await Promise.all([lanes, alerts])
    // The function may be frozen the moment this returns, so what still runs gets the rest of the minute.
    const left = started + TICK_END_MS - this.now()
    if (unfinished.size > 0 && left > 0) await within(Promise.allSettled(unfinished), left, this.sleep).catch(() => undefined)
    await book.noteTick(started, notes.slice(-40))
    return notes
  }

  private async turn(doc: ListingDoc, started: number, notes: string[], unfinished: Set<Promise<unknown>>) {
    const from = this.now()
    // Compared with when this tick began: right after 0:00 turns start twenty seconds into the minute, and that must not cost a coin its next one.
    if (!(await this.d.book.takeTurn(doc.mint, started - ANOTHER_TICK_MS, from))) return
    const ms = Math.min(COIN_MS, started + TICK_END_MS - from)
    const turn: Turn = { ...TURN, by: from + ms * 0.7 }
    const work = this.openDoc(doc).then(async live => {
      await tick(live, turn)
      await this.renew(doc, live)
    })
    unfinished.add(work)
    // It goes on by itself after its time is up, and may still fail then.
    work.catch(() => undefined).finally(() => unfinished.delete(work))
    try {
      await within(work, ms, this.sleep)
    } catch (err) {
      if (!(err instanceof OutOfTime)) throw err
      await this.d.book.noteSlow(doc.mint, this.now())
      notes.push(`${doc.ticker}: out of time, goes on next minute`)
    }
  }

  /**
   * A running coin keeps its place for as long as creator fees come in, and for
   * a week after. Most coins are dead within days, with their fees still
   * pointed here, and those must not keep others out. One that comes back to
   * life gets a place again if there is one.
   */
  private async renew(doc: ListingDoc, live: Live) {
    const now = this.now()
    const minutes = live.config.rules.roundMinutes
    const meta = await live.store.meta(firstRoundStart(now, minutes), minutes)
    const feesSeen = meta.feesSol + meta.pendingFeesSol
    if (feesSeen < doc.feesSeen + FEES_THAT_COUNT || stopped(meta)) return
    if (resting(doc, now) && (await this.full(doc.mint))) return
    await this.d.book.noteSeen(doc.mint, { feesSeen, heldUntil: now + PLACE_MS })
  }

  /**
   * So a listing starts even if nobody has its page open. Those that burned first, then the longest unlooked-at; an old one once an hour.
   * So is a running one: whoever controls its fees by now is never paid from its pot.
   */
  private async lookAt(docs: ListingDoc[], now: number, notes: string[]) {
    // Signing is free, so a listing without its burn is only looked at for as long as somebody may be at it.
    const paid = (l: ListingDoc) => l.burn != null || !needsBurn(this.d.config, l.mint)
    const due = docs
      .filter(l => (paid(l) || now - l.signedAt < BURN_LOOK_MS) && l.checkedAt < now - (l.status === 'waiting' && now - Math.max(l.createdAt, l.burn?.at ?? 0) < DAY ? 45_000 : 60 * MIN))
      .sort((a, b) => Number(paid(b)) - Number(paid(a)) || a.checkedAt - b.checkedAt)
    await Promise.all(
      due.slice(0, LOOKS_PER_TICK).map(async l => {
        try {
          if ((await this.refresh(l)).status === 'active' && l.status === 'waiting') notes.push(`${l.ticker}: its creator fees arrive, so round 1 has started`)
        } catch (err) {
          notes.push(`${l.ticker}: ${errorText(err)}`)
        }
      }),
    )
  }

  /** What needs the operator, over all listings. What only the project can fix is never urgent here. */
  async problems(): Promise<Problem[]> {
    const { config, book } = this.d
    const [all, last] = await Promise.all([book.all(), book.lastTick()])
    const known = all.filter(l => !config.blocked.has(l.mint))
    const docs = known.filter(l => l.status === 'active')
    // A waiting coin's page tells its project where to send fees, so a wallet nobody can open matters there just as much.
    const lost = known.filter(l => !this.opens(l))
    const quiet = this.now() - (last?.at ?? Math.min(...docs.map(l => l.activatedAt ?? Infinity)))
    const full = docs.length || config.open !== 'closed' ? await spaceUsed(book, config, this.now()) : 0
    const shared: Problem[] = [
      ...(full >= NEARLY ? [{ id: 'listings:room', urgent: true, text: `The database is ${Math.round(full * 100)}% of the way to LISTINGS_DB_MB. ${full >= 1 ? 'Listings have stopped, so $WICK’s own rounds keep their room.' : 'At 100% listings stop, so $WICK’s own rounds keep their room.'} Move to a bigger database plan, then raise it.` }] : []),
      ...config.missing.filter(text => docs.length === 0 || !config.errors.includes(text)).map(text => ({ id: 'listings:closed', urgent: false, text: `Listings aren’t open the way they should be: ${text}.` })),
      ...(docs.length ? config.errors.map(text => ({ id: 'listings:setup', urgent: true, text: `No listing is paid: ${text}.` })) : []),
      ...(lost.length ? [{ id: 'listings:seed', urgent: true, text: `${lost.length} listing(s) can’t be paid: LISTING_WALLET_SEED is missing, is not the secret their wallets were made with, or their record was changed.` }] : []),
      ...(docs.length && quiet > 5 * MIN ? [{ id: 'listings:tick', urgent: true, text: 'The minute ping for listings (/api/live/listings/tick) has not arrived for over five minutes. Check Settings > Cron Jobs in Vercel.' }] : []),
    ]
    const each = await Promise.allSettled(
      docs.map(async l => {
        const live = await this.openDoc(l)
        const [found, over] = [await problems(live), stopped(await live.store.meta(this.now()))]
        // One message for a coin that has stopped, instead of a new one for every round it can't settle.
        if (over) found.push({ id: 'stopped', urgent: false, text: `Its rounds have stopped: ${over}. Its pot waits.` })
        // Said once above, for all of them.
        return found.filter(p => p.id !== 'settings' && p.id !== 'chain' && !((over || resting(l, this.now())) && LATE.test(p.id))).map(p => ({ id: `${l.mint}:${p.id}`, urgent: p.urgent && !THEIRS.has(p.id), text: `$${l.ticker} (listing): ${inTheirWords(p)}` }))
      }),
    )
    return [...shared, ...each.flatMap((x, i) => (x.status === 'fulfilled' ? x.value : [{ id: `${docs[i].mint}:down`, urgent: true, text: `$${docs[i].ticker} (listing): its books can’t be opened.` }]))]
  }

  lastTick() {
    return this.d.book.lastTick()
  }

  /** For the setup check: which settings are there and what is missing. Never a secret. */
  async overview() {
    const { config, book } = this.d
    const [all, last, found] = await Promise.all([book.all(), book.lastTick(), this.problems()])
    return {
      open: config.open === 'test' ? { onlyFor: [...config.testMints] } : config.open === 'open',
      missing: config.missing,
      LISTING_WALLET_SEED: config.seeds.current != null,
      LISTING_PAYOUTS_ENABLED: config.payoutsEnabled,
      places: config.max,
      databaseFull: `${Math.round((await spaceUsed(book, config, this.now())) * 100)}%`,
      active: all.filter(l => l.status === 'active').length,
      waiting: all.filter(l => l.status === 'waiting').length,
      blocked: [...config.blocked],
      problems: found.map(p => p.text),
      lastTick: last && { at: new Date(last.at).toISOString(), notes: last.notes },
    }
  }

  // --- What everybody may see ---

  private async publicOf(doc: ListingDoc): Promise<PublicListing> {
    const { config } = this.d
    const { mint, name, ticker, wallet, owner, ownerNow, team, settings, signedAt, signature, burn, status, activatedAt, shareBps, locked, walletSol, checkedAt } = doc
    return {
      mint, name, ticker, owner, team, settings, signedAt, signature, status, activatedAt, shareBps, locked, walletSol, checkedAt,
      wallet: this.opens(doc) ? wallet : null,
      newOwner: ownerNow === owner ? null : ownerNow,
      burn: { needed: needsBurn(config, mint), amount: LISTING_BURN_WICK, done: burn && { signature: burn.signature, amount: burn.amount, by: burn.by, at: burn.at } },
      queued: status === 'waiting' && (await (burn || !needsBurn(config, mint) ? this.waits(doc) : this.full(mint))),
      payouts: this.paying(),
      maxEvents: config.maxEvents,
      burning: config.burnMint != null,
      progress: status === 'active' ? await this.progressOf(doc).catch(() => null) : null,
    }
  }

  private async progressOf(doc: ListingDoc): Promise<ListingProgress> {
    const live = await this.openDoc(doc)
    const now = this.now()
    const minutes = live.config.rules.roundMinutes
    const [meta, rounds, found] = await Promise.all([live.store.meta(firstRoundStart(now, minutes), minutes), live.store.rounds(6), problems(live, now)])
    const round = roundAt(now, meta.start, minutes)
    return {
      pot: Math.max(0, meta.potSol + meta.pendingFeesSol),
      feesSol: meta.feesSol + meta.pendingFeesSol,
      round,
      endsAt: roundEnd(round, meta.start, minutes),
      paidOutSol: meta.paidOutSol,
      burnOwedSol: meta.burnOwedSol,
      historyDone: meta.historyDone,
      rounds: rounds.filter(r => FINAL_STATUSES.has(r.status)).slice(0, 5).map(r => {
        const winners = r.status === 'paid' ? r.winners : (r.practice?.winners ?? [])
        return { round: r.round, at: r.status === 'paid' ? r.at : r.endsAt, status: r.status, wallets: winners.length, sol: winners.reduce((s, w) => s + w.sol, 0), sig: r.status === 'paid' ? (r.tx?.sig ?? null) : null }
      }),
      problems: [
        ...(live.chainError || configStops(live) ? ['Payouts are paused while we fix a setting. The pot is safe and rolls over.'] : []),
        ...(resting(doc, now) ? ['No creator fees have come in for a week, so this coin gave up its place. Its rounds go on, a few minutes late.'] : []),
        ...(doc.shareBps === 0 ? ['The coin’s creator fees no longer go to its payout wallet, so the pot isn’t filling.'] : []),
        // What it holds beyond the pot and the burn share. The pot itself is never spent on fees knowingly.
        ...((meta.walletSpareSol ?? doc.walletSol ?? Infinity) < 0.01 ? ['The payout wallet has next to nothing left for network fees. Send it a little SOL, or it can’t collect creator fees and payouts get smaller.'] : []),
        ...(stopped(meta) === TOO_MUCH ? ['This coin has more trades and transfers than we can follow, so its rounds have stopped. The pot is safe.'] : []),
        ...(stopped(meta) === NO_ROOM ? ['Its rounds are paused while we make room for more trades. The pot is safe.'] : []),
        ...found.filter(p => SHOWN.has(p.id)).map(inTheirWords),
      ],
    }
  }
}

/** Why a coin's trades are no longer followed, going by its last tick. Null while they are. */
const stopped = (meta: Pick<LiveMeta, 'lastTickNotes'>) => [TOO_MUCH, NO_ROOM].find(why => meta.lastTickNotes?.some(n => n.includes(why))) ?? null

/** From here on nobody new gets a place, and the operator hears of it. */
const NEARLY = 0.8
const SPACE_FRESH_MS = 5 * MIN
const space = new WeakMap<ListingBook, { at: number; used: Promise<number> }>()

/** How full the database is, with 1 where listings stop. 0 when it doesn't say: a passing fault must not stop a round. */
function spaceUsed(book: ListingBook, config: ListingsConfig, now: number): Promise<number> {
  const known = space.get(book)
  if (known && now - known.at < SPACE_FRESH_MS) return known.used
  const used = book.bytes().then(b => (b ?? 0) / config.maxBytes, () => 0)
  space.set(book, { at: now, used })
  return used
}

const FULL = 'Every place is taken right now. Try again later.'

/** Runs, but gave up its place. */
const resting = (l: ListingDoc, now: number) => l.status === 'active' && l.heldUntil <= now
/** What is only so because a resting coin has fewer turns. */
const LATE = /^(tick|ledger|late:.*|missed:.*)$/

const configStops = (live: Live) => live.config.listingErrors.length > 0

/** Only the project can put these right, or they pass by themselves: worth a message, not an alarm. */
const THEIRS: ReadonlySet<string> = new Set(['route', 'wallet-empty', 'wallet-low', 'wallet-short', 'claim', 'webhook', 'history'])
/** What a project is told on its listing's page. */
const SHOWN: ReadonlySet<string> = new Set(['history', 'history-short', 'exclude'])

function inTheirWords(p: Problem): string {
  if (p.id === 'tick') return 'It hasn’t had a turn in the minute tick for over five minutes.'
  if (p.id === 'history') return 'The coin’s older trades are still being read in. Rounds wait for them.'
  if (p.id === 'exclude') return 'Who launched the coin isn’t known yet. No round is paid until it is, so the launcher can’t be.'
  if (p.id === 'wallet-short' || p.id === 'wallet-empty') return p.text.replace(/ Top it up from .*? gift to the pot\./, ' SOL sent to it goes to network fees, never to the pot.')
  if (p.id === 'history-short') return 'The coin’s first transactions can’t be read, so no round can be paid yet.'
  return p.text
}

export class OutOfTime extends Error {}

/** Rejects with OutOfTime when `work` takes longer. The work itself can't be stopped, and nothing relies on that. */
export async function within<T>(work: Promise<T>, ms: number, sleep: (ms: number) => Promise<unknown> = m => new Promise(r => setTimeout(r, m))): Promise<T> {
  let done = false
  return Promise.race([
    work.finally(() => (done = true)),
    sleep(ms).then(() => {
      if (!done) throw new OutOfTime('out of time')
      return work
    }),
  ])
}

const tokenOf = (doc: ListingDoc): ListedToken => ({
  mint: doc.mint,
  slug: doc.mint,
  name: doc.name,
  ticker: doc.ticker,
  tagline: 'Another project’s coin. Its own creator fees fill its pot.',
  seed: 0,
  ageMinutes: 0,
  hue: hueOf(doc.ticker),
  settings: doc.settings,
})

/** A snapshot cut down to what a list shows. A coin's own page asks for the whole one. */
function glance(s: LiveSnapshot): LiveSnapshot {
  const step = Math.max(1, Math.ceil(s.prices.length / 60))
  return { ...s, holders: s.holders.slice(0, 5), trades: s.trades.slice(0, 1), buys: {}, prices: s.prices.filter((_, i) => i % step === 0 || i === s.prices.length - 1) }
}

/** Who is asking, as a short code that says nothing about them. An IPv6 user has a whole /64 to ask from. */
export function callerOf(req: Request, secret: string): string {
  const ip = (req.headers.get('x-forwarded-for') ?? req.headers.get('x-real-ip') ?? '').split(',')[0].trim()
  return createHmac('sha256', secret).update(`caller/${netOf(ip) || 'unknown'}`).digest('base64url').slice(0, 16)
}

/** An IPv4 address as it is, an IPv6 one cut to its first 64 bits, however it is shortened. */
export function netOf(ip: string): string {
  const v4 = ip.match(/(?:^|:)(\d+\.\d+\.\d+\.\d+)$/)
  if (v4) return v4[1]
  if (!ip.includes(':')) return ip
  const [head, tail] = ip.split('::').map(part => part.split(':').filter(Boolean))
  const groups = tail ? [...head, ...Array<string>(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail] : head
  return groups.slice(0, 4).map(g => g.toLowerCase().replace(/^0+(?=.)/, '')).join(':')
}

// --- The one this server runs ---

/** A listing's books are apart from any the coin may have as the site's own coin, or in a practice run. */
export const bookName = (mint: string) => `listing:${mint}`

/** Everything one listing runs on. Without its secret it has no wallet: the ledger goes on, and nothing is paid. */
export async function openListing(config: ListingsConfig, book: ListingBook, doc: ListingDoc, opened?: LiveStore): Promise<Live> {
  const own = configFor(config, doc)
  const store = (opened ?? (await MongoStore.open(own.mongoUri!, own.mongoDb, bookName(doc.mint), { listing: true }))) as MongoStore
  const minutes = own.rules.roundMinutes
  await store.meta(firstRoundStart(doc.activatedAt ?? Date.now(), minutes), minutes)
  // This wallet was made for this one pot, so creator fees released to it count from its very first transaction.
  await store.applyMeta({ feeWalk: { cursor: null, before: null } }, {}, { feeCursor: '' })

  let wallet: SolanaChain | null = null
  let chainError: string | null = null
  try {
    if (!own.rpcUrl) throw new Error('SOLANA_RPC_URL is not set')
    wallet = new SolanaChain({
      rpcUrl: own.rpcUrl,
      secretKey: openWallet(config.seeds, doc),
      mint: doc.mint,
      burnMint: config.burnMint,
      priorityMicroLamports: own.priorityMicroLamports,
      jupiterUrl: own.jupiterUrl,
      jupiterKey: own.jupiterKey,
    })
  } catch (err) {
    chainError = errorText(err)
  }
  const rpc = own.historyRpcUrl ? new RawRpc(own.historyRpcUrl, own.rpcConcurrency) : null
  return {
    config: own,
    store,
    chain: wallet,
    chainError,
    wallet,
    rpc,
    maxEvents: config.maxEvents,
    noRoom: async () => (await spaceUsed(book, config, Date.now())) >= 1,
    label: `listing $${doc.ticker.replace(/[^\w]/g, '') || doc.mint.slice(0, 8)}`,
    deps: {
      mint: doc.mint,
      store,
      chain: wallet,
      rpc,
      rules: own.rules,
      neverPaid: async () => {
        const all = await book.all('active')
        // Whoever signed, whoever controls the coin by now, its team, every pot's wallet, and the wallets the site keeps out of its own rounds.
        const now = all.find(l => l.mint === doc.mint)?.ownerNow ?? doc.owner
        return [doc.owner, now, ...doc.team, ...all.map(l => l.wallet), ...config.base.excludeWallets, ...(PAYOUT_WALLET ? [PAYOUT_WALLET] : [])]
      },
      burnPrice: wickPrice,
      config: {
        payoutsEnabled: own.payoutsEnabled,
        excludeWallets: own.excludeWallets,
        minPayoutSol: own.minPayoutSol,
        platformWallet: own.platformWallet,
        burnEnabled: own.burnEnabled,
        minBurnSol: own.minBurnSol,
        maxBuySol: Math.max(MAX_BUY_SOL, own.minBurnSol),
        reserveSol: own.reserveSol,
      },
    },
  }
}

/** What $WICK costs now, from its own ledger. Throws unless that is known and current. */
async function wickPrice(): Promise<number> {
  const wick = await getLive()
  if (!wick || wick.config.practiceRun) throw new Error('$WICK is not live yet, so there is nothing to buy')
  const now = Date.now()
  const minutes = wick.config.rules.roundMinutes
  const meta = await wick.store.meta(firstRoundStart(now, minutes), minutes)
  if (!meta.historyDone || now - meta.ingestedUntil > 10 * MIN) throw new Error('the price of $WICK is not known right now')
  const { price } = await closeOf(wick.store, rulesNow(wick.config.rules, meta), now, meta.lastPrice)
  if (!(price > 0)) throw new Error('$WICK has no price yet')
  return price
}

let cached: Promise<Listings> | null = null

/** Null on the demo site and without a database. */
export async function getListings(): Promise<Listings | null> {
  const config = listingsConfig()
  if (!config?.base.mongoUri) return null
  cached ??= (async () => {
    // This also makes the site's own secrets unprintable (server.ts).
    const ours = await getLive()
    hideSecrets([process.env.LISTING_WALLET_SEED?.trim(), ...(process.env.LISTING_WALLET_SEED_OLD ?? '').split(/[\s,]+/)])
    const book = await MongoListings.open(config.base.mongoUri!, config.base.mongoDb)
    const noRpc: CoinSource = { coin: () => Promise.reject(new Error('no RPC')), sol: () => Promise.reject(new Error('no RPC')), bag: () => Promise.reject(new Error('no RPC')) }
    return new Listings({
      config,
      book,
      coins: config.base.rpcUrl ? new CoinReader(config.base.rpcUrl) : noRpc,
      burns: config.base.rpcUrl && config.burnMint ? new BurnReader(config.base.rpcUrl, config.burnMint) : null,
      open: doc => openListing(config, book, doc),
      alert: async found => {
        const sent: string[] = []
        // A message has room for about eight.
        for (let i = 0; ours && i < found.length; i += 8) sent.push(...(await alertOn(ours.store, config.base.alerts, found.slice(i, i + 8), 'listings', Date.now())))
        return sent
      },
    })
  })().catch(err => {
    cached = null
    throw err
  })
  return cached
}

export async function getListing(mint: string): Promise<Live | null> {
  return (await getListings())?.live(mint) ?? null
}

/** A listing's finished round, like `liveRound`. */
export async function listingRound(mint: string, n: number, place = 1): Promise<LiveRound | null> {
  'use cache'
  return roundOf(n, () => getListing(mint), place)
}

export const listingReceipt = (mint: string, n: number) => liveReceipt(n, () => getListing(mint))
