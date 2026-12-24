'use client'

import { useMoney } from '@/components/site/Money'
import { marketCap, type MarketView } from '@/data/view'
import { potFill, potPace } from '@/lib/pot-fill'
import './pot-fill.css'

const STICKS = 10

/**
 * How full the pot is, as the poster's dynamite: ten sticks in a bundle, each
 * a tenth of what the pot must hold before it pays. Fees fill them from the
 * left; once all ten are full the fuses are lit. Nothing where any pot pays.
 */
export function PotFill({ market, className = '' }: { market: MarketView; className?: string }) {
  const money = useMoney()
  const f = potFill(market)
  if (!f) return null
  const pace = potPace(market)
  const rounds = `${f.rolled}${f.orMore ? '+' : ''} ${f.rolled === 1 && !f.orMore ? 'round' : 'rounds'}`
  return (
    <div className={`pot-fill ${f.full ? 'full' : ''} ${className}`}>
      <span className="pf-bundle" role="img" aria-label={`The pot is ${Math.floor(f.share * 100)}% full`}>
        {Array.from({ length: STICKS }, (_, i) => (
          <span key={i} className="pf-stick">
            <i style={{ transform: `translateY(${(1 - Math.min(1, Math.max(0, f.share * STICKS - i))) * 100}%)` }} />
          </span>
        ))}
        <span className="pf-strap" />
      </span>
      <p className="min-w-0 text-sm text-ink-2">
        <strong className="display block text-lg leading-tight font-semibold text-ink">
          {f.full ? 'The pot is full.' : <>{Math.floor(f.share * 100)}% full</>}
          {f.rolled > 0 && <span className="ml-2.5 inline-block -rotate-1 rounded-sm bg-amber px-1.5 py-0.5 align-middle font-sans text-xs font-bold whitespace-nowrap text-abyss">rolled over {rounds}</span>}
        </strong>
        {market.until != null
          ? `Payouts are paused until a new all-time high, above a ${money.fmt(marketCap(market, market.until))} market cap. The pot keeps growing until then.`
          : f.full
          ? 'The next 0:00 pays whoever is in line. If nobody is, it keeps growing.'
          : `It pays once it holds ${money.fmt(f.needs)}. Until then every round rolls over and the pot grows.`}
        {pace && ` At the pace of ${pace.over}, it is full in ${pace.left}.`}
        {/* Under a few cents it isn't worth a line. */}
        {(market.coming ?? 0) >= 0.0005 && <span className="text-mint"> +{money.fmt(market.coming!)} is on its way from the latest trades.</span>}
      </p>
    </div>
  )
}
