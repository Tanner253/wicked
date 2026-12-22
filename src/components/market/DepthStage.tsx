'use client'

import { useEffect, useRef, useState } from 'react'
import type { MarketView } from '@/data/view'
import type { Ranked } from '@/engine/ranking'
import type { Rules } from '@/engine/rules'
import { BrandMark } from '@/components/site/BrandMark'
import { compact, pct, sol } from '@/lib/format'
import { Checklist, StatusChip } from './Checklist'
import { nameOf, type NameMode } from './names'
import { STAGE, stageModel, type Bubble } from './stage'

interface Props {
  market: MarketView
  ranked: Ranked[]
  names?: NameMode
  /** Controlled selection, e.g. shared with a ledger. */
  picked?: string | null
  onPick?: (wallet: string | null) => void
  /** Height and any extra classes for the stage box. */
  className?: string
  /** Smaller: fewer labels, no axis text. For the homepage story. */
  compact?: boolean
}

const FILL: Record<Bubble['kind'], string> = {
  paid: 'bg-mint',
  eligible: 'bg-accent/85',
  holding: '',
  cooldown: 'border border-dashed border-mint/70 bg-mint/10',
  shallow: 'bg-ink-3/30',
  out: 'border border-red/70 bg-red/10',
}

const pctAt = (v: number) => `${v.toFixed(3)}%`

/**
 * The sonar view of a market: price in the sky, every holder in the water,
 * deeper the further the price is below their average buy. The deepest that
 * qualify, as many as the listing pays, are what the pot pays at 0:00.
 */
export function DepthStage({ market, ranked, names = 'address', picked: pickedProp, onPick, className, compact: small = false }: Props) {
  const [ownPicked, setOwnPicked] = useState<string | null>(null)
  const [mountRound] = useState(() => market.results[0]?.round ?? 0)
  const picked = pickedProp !== undefined ? pickedProp : ownPicked
  const pick = (wallet: string | null) => (onPick ? onPick(wallet) : setOwnPicked(wallet))

  const model = stageModel(market, ranked)
  const latest = market.results[0]
  const blasting = latest && latest.round > mountRound && market.now - latest.at < 10 * 60_000 ? latest : null
  const byWallet = new Map(model.bubbles.map(b => [b.wallet, b]))
  const nudges = labelNudges(model.bubbles, market, names, small)
  const shifts = labelShifts(model.bubbles, nudges)
  const pickedBubble = picked ? byWallet.get(picked) : undefined

  return (
    <div
      className={`relative isolate w-full overflow-hidden select-none [container-type:size] [--bubble-scale:0.72] sm:[--bubble-scale:1] ${
        className ?? 'h-[clamp(380px,62vh,620px)]'
      }`}
      role="group"
      aria-label={`Holders by how far underwater they are. ${market.rules.shares.length === 1 ? 'The deepest one' : `The ${market.rules.shares.length} deepest`} that qualify are paid at the end of the round.`}
    >
      {/* Sky and water */}
      <div
        className="depth-grid absolute inset-x-0 bottom-0 bg-sea"
        style={{ top: pctAt(STAGE.surface) }}
      />
      <div
        className="hold-zone absolute bottom-0 border-l border-dashed border-amber/30"
        style={{ left: pctAt(model.holdFrom), right: 0, top: pctAt(STAGE.surface) }}
      >
        {!small && (
          <span className="absolute bottom-7 left-2 font-mono text-[11px] tracking-wider text-amber/80 uppercase">
            Bought in the last {market.rules.minHoldMinutes} min · can&apos;t win yet
          </span>
        )}
      </div>

      {/* Price line and payout markers */}
      <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden>
        {model.payouts.map(p => (
          <line key={p.round} x1={p.x * 10} x2={p.x * 10} y1={STAGE.skyTop * 10} y2={STAGE.floor * 10 + 40} stroke={p.paid ? 'var(--color-mint)' : 'var(--color-ink-3)'} strokeOpacity="0.28" strokeDasharray="4 6" vectorEffect="non-scaling-stroke" />
        ))}
        <path d={model.priceArea} className="fill-accent/10" />
        <path d={model.pricePath} fill="none" stroke="var(--color-accent-text)" strokeWidth="1.75" vectorEffect="non-scaling-stroke" />
        <line x1="0" x2="1000" y1={STAGE.surface * 10} y2={STAGE.surface * 10} stroke="var(--color-accent-text)" strokeOpacity="0.55" strokeWidth="1.25" vectorEffect="non-scaling-stroke" />
      </svg>

      {model.payouts.map(p => (
        <span
          key={p.round}
          title={p.paid ? `Round ${p.round} paid out` : `Round ${p.round}: no payout`}
          className={`absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-abyss ${p.paid ? 'bg-mint' : 'bg-ink-3'}`}
          style={{ left: pctAt(p.x), top: pctAt(p.y) }}
        />
      ))}

      {/* Axis text */}
      <span className="absolute left-3 font-mono text-[11px] tracking-wider text-ink-3 uppercase" style={{ top: pctAt(STAGE.skyTop - 5) }}>
        Price · last {STAGE.windowMin} min
      </span>
      <span className="absolute left-3 -translate-y-full pb-1 font-mono text-[11px] tracking-wider text-accent-text/80 uppercase" style={{ top: pctAt(STAGE.surface) }}>
        Break-even ↑ in profit
      </span>
      <span className="absolute left-3 pt-1 font-mono text-[11px] tracking-wider text-accent-text/80 uppercase" style={{ top: pctAt(STAGE.surface) }}>
        ↓ below average buy
      </span>
      {!small &&
        model.ticks.map(t => (
          <span key={t.pct} className="absolute left-3 -translate-y-1/2 font-mono text-[11px] text-ink-3 tabular" style={{ top: pctAt(t.y) }}>
            −{t.pct}%
          </span>
        ))}
      {!small &&
        model.timeLabels.map((l, i, all) => (
          <span
            key={l.text}
            // The end labels sit inside the stage instead of hanging off its edges.
            className={`absolute bottom-2 font-mono text-[11px] text-ink-3 ${i === 0 ? 'translate-x-0' : i === all.length - 1 ? '-translate-x-full' : '-translate-x-1/2'}`}
            style={{ left: i === 0 ? `max(0.75rem, ${pctAt(l.x)})` : pctAt(l.x) }}
          >
            {l.text}
          </span>
        ))}

      {/* The pot: the Wicked dynamite on the waterline. At 0:00 it blows. */}
      <div className="absolute z-20 -translate-x-1/2 -translate-y-[62%]" style={{ left: pctAt((STAGE.right + 100) / 2), top: pctAt(STAGE.surface) }}>
        <div key={latest?.round} className={`relative ${blasting ? 'kaboom' : ''}`}>
          {blasting && <span aria-hidden className="kaboom-ring absolute inset-0 rounded-full border-2 border-amber" />}
          <BrandMark size={small ? 36 : 46} />
        </div>
        <span className="absolute top-1/2 right-full z-30 mr-2 -translate-y-1/2 rounded bg-abyss px-1.5 py-0.5 font-mono text-[11px] whitespace-nowrap text-ink-2">
          pot {sol(market.pot)} SOL
        </span>
      </div>

      {/* Holders. Reversed so #1 paints last, on top of the places below it. */}
      {[...model.bubbles].reverse().map(b => (
        <BubbleDot
          key={b.wallet}
          b={b}
          market={market}
          names={names}
          small={small}
          nudge={nudges.get(b.wallet) ?? 0}
          labelShift={shifts.get(b.wallet)}
          picked={picked === b.wallet}
          onClick={() => pick(picked === b.wallet ? null : b.wallet)}
        />
      ))}

      {/* The blast: a spout from each wallet that just got paid. */}
      {blasting?.winners.map(w => {
        const b = byWallet.get(w.wallet)
        if (!b) return null
        return (
          <div key={`${blasting.round}-${w.wallet}`} className="pointer-events-none absolute z-30 transition-[left,top] duration-700" style={{ left: pctAt(b.x), top: pctAt(b.y) }}>
            <span
              className="blast absolute bottom-0 left-1/2 w-1.5 -translate-x-1/2 rounded-full bg-mint"
              style={{ height: `calc(${b.y - STAGE.surface + 6}cqh)` }}
            />
            <span className="blast-label absolute bottom-3 left-1/2 rounded bg-mint px-1.5 py-0.5 font-mono text-[11px] font-semibold whitespace-nowrap text-abyss">
              +{sol(w.sol)} SOL
            </span>
          </div>
        )
      })}

      {pickedBubble && !small && <Inspector bubble={pickedBubble} market={market} names={names} onClose={() => pick(null)} />}
    </div>
  )
}

const isLabelled = (b: Bubble, market: MarketView, names: NameMode, small: boolean) => {
  const who = nameOf(market, b.wallet, names)
  return b.place != null || who.isYou || (!small && who.isCast)
}
// #2 takes the left side (when there is room) so its label rarely lands on #1's.
const labelsLeft = (b: Bubble) => (b.place === 2 ? b.x > 28 : b.x > 72)

const pinOf = (b: Bubble) => (b.earlier && b.place ? pinOffset(b.place) : 0)

/** A dot's diameter as a CSS expression. Paid dots are at least 16px, so their place number fits on a phone. */
const dotSize = (b: Bubble) => (b.place ? `max(16px, ${b.d}px * var(--bubble-scale))` : `${b.d}px * var(--bubble-scale)`)

/**
 * Paid wallets bunch up: the deepest often bought early, at the left edge.
 * A paid label that would run over another paid dot on its line starts just
 * past the rightmost such dot instead, as a CSS margin in the stage's own
 * units (% of width, plus the pinned offset and dot sizes in px). Each paid
 * label leads with its place, so the move can't pin it on the wrong dot.
 */
function labelShifts(bubbles: Bubble[], nudges: Map<string, number>): Map<string, string> {
  const paid = bubbles.filter(b => b.place)
  const out = new Map<string, string>()
  for (const b of paid) {
    if (labelsLeft(b)) continue
    const y = b.y + (nudges.get(b.wallet) ?? 0) * 4.5
    let last: Bubble | null = null
    for (const q of paid) {
      if (q === b || Math.abs(q.y - y) > 4.2 || q.x - b.x > 17) continue
      const right = q.x > b.x + 0.01 || (Math.abs(q.x - b.x) <= 0.01 && pinOf(q) > pinOf(b))
      if (right && (!last || q.x > last.x || (q.x === last.x && pinOf(q) > pinOf(last)))) last = q
    }
    if (last) {
      out.set(
        b.wallet,
        `calc(6px + ${(last.x - b.x).toFixed(3)}cqw + ${pinOf(last) - pinOf(b)}px + (${dotSize(last)} - ${dotSize(b)}) / 2)`,
      )
    }
  }
  return out
}

/**
 * Labels that would sit on top of each other get pushed a line up or down.
 * Positions are in % of the stage; a label is roughly 16% wide and 4% tall.
 */
function labelNudges(bubbles: Bubble[], market: MarketView, names: NameMode, small: boolean): Map<string, number> {
  const placed: { x0: number; x1: number; y: number }[] = []
  const out = new Map<string, number>()
  const order = bubbles.filter(b => isLabelled(b, market, names, small)).sort((a, b) => (a.place ?? 9) - (b.place ?? 9))
  for (const b of order) {
    const left = labelsLeft(b)
    const [x0, x1] = left ? [b.x - 17, b.x - 1] : [b.x + 1, b.x + 17]
    let nudge = 0
    // Five paid wallets can bunch in one corner: look up to four lines away for a free one.
    for (const n of [0, 1, -1, 2, -2, 3, -3, 4, -4]) {
      const y = b.y + n * 4.5
      if (!placed.some(p => p.x0 < x1 && x0 < p.x1 && Math.abs(p.y - y) < 4.2)) {
        nudge = n
        break
      }
    }
    placed.push({ x0, x1, y: b.y + nudge * 4.5 })
    out.set(b.wallet, nudge)
  }
  return out
}

/** How far right a leader pinned at the left edge sits, so pinned #1, #2 and #3 don't stack. */
const pinOffset = (place: number) => (place - 1) * 22

function BubbleDot({
  b,
  market,
  names,
  small,
  nudge,
  labelShift,
  picked,
  onClick,
}: {
  b: Bubble
  market: MarketView
  names: NameMode
  small: boolean
  nudge: number
  /** A CSS margin that starts the label past the other paid dots on its line, so it doesn't cover their numbers. */
  labelShift?: string
  picked: boolean
  onClick: () => void
}) {
  const who = nameOf(market, b.wallet, names)
  const dd = b.row.verdict.drawdownPct
  const labelled = isLabelled(b, market, names, small)
  const labelLeft = labelsLeft(b)
  const size = `calc(${dotSize(b)})`
  const status = b.row.verdict.eligible ? (b.place ? `paid #${b.place} if the round ended now` : 'qualifies') : (b.row.verdict.blocker ?? '')
  // On the small homepage stage, only the wallets that matter take a tab stop; the rest are scenery.
  const scenery = small && !b.place && !who.isYou

  return (
    <button
      type="button"
      onClick={onClick}
      tabIndex={scenery ? -1 : undefined}
      aria-hidden={scenery || undefined}
      aria-label={`${who.name}: ${pct(dd)} versus average buy, ${status}`}
      aria-pressed={picked}
      // Moved with transform, not left/top, so a tick repaints on the compositor instead of re-laying out every bubble.
      // Size changes snap: animating width and height would re-lay out the stage on every tick.
      // The ::before pad makes even the smallest dot a 24px target.
      className={`group absolute top-0 left-0 rounded-full transition-transform duration-500 ease-out before:absolute before:-inset-[9px] before:rounded-full before:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white motion-reduce:transition-none ${
        b.place || who.isYou ? 'z-10' : b.kind === 'out' ? 'z-0 opacity-70' : 'z-[5]'
      } ${b.kind === 'cooldown' || b.kind === 'shallow' ? 'opacity-80' : ''}`}
      // Leaders pinned at the left edge (first buy before the window) sit 22px apart so their numbers stay readable.
      style={{
        transform: `translate(calc(${b.x.toFixed(3)}cqw - 50% + ${pinOf(b)}px), calc(${b.y.toFixed(3)}cqh - 50%))`,
        width: size,
        height: size,
      }}
    >
      {b.kind === 'holding' ? (
        <span className="absolute inset-0 rounded-full" style={{ background: `conic-gradient(var(--color-amber) ${b.holdProgress * 360}deg, #ffbd4a2e 0)` }}>
          <span className="absolute inset-[2px] rounded-full bg-sea" />
          <span className="absolute inset-[4px] rounded-full bg-accent/35" />
        </span>
      ) : (
        <span className={`absolute inset-0 rounded-full ${FILL[b.kind]}`} />
      )}
      {b.kind === 'out' && <span className="absolute inset-0 grid place-items-center font-mono text-[11px] text-red">✕</span>}
      {(who.isYou || picked) && <span className="absolute -inset-[3px] rounded-full ring-2 ring-white" />}
      {b.place != null && (
        <span className="absolute inset-0 grid place-items-center font-mono text-[11px] font-bold text-abyss">{b.place}</span>
      )}

      <span
        style={{ transform: `translateY(calc(-50% + ${nudge * 4.5}cqh))`, marginLeft: labelLeft ? undefined : labelShift }}
        className={`pointer-events-none absolute top-1/2 rounded bg-abyss/90 px-1.5 py-0.5 font-mono text-[11px] whitespace-nowrap transition-opacity ${
          labelLeft ? 'right-full mr-1.5' : 'left-full ml-1.5'
        } ${
          !labelled
            ? 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
            : (b.place ?? 0) > 3 && !picked
              ? // On a phone, five paid labels in one cluster cover each other: #4 and #5 show when picked or focused.
                'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 sm:opacity-100'
              : 'opacity-100'
        }`}
      >
        {b.place != null && <span className="mr-1.5 font-semibold text-mint">#{b.place}</span>}
        <span className={who.isYou ? 'font-semibold text-white' : 'text-ink'}>{who.name}</span>
        {b.place != null && b.payout != null ? (
          <span className="ml-1.5 text-mint">+{sol(b.payout)} SOL</span>
        ) : (
          <span className="ml-1.5 text-ink-3">{pct(dd)}</span>
        )}
      </span>
    </button>
  )
}

function Inspector({ bubble, market, names, onClose }: { bubble: Bubble; market: MarketView; names: NameMode; onClose: () => void }) {
  const { row } = bubble
  const who = nameOf(market, row.holder.wallet, names)
  const close = useRef<HTMLButtonElement>(null)

  // Focus moves into the panel when it opens and back to the dot when it closes.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    close.current?.focus()
    return () => before?.focus?.()
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      role="dialog"
      aria-label={`${who.name} details`}
      className="rise-in absolute inset-x-3 bottom-3 z-40 max-h-[75%] overflow-y-auto rounded-xl border border-line-strong bg-deep p-4 sm:inset-x-auto sm:top-3 sm:right-3 sm:bottom-auto sm:w-80"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className={`truncate font-semibold ${who.isYou ? 'text-white' : ''}`}>{who.name}</p>
          {who.blurb && <p className="text-xs text-ink-3">{who.blurb}</p>}
          <p className="mt-0.5 truncate font-mono text-[11px] text-ink-3">{row.holder.wallet}</p>
        </div>
        <button
          ref={close}
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="-m-2.5 grid size-11 shrink-0 place-items-center rounded text-ink-3 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
        >
          ✕
        </button>
      </div>
      <div className="mt-2">
        <StatusChip verdict={row.verdict} place={row.place} winners={market.rules.shares.length} />
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-2 font-mono text-xs">
        <div>
          <dt className="text-[11px] text-ink-3 uppercase">vs counted avg</dt>
          <dd className={(row.verdict.drawdownPct ?? 0) < 0 ? 'text-red' : 'text-ink'}>{pct(row.verdict.drawdownPct)}</dd>
        </div>
        <div>
          <dt className="text-[11px] text-ink-3 uppercase">Down</dt>
          <dd>
            {sol(row.verdict.countedLossSol)} SOL
            {(row.holder.paidSol ?? 0) > 0 && <span className="block text-[11px] text-ink-3">{sol(row.holder.paidSol!)} already paid</span>}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] text-ink-3 uppercase">Holds</dt>
          <dd>{compact(row.holder.balance)}</dd>
        </div>
      </dl>
      {bubble.payout != null && (
        <p className="mt-3 rounded-lg bg-mint/10 px-3 py-2 text-sm text-ink-2">
          Gets <span className="font-mono font-semibold text-mint">{sol(bubble.payout)} SOL</span> if the round ended now.
        </p>
      )}
      <div className="mt-4">
        <Checklist verdict={row.verdict} />
      </div>
    </div>
  )
}

/** What the shapes on the stage mean. */
export function StageLegend({ rules }: { rules: Rules }) {
  const n = rules.shares.length
  const items: [string, string][] = [
    ['bg-mint', `In line to be paid at 0:00 (${n === 1 ? 'the deepest one that qualifies' : `the ${n} deepest that qualify`})`],
    ['bg-accent/85', 'Qualifies'],
    ['border-2 border-amber', `In the ${rules.minHoldMinutes}-min hold`],
    ['border border-dashed border-mint/70', 'Won last round, sits out'],
    ['bg-ink-3/40', `Above its counted avg, under ${rules.minLossSol} SOL down, or under ${rules.minBalance.toLocaleString('en-US')} tokens`],
    ['border border-red/70', 'Sold or sent tokens: out'],
  ]
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-ink-3">
      {items.map(([cls, text]) => (
        <li key={text} className="flex items-center gap-2">
          <span aria-hidden className={`size-3 shrink-0 rounded-full ${cls}`} />
          {text}
        </li>
      ))}
    </ul>
  )
}
