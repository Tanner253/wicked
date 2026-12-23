import { isAddress } from '@/live/address'
import { DEXSCREENER, JUPITER_LIST } from './hosts'

/**
 * What the public token lists say about a coin: name, ticker, art and links.
 * Asked from the visitor's own browser (both APIs allow it), so it costs the
 * site nothing. DexScreener has the art, banner and links a project paid for;
 * Jupiter knows new and tiny coins DexScreener doesn't list. Either may be
 * missing. Anyone can write anything into a coin's details, so every field is
 * treated as hostile text.
 */
export interface CoinProfile {
  name: string | null
  /** Upper case, without a leading $. Null when it has characters a ticker can't. */
  ticker: string | null
  image: string | null
  banner: string | null
  links: { label: string; url: string }[]
  /** Why the coin could not be listed, as far as the lists can tell. */
  warning: string | null
}

export type Lookup = { status: 'found'; profile: CoinProfile } | { status: 'unknown' } | { status: 'failed' }

const DEX_URL = `${DEXSCREENER}/tokens/v1/solana/`
const JUP_URL = `${JUPITER_LIST}/tokens/v2/search?query=`
const SOL_MINT = 'So11111111111111111111111111111111111111112'
const PUMP_DEXES = new Set(['pumpfun', 'pumpswap'])
/** Art is only loaded from the lists' own image hosts and the usual public gateways, never from a coin's own server. */
const IMAGE_HOSTS = new Set(['cdn.dexscreener.com', 'static.datapi.jup.ag', 'ipfs.io', 'arweave.net', 'gateway.irys.xyz'])
const LINK_LABEL: Record<string, string> = { twitter: 'X', telegram: 'Telegram', discord: 'Discord', tiktok: 'TikTok', instagram: 'Instagram', youtube: 'YouTube' }

type Json = Record<string, unknown>
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {})
const list = (v: unknown): Json[] => (Array.isArray(v) ? v.map(obj) : [])

/** One line of plain text: control and direction-changing characters out, so a name can't rearrange the page's text. */
export function text(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null
  const clean = v.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim()
  return clean ? [...clean].slice(0, max).join('') : null
}

/** An https address, or null. Keeps javascript: and friends out of links. */
function https(v: unknown): string | null {
  if (typeof v !== 'string' || !URL.canParse(v)) return null
  const url = new URL(v)
  return url.protocol === 'https:' && !url.username && !url.password ? url.href : null
}

function image(v: unknown): string | null {
  const url = https(v)
  return url && IMAGE_HOSTS.has(new URL(url).hostname) ? url : null
}

/** Whether a picture may be loaded from here, following a redirect: one of the hosts above, or a name under one, as the gateways use. */
export function artHost(v: string): boolean {
  const url = https(v)
  const host = url && new URL(url).hostname
  return !!host && [...IMAGE_HOSTS].some(h => host === h || host.endsWith(`.${h}`))
}

function ticker(v: unknown): string | null {
  const t = text(v, 20)?.replace(/^\$+/, '').toUpperCase() ?? ''
  return /^[A-Z0-9]{2,10}$/.test(t) ? t : null
}

/** The coin's address from whatever was pasted: the address itself, or a link that has it (pump.fun, Solscan, Jupiter). */
export function mintFrom(input: string): string {
  const raw = input.trim()
  if (isAddress(raw)) return raw
  return raw.match(/[1-9A-HJ-NP-Za-km-z]{32,44}/g)?.find(isAddress) ?? raw
}

/** Reads both lists' answers. Null when neither knows the coin. */
export function readProfile(mint: string, dex: unknown, jup: unknown): CoinProfile | null {
  // Only pools where this coin is the one being priced: in the others it is the money, and the details are another coin's.
  const pools = list(dex).filter(p => p.chainId === 'solana' && obj(p.baseToken).address === mint)
  const token = list(jup).find(t => t.id === mint)
  if (!pools.length && !token) return null

  const liquidity = (p: Json) => Number(obj(p.liquidity).usd) || 0
  const best = [...pools].sort((a, b) => liquidity(b) - liquidity(a))
  const info = obj(best.find(p => obj(p.info).imageUrl)?.info ?? best[0]?.info)
  const base = obj(best[0]?.baseToken)

  const links: CoinProfile['links'] = []
  const add = (label: string, v: unknown) => {
    const url = https(v)
    if (url && links.length < 5 && !links.some(l => l.url === url || l.label === label)) links.push({ label, url })
  }
  for (const w of list(info.websites)) add('Website', w.url)
  for (const s of list(info.socials)) add(LINK_LABEL[String(s.type)] ?? '', LINK_LABEL[String(s.type)] ? s.url : null)
  add('Website', token?.website)
  add('X', token?.twitter)
  add('Telegram', token?.telegram)

  const pump = pools.filter(p => PUMP_DEXES.has(String(p.dexId)))
  const isPump = pump.length > 0 || token?.launchpad === 'pump.fun'
  const otherQuote = pump.length > 0 && !pump.some(p => obj(p.quoteToken).address === SOL_MINT)
  const quote = text(obj(pump[0]?.quoteToken).symbol, 12)

  return {
    name: text(token?.name, 40) ?? text(base.name, 40),
    ticker: ticker(token?.symbol) ?? ticker(base.symbol),
    image: image(info.imageUrl) ?? image(token?.icon),
    banner: image(info.header),
    links,
    warning: !isPump
      ? 'This doesn’t look like a pump.fun coin. Only pump.fun coins paired with SOL can fill a pot.'
      : otherQuote
        ? `This coin is paired with ${quote ?? 'another token'}, not SOL. Only pump.fun coins paired with SOL can fill a pot.`
        : null,
  }
}

/** Asks both lists at once. One of them failing is fine; both failing is not "unknown". */
export async function lookupCoin(mint: string, signal: AbortSignal, get: typeof fetch = fetch): Promise<Lookup> {
  const ask = async (url: string): Promise<unknown> => {
    const res = await get(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]), credentials: 'omit', referrerPolicy: 'no-referrer' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return res.json()
  }
  const [dex, jup] = await Promise.allSettled([ask(DEX_URL + mint), ask(JUP_URL + mint)])
  const profile = readProfile(mint, dex.status === 'fulfilled' ? dex.value : null, jup.status === 'fulfilled' ? jup.value : null)
  if (profile) return { status: 'found', profile }
  return dex.status === 'rejected' || jup.status === 'rejected' ? { status: 'failed' } : { status: 'unknown' }
}
