import 'server-only'
import { cacheLife } from 'next/cache'
import { findListing } from '@/data/listed'
import { DEXSCREENER } from '@/lib/hosts'
import { dayOf, readTrading, type LookBack } from '@/lib/look-back'
import { CoinReader } from './coin-check'
import { errorText } from './errors'
import { listingsConfig, shut } from './listings-config'
import { getListings } from './listings-server'
import type { Wanted } from './listings'
import { imitates } from './look-alike'
import { LIVE_TOKEN } from './public'

/**
 * The estimate behind /what-if, for any coin somebody pastes. Kept five
 * minutes, so a flyer that goes around costs one look, not one per reader.
 */

const TIMEOUT_MS = 6_000
/** New coins one server looks up in a minute. Every address is a new one, so keeping answers doesn't stop somebody trying them all. */
const MOST_A_MINUTE = 60
let asked = { minute: 0, times: 0 }

/** Throws when the chain or DexScreener doesn't answer, which isn't kept: it never reads as "no trading". */
export async function lookBack(mint: string): Promise<LookBack> {
  'use cache'
  cacheLife({ stale: 60, revalidate: 300, expire: 900 })
  try {
    return await look(mint, Date.now())
  } catch (err) {
    throw new Error(`no look back at this coin: ${errorText(err)}`)
  }
}

/** How many holders signed for a pot for this coin. Null when that can't be said right now. */
export async function wantsFor(mint: string): Promise<number | null> {
  return (await getListings().then(all => all?.wants(mint)).catch(() => null)) ?? null
}

export async function mostWanted(): Promise<Wanted[]> {
  'use cache'
  cacheLife({ stale: 60, revalidate: 60, expire: 600 })
  return (await getListings().catch(err => Promise.reject(new Error(errorText(err)))))?.mostWanted(6) ?? []
}

async function look(mint: string, at: number): Promise<LookBack> {
  const config = listingsConfig()
  if (!config?.base.rpcUrl) throw new Error('no RPC')
  const none = { mint, name: '', ticker: '', page: null, problem: null, day: null, at }
  if (LIVE_TOKEN?.mint === mint) return { ...none, name: LIVE_TOKEN.name, ticker: LIVE_TOKEN.ticker, page: `/t/${LIVE_TOKEN.slug}` }
  const no = shut(config, mint)
  if (no) return { ...none, problem: no.why }
  const listed = await findListing(mint)
  if (listed) return { ...none, name: listed.name, ticker: listed.ticker, page: `/t/${mint}` }

  const minute = Math.floor(at / 60_000)
  asked = asked.minute === minute ? { minute, times: asked.times + 1 } : { minute, times: 1 }
  if (asked.times > MOST_A_MINUTE) throw new Error('too many coins this minute')

  const reader = new CoinReader(config.base.rpcUrl)
  const facts = await reader.coin(mint)
  // One of these made to look like ours must never get a flyer with our name on it.
  if (imitates(facts.name, facts.ticker)) return { ...none, problem: 'This coin’s name or ticker looks like the one of the coin this site runs on, so it can’t be listed here.' }
  const coin = { ...none, name: facts.name, ticker: facts.ticker }
  if (facts.problem) return { ...coin, problem: facts.problem }
  if (facts.split?.locked) return { ...coin, problem: 'This coin’s fee split on pump.fun is locked, so its fees can’t be pointed anywhere new.' }

  const [pay, pairs] = await Promise.all([reader.pays(mint), trading(mint)])
  const traded = readTrading(mint, pay.pool, pairs, at)
  return { ...coin, day: traded && { ...dayOf(traded, pay.tables, pay.own), hours: traded.hours, solUsd: traded.solUsd } }
}

async function trading(mint: string): Promise<unknown> {
  const res = await fetch(`${DEXSCREENER}/token-pairs/v1/solana/${mint}`, { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`DexScreener said HTTP ${res.status}`)
  return res.json()
}
