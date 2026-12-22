'use client'

import { useEffect, useEffectEvent, useRef } from 'react'
import type { MarketView } from '@/data/view'
import { isBig, newTrades } from '@/lib/new-trades'

type Trade = MarketView['trades'][number]

const APART_MS = 250
const MOST = 6
/** Older than this it isn't news: somebody came back to a tab they had left. */
const FRESH_MS = 60_000
const BIG_EVERY_MS = 5_000
const CANDLE = 14
const CHAR = 7.3

function draw(parent: SVGElement, tag: string, attrs: Record<string, string | number>, text?: string): SVGElement {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v))
  if (text) el.textContent = text
  parent.append(el)
  return el
}

/**
 * New trades, where the price line ends: a ring for each, and for a big one a
 * candle that shoots out of the price with a slip saying how much. `up` and
 * `down` are the room above and below the price.
 */
export function TradePops({ market, x, y, up, down, fmt }: { market: MarketView; x: number; y: number; up: number; down: number; fmt: (sol: number) => string }) {
  const layer = useRef<SVGGElement>(null)
  const seen = useRef<Set<string> | null>(null)
  const lastBig = useRef(0)

  const pop = useEffectEvent((t: Trade, big: boolean) => {
    const g = layer.current
    if (!g || document.hidden) return
    const buy = t.side === 'buy'
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    if (!big) {
      if (still) return
      const ring = draw(g, 'circle', { r: 7, class: `svg-burst fill-none ${buy ? 'stroke-mint' : 'stroke-red'}`, 'stroke-width': 2 })
      setTimeout(() => ring.remove(), 900)
      return
    }
    const group = draw(g, 'g', {})
    if (!still) {
      const h = Math.min(40 + 50 * Math.sqrt(Math.min(1, t.sol / 5)), Math.max(16, buy ? up : down))
      const candle = draw(group, 'rect', { x: -CANDLE / 2, y: buy ? -h : 0, width: CANDLE, height: h, 'stroke-width': 2, class: `stroke-abyss ${buy ? 'fill-mint' : 'fill-red'}` })
      candle.style.transformBox = 'fill-box'
      candle.style.transformOrigin = buy ? '50% 100%' : '50% 0'
      candle.animate(
        [
          { transform: 'scaleY(0)', easing: 'cubic-bezier(0.2, 1.7, 0.4, 1)' },
          { transform: 'scaleY(1)', offset: 0.1 },
          { transform: 'scaleY(1)', offset: 0.88, easing: 'ease-in' },
          { transform: 'scaleY(0)' },
        ],
        { duration: 2_000, fill: 'forwards' },
      )
    }
    const text = `${buy ? 'BUY' : 'SOLD'} ${fmt(t.sol)}`
    const w = Math.round(text.length * CHAR + 12)
    const slip = draw(group, 'g', { transform: `translate(${-w - 16} ${buy ? -Math.min(34, up) : Math.min(14, down - 20)})` })
    const card = draw(slip, 'g', {})
    draw(card, 'rect', { width: w, height: 20, rx: 3, 'stroke-width': 2, class: `stroke-abyss ${buy ? 'fill-mint' : 'fill-red'}` })
    draw(card, 'text', { x: 6, y: 14, class: 'fill-abyss text-xs font-bold' }, text)
    if (!still) card.animate([{ opacity: 0, transform: 'translateX(10px)' }, { opacity: 1, transform: 'none' }], { duration: 160, delay: 60, fill: 'backwards', easing: 'cubic-bezier(0.2, 1.6, 0.4, 1)' })
    setTimeout(() => group.remove(), 2_000)
  })

  const { trades } = market
  useEffect(() => {
    const now = market.now
    const fresh = newTrades(seen.current, trades).filter(t => now - t.at < FRESH_MS)
    seen.current = new Set(trades.map(t => t.id))
    const big = fresh.filter(t => isBig(t, trades)).sort((a, b) => b.sol - a.sol)[0]
    const showBig = big && Date.now() - lastBig.current >= BIG_EVERY_MS
    if (showBig) lastBig.current = Date.now()
    const play = fresh.slice(0, MOST).reverse()
    if (showBig && !play.includes(big)) play.push(big)
    // Not cancelled by the next answer: it only adds what came after.
    play.forEach((t, i) => setTimeout(() => pop(t, showBig === true && t === big), i * APART_MS))
  }, [market, trades])

  return <g ref={layer} transform={`translate(${x} ${y})`} pointerEvents="none" aria-hidden />
}
