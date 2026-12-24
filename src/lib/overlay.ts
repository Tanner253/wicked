import type { TradeMark } from '@/data/view'

/**
 * The stream overlay: a coin's pot, clock and payouts as a see-through page a
 * streamer puts over their video. The size is what to type into OBS; the page
 * scales to any other.
 */
export const LOOKS = {
  full: { name: 'Full screen', width: 1920, height: 1080, about: 'A bar along the bottom, and a payout goes off over the whole stream.' },
  bar: { name: 'Bar', width: 1600, height: 210, about: 'Only the bar. Put it wherever there is room.' },
  card: { name: 'Corner card', width: 440, height: 640, about: 'For a corner, or for an upright phone stream.' },
} as const

export type Look = keyof typeof LOOKS
export const LOOK_NAMES = Object.keys(LOOKS) as Look[]
export const isLook = (s: string): s is Look => Object.hasOwn(LOOKS, s)

/** `inSol` shows amounts in SOL, `replay` plays the last payout once when the page opens. */
export function overlayPath(slug: string, look: Look, { inSol = false, replay = false }: { inSol?: boolean; replay?: boolean } = {}): string {
  const query = [inSol && 'in=sol', replay && 'replay=1'].filter(Boolean).join('&')
  return `/overlay/${slug}/${look}${query && `?${query}`}`
}

/** Under this a buy isn't worth a shout: anybody could fill a stream with them for nothing. */
export const SHOUT_SOL = 0.05
/** Older than this it isn't news. */
const FRESH_MS = 60_000
/** Waiting at once. When more come in, the biggest stay. */
export const SHOUT_MOST = 3

/** The buys to call out next, oldest first: those already waiting and what just came in. `not` is a wallet whose buys are never called out. */
export function shouts(waiting: readonly TradeMark[], fresh: readonly TradeMark[], now: number, not: string | null): TradeMark[] {
  const news = fresh.filter(t => t.side === 'buy' && t.wallet != null && t.wallet !== not && !t.buyback && t.sol >= SHOUT_SOL && now - t.at < FRESH_MS)
  return [...waiting, ...news]
    .sort((a, b) => b.sol - a.sol)
    .slice(0, SHOUT_MOST)
    .sort((a, b) => a.at - b.at)
}

/** Coins thrown out by the blast: how far each flies (in parts of the scene's width), how big it is and when it leaves. The same ones every time. */
export const COINS = Array.from({ length: 26 }, (_, i) => {
  const spin = (i * 137.5 * Math.PI) / 180
  const reach = 0.28 + ((i * 7) % 11) / 20
  return { x: Math.cos(spin) * reach, y: Math.sin(spin) * reach * 0.55 - 0.12, size: 22 + ((i * 5) % 7) * 5, late: ((i * 3) % 8) * 0.03 }
})
