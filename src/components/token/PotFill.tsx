'use client'

import { useMoney } from '@/components/site/Money'
import { marketCap, type MarketView } from '@/data/view'
import { potFill, potPace, type PotFill as PotFillState } from '@/lib/pot-fill'
import './pot-fill.css'

const STICKS = 10

function Bundle({ share, children }: { share: number; children?: React.ReactNode }) {
  return (
    <span className="pf-bundle" role="img" aria-label={`The pot is ${Math.floor(share * 100)}% full`}>
      {Array.from({ length: STICKS }, (_, i) => (
        <span key={i} className="pf-stick">
          <i style={{ transform: `translateY(${(1 - Math.min(1, Math.max(0, share * STICKS - i))) * 100}%)` }} />
        </span>
      ))}
      <span className="pf-strap" />
      {children}
    </span>
  )
}

/** `open` is how it comes off when a new high opens the pot: sprung, and down it goes. */
const Padlock = ({ open }: { open?: boolean }) => (
  <svg viewBox="0 0 64 84" className={open ? 'pf-lock off' : 'pf-lock'} aria-hidden>
    <g className="pf-shackle">
      <path d="M16 40V24a16 16 0 0 1 32 0v16" className="fill-none stroke-abyss" strokeWidth={14} />
      <path d="M16 40V24a16 16 0 0 1 32 0v16" className="fill-none stroke-ink" strokeWidth={8} />
    </g>
    <rect x={4} y={36} width={56} height={44} rx={5} className="fill-amber stroke-abyss" strokeWidth={4} />
    <path d="M32 48a6 6 0 0 1 3 11l3 11H26l3-11a6 6 0 0 1 3-11Z" className="fill-abyss" />
  </svg>
)

/** While payouts are paused until a new all-time high: what is in the pot, and how far the market cap is on its way there. */
function LockedPot({ market, until, fill, className }: { market: MarketView; until: number; fill: PotFillState; className: string }) {
  const share = market.price / until
  return (
    <div className={`pot-held ${className}`}>
      <p className="min-w-0 text-sm text-ink-2">
        <strong className="display block text-lg leading-tight font-semibold text-ink">
          {fill.full ? 'The pot is full, and locked.' : `The pot is ${Math.floor(fill.share * 100)}% full, and locked.`}
          {fill.rolled > 0 && <Rolled fill={fill} />}
        </strong>
        Payouts are paused until a new all-time high. {share > 1 ? 'The price is above the old one: checking the trades now.' : `The market cap is ${Math.floor(share * 100)}% of the way there, and the pot keeps growing.`}
      </p>
      <LockedRoad market={market} />
    </div>
  )
}

/**
 * The locked pot at the end of a fuse. The flame stands where the market cap
 * has got to on its way to the high that opens it. Nothing while payouts are on.
 */
export function LockedRoad({ market, className = '' }: { market: MarketView; className?: string }) {
  const money = useMoney()
  const f = potFill(market)
  if (!f || market.until == null) return null
  const at = { transform: `translateX(${Math.min(0.97, Math.max(0, market.price / market.until)) * 100}%)` }
  return (
    <div className={`ph-road ${className}`}>
      <span className="ph-lane" aria-hidden>
        <span className="ph-clip">
          <span className="ph-rope" style={at} />
        </span>
        <span className="ph-ride" style={at}>
          <span className="ph-flame" />
        </span>
      </span>
      <Bundle share={f.share}>
        <Padlock />
      </Bundle>
      <p className="ph-ends">
        <span>
          now <span className="text-ink">{money.fmt(marketCap(market))}</span>
        </span>
        <span>
          opens above <span className="text-amber">{money.fmt(marketCap(market, market.until))}</span>
        </span>
      </p>
    </div>
  )
}

function Rolled({ fill: f }: { fill: PotFillState }) {
  return (
    <span className="ml-2.5 inline-block -rotate-1 rounded-sm bg-amber px-1.5 py-0.5 align-middle font-sans text-xs font-bold whitespace-nowrap text-abyss">
      rolled over {f.rolled}
      {f.orMore ? '+' : ''} {f.rolled === 1 && !f.orMore ? 'round' : 'rounds'}
    </span>
  )
}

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
  if (market.until != null) return <LockedPot market={market} until={market.until} fill={f} className={className} />
  return (
    <div className={`pot-fill ${f.full ? 'full' : ''} ${className}`}>
      <Bundle share={f.share}>{market.openedAt != null && <Padlock open />}</Bundle>
      <p className="min-w-0 text-sm text-ink-2">
        <strong className="display block text-lg leading-tight font-semibold text-ink">
          {f.full ? 'The pot is full.' : <>{Math.floor(f.share * 100)}% full</>}
          {f.rolled > 0 && <Rolled fill={f} />}
        </strong>
        {market.openedAt != null && <span className="font-semibold text-mint">A new all-time high opened it. </span>}
        {f.full
          ? 'The next 0:00 pays whoever is in line. If nobody is, it keeps growing.'
          : `It pays once it holds ${money.fmt(f.needs)}. Until then every round rolls over and the pot grows.`}
        {pace && ` At the pace of ${pace.over}, it is full in ${pace.left}.`}
        {/* Under a few cents it isn't worth a line. */}
        {(market.coming ?? 0) >= 0.0005 && <span className="text-mint"> +{money.fmt(market.coming!)} is on its way from the latest trades.</span>}
      </p>
    </div>
  )
}
