import 'server-only'
import { cacheLife } from 'next/cache'
import type { DemoToken } from '@/demo/tokens'
import { isAddress } from '@/live/address'
import { errorText } from '@/live/errors'
import { getListing, getListings, listingReceipt, listingRound } from '@/live/listings-server'
import { LAUNCHED, LIVE_TOKEN } from '@/live/public'
import { getLive, liveReceipt, liveRound } from '@/live/server'
import { findListed } from './tokens'

/**
 * Tokens for the /t/ pages: the ones known at build time (tokens.ts), and other
 * projects' listings, whose page is their coin's address. Listings join once
 * $WICK is live. During a practice run every page there says "not ours, do not
 * buy", which would be wrong on a real listing, so until then a listing has
 * only its page at /launch.
 */
export async function findAny(slug: string): Promise<DemoToken | undefined> {
  return findListed(slug) ?? (LAUNCHED ? findListing(slug) : undefined)
}

/** Another project's running coin, by its address. */
export async function findListing(slug: string): Promise<DemoToken | undefined> {
  return isAddress(slug) ? ((await listedToken(slug)) ?? undefined) : undefined
}

/** Throws when it can't be looked up, which isn't kept: "no such coin" would be wrong then. */
async function listedToken(mint: string): Promise<DemoToken | null> {
  'use cache'
  const token = await getListings()
    .then(l => l?.token(mint) ?? null)
    .catch(err => Promise.reject(new Error(`listing not looked up: ${errorText(err)}`)))
  if (token) cacheLife('minutes')
  else cacheLife('seconds')
  return token
}

const ours = (token: DemoToken) => token.slug === LIVE_TOKEN?.slug

/** The share card of another project's coin, with that coin's picture. Null for ours and the demo's: they use the site's. */
export const cardOf = (token: DemoToken) =>
  LAUNCHED && !ours(token) && isAddress(token.slug) ? { url: `/t/${token.slug}/card`, width: 1200, height: 630, alt: `$${token.ticker} on Wicked: how its pot pays the holders furthest below their average buy.` } : null

/** What a live token runs on. */
export const liveOf = (token: DemoToken) => (ours(token) ? getLive() : getListing(token.slug))

/** A finished round of any live token, its chart marked by the buys of the wallet paid `place`. */
export const roundOn = (token: DemoToken, n: number, place = 1) => (ours(token) ? liveRound(n, place) : listingRound(token.slug, n, place))
export const receiptOn = (token: DemoToken, n: number) => (ours(token) ? liveReceipt(n) : listingReceipt(token.slug, n))
