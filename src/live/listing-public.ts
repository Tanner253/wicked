import type { DemoToken } from '@/demo/tokens'
import type { ListingSettings } from '@/engine/listing'
import type { RoundStatus } from './store'

/** What the browser gets to know about listings. Public facts only: safe on both sides. */

/** SOL a listing's wallet needs for network fees before its first claim: it pays to collect its own creator fees. */
export const STARTER_SOL = 0.05

/** The smallest pot a round pays out, unless the server's MIN_PAYOUT_SOL says otherwise. */
export const MIN_POT_SOL = 0.01

/** The least of its creator fees a coin has to send for its rounds to start, in hundredths of a percent. Less would list a coin that pays nobody. */
export const MIN_SHARE_BPS = 1_000

/** Another project's coin as a token of the site. Its page is /t/ and the coin's address. */
export type ListedToken = DemoToken & { mint: string }

export interface PublicListing {
  mint: string
  name: string
  ticker: string
  /** The payout wallet made for this coin. Null while its key can't be used: nobody should send it anything then. */
  wallet: string | null
  owner: string
  /** Who controls the coin's creator fees now, if that is somebody else than who signed. */
  newOwner: string | null
  team: string[]
  settings: ListingSettings
  signedAt: number
  signature: string
  /** The $WICK burned to list it. `done` is null until the chain has shown it, `needed` is false only for our own practice coin. */
  burn: { needed: boolean; amount: number; done: { signature: string; amount: number; by: string; at: number } | null }
  status: 'waiting' | 'active'
  /** It waits for one of the places to come free. Its burn stays counted. */
  queued: boolean
  activatedAt: number | null
  /** Share of the coin's creator fees that goes to the wallet, in hundredths of a percent. */
  shareBps: number
  /** The coin's fee split can never be changed again. */
  locked: boolean
  walletSol: number | null
  /** When the chain was last looked at. 0 before the first look. */
  checkedAt: number
  /** Payouts are switched on for listings. While off, rounds only show who they would pay. */
  payouts: boolean
  /** Trades and transfers kept for one coin. Past it, its rounds stop. */
  maxEvents: number
  /** $WICK is live, so the buyback share has something to buy. Until then it is set aside. */
  burning: boolean
  /** Set once it is active. */
  progress: ListingProgress | null
}

export interface ListingProgress {
  pot: number
  /** Creator fees that have come in so far. */
  feesSol: number
  round: number
  /** When the running round ends. */
  endsAt: number
  paidOutSol: number
  burnOwedSol: number
  /** The coin's older trades are all in. Rounds wait for them. */
  historyDone: boolean
  /** Newest first. */
  rounds: { round: number; at: number; status: RoundStatus; wallets: number; sol: number; sig: string | null }[]
  /** What keeps it from paying, if anything does. */
  problems: string[]
}

/** What a look at a coin says to somebody who wants to list it. */
export interface CoinLook {
  coin: { mint: string; name: string; ticker: string; owner: string | null } | null
  /** Why it can't be listed, or null if it can. */
  problem: string | null
  /** Listing it takes a burn of $WICK. */
  burnNeeded: boolean
  listing: PublicListing | null
  /** How many of its holders signed for a pot. */
  wants: number
}

/** The answer to a holder who asked for a pot: how many have by now, and whether this wallet is a new one. */
export interface Wanting {
  n: number
  first: boolean
}

/** A flat colour for the coin's generated art, from its ticker. */
export const hueOf = (ticker: string) => [...ticker].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)
