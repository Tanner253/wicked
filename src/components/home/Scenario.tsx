'use client'

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react'
import {
  BUY_AT,
  CASES,
  END,
  PRICE_RANGE,
  QUALIFIES_AT,
  ROUND_ENDS,
  avgSteps,
  positionAt,
  priceAt,
  type Case,
  type ScenarioEvent,
  type Tone,
} from '@/demo/scenario'
import { DEFAULT_RULES } from '@/engine/rules'
import { sol } from '@/lib/format'

/** Chart minutes per second of playback: quick through the chop, slow where something happens. */
const FAST = 6.5
const SLOW = 1.3
/** How long a finished case stays on screen before the next one starts, when nobody has touched it. */
const LINGER_MS = 4500
/** React re-renders on these steps of chart time; the line itself moves every frame. */
const STEPS_PER_MIN = 2

const TOP = 30
const BOTTOM = 14
const LO = PRICE_RANGE[0] * 0.86
const HI = PRICE_RANGE[1] * 1.03

const TONE: Record<Tone, string> = {
  wait: 'bg-haze text-ink-2',
  clock: 'bg-amber/15 text-amber',
  line: 'bg-accent/25 text-accent-text',
  paid: 'bg-mint/15 text-mint',
  out: 'bg-red/15 text-red-text',
  up: 'bg-mint/15 text-mint',
}

const FINAL = new Map(CASES.map(c => [c.id, positionAt(c, END).net]))

function speedAt(events: ScenarioEvent[], t: number) {
  const near = events.some(e => t >= e.t - 0.8 && t <= e.t + 1.6) || ROUND_ENDS.some(r => Math.abs(t - r) < 0.6)
  return near ? SLOW : FAST
}

const REDUCE = '(prefers-reduced-motion: reduce)'
const onReduceChange = (cb: () => void) => {
  const mq = window.matchMedia(REDUCE)
  mq.addEventListener('change', cb)
  return () => mq.removeEventListener('change', cb)
}
const useReducedMotion = () => useSyncExternalStore(onReduceChange, () => window.matchMedia(REDUCE).matches, () => false)

const signed = (n: number, dp = 3) => `${n >= 0 ? '+' : '−'}${sol(Math.abs(n), dp)}`

/** Everything about a case that doesn't move: drawn once, then revealed left to right. */
function useGeometry(c: Case, W: number, H: number) {
  return useMemo(() => {
    const x = (m: number) => (m / END) * W
    const y = (p: number) => TOP + (1 - (p - LO) / (HI - LO)) * (H - TOP - BOTTOM)
    const line = c.prices.map((pt, i) => `${i ? 'L' : 'M'}${x(pt.t).toFixed(1)} ${y(pt.p).toFixed(1)}`).join('')
    const steps = avgSteps(c, END).map(s => {
      const seg = c.prices.filter(pt => pt.t >= s.from && pt.t <= s.to)
      const area = `M${x(s.from)} ${y(s.avg)}${seg.map(pt => `L${x(pt.t).toFixed(1)} ${y(pt.p).toFixed(1)}`).join('')}L${x(s.to)} ${y(s.avg)}Z`
      return { ...s, x0: x(s.from), x1: x(s.to), ya: y(s.avg), area }
    })
    return { x, y, line, steps }
  }, [c, W, H])
}

/**
 * The hero's worked example: one wallet bought the top, played three ways.
 * Scripted to the real rules (see demo/scenario.ts) and labelled as such.
 */
export function Scenario() {
  const [caseIdx, setCaseIdx] = useState(0)
  const [rawT, setT] = useState(0)
  const [rawPlaying, setPlaying] = useState(true)
  const [touched, setTouched] = useState(false)
  const [visible, setVisible] = useState(true)
  const [width, setWidth] = useState(560)
  const root = useRef<HTMLDivElement>(null)
  const plot = useRef<HTMLDivElement>(null)
  const reveal = useRef<SVGRectElement>(null)
  const head = useRef<SVGCircleElement>(null)
  const tRef = useRef(0)
  const id = useId()
  const c = CASES[caseIdx]
  // Someone who asked for less motion sees each case whole until they play or scrub it.
  const still = useReducedMotion() && !touched
  const t = still ? END : rawT
  const playing = rawPlaying && !still
  const ended = t >= END

  const W = width
  const H = Math.round(Math.min(330, Math.max(260, W * 0.5)))
  const g = useGeometry(c, W, H)

  // Draw the chart at its real pixel size, so its labels stay readable on a phone.
  useEffect(() => {
    const el = plot.current
    if (!el) return
    // A phone's address bar sliding away nudges the width by a pixel or two: not worth redrawing for.
    const ro = new ResizeObserver(([e]) => {
      const next = Math.max(280, Math.round(e.contentRect.width))
      setWidth(prev => (Math.abs(prev - next) < 4 ? prev : next))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Only animate while it can be seen.
  useEffect(() => {
    const el = root.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting && document.visibilityState === 'visible'))
    io.observe(el)
    const onVis = () => setVisible(document.visibilityState === 'visible' && el.getBoundingClientRect().bottom > 0)
    document.addEventListener('visibilitychange', onVis)
    return () => {
      io.disconnect()
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [])

  // The moving parts are set directly, never through props, so a re-render can't pull them back.
  const place = (tt: number) => {
    reveal.current?.setAttribute('width', (g.x(tt) + 8).toFixed(1))
    head.current?.setAttribute('cx', g.x(tt).toFixed(1))
    head.current?.setAttribute('cy', g.y(priceAt(tt, c.prices)).toFixed(1))
  }
  useLayoutEffect(() => place(still ? END : tRef.current))

  useEffect(() => {
    if (!playing || !visible) return
    let raf = 0
    let prev = performance.now()
    const frame = (now: number) => {
      // Real time even on a slow device; capped so a stalled frame can't skip a whole beat.
      const dt = Math.min(0.5, (now - prev) / 1000)
      prev = now
      const next = Math.min(END, tRef.current + dt * speedAt(c.events, tRef.current))
      if (Math.floor(next * STEPS_PER_MIN) !== Math.floor(tRef.current * STEPS_PER_MIN) || next === END) setT(next)
      tRef.current = next
      place(next)
      if (next < END) raf = requestAnimationFrame(frame)
      else setPlaying(false)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
    // place() reads the current geometry, which changes with c and W.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, visible, c, W, H])

  // Left alone, it moves on to the next case.
  useEffect(() => {
    if (touched || still || playing || !ended || !visible) return
    const timer = setTimeout(() => {
      tRef.current = 0
      setT(0)
      setCaseIdx(i => (i + 1) % CASES.length)
      setPlaying(true)
    }, LINGER_MS)
    return () => clearTimeout(timer)
  }, [touched, still, playing, ended, visible])

  function choose(i: number) {
    setCaseIdx(i)
    setTouched(true)
    const reduced = window.matchMedia(REDUCE).matches
    tRef.current = reduced ? END : 0
    setT(tRef.current)
    setPlaying(!reduced)
  }

  function scrub(v: number) {
    tRef.current = v
    setT(v)
    setPlaying(false)
    setTouched(true)
  }

  function togglePlay() {
    setTouched(true)
    if (ended) {
      tRef.current = 0
      setT(0)
      setPlaying(true)
    } else {
      tRef.current = t
      setPlaying(!playing)
    }
  }

  function onTabKey(e: KeyboardEvent<HTMLDivElement>) {
    const keys: Record<string, number> = { ArrowRight: caseIdx + 1, ArrowLeft: caseIdx - 1, Home: 0, End: CASES.length - 1 }
    if (!(e.key in keys)) return
    e.preventDefault()
    const next = (keys[e.key] + CASES.length) % CASES.length
    choose(next)
    root.current?.querySelector<HTMLButtonElement>(`[data-case="${next}"]`)?.focus()
  }

  const pos = positionAt(c, t)
  const { x, y } = g
  const past = c.events.filter(e => e.t <= t)
  const hx = x(t)
  const hy = y(priceAt(t, c.prices))
  const dd = pos.avg > 0 ? (priceAt(t, c.prices) - pos.avg) / pos.avg : null
  const ay = pos.avg > 0 ? y(pos.avg) : null
  const labelLeft = hx > W - 70
  const firstAvg = g.steps[0]
  // The label rides above the first stretch of the dashed line, once the line has been drawn past it.
  const avgLabelX = firstAvg ? firstAvg.x0 + 52 : 0
  const showAvgLabel = firstAvg != null && hx > avgLabelX + 84
  const paidCount = past.filter(e => e.kind === 'payout').length
  const final = positionAt(c, END)

  return (
    <div ref={root} className="min-w-0 rounded-xl border border-line bg-deep">
      <header className="flex items-start justify-between gap-3 px-4 pt-3">
        <div>
          <p className="font-mono text-[11px] tracking-wider text-ink-3 uppercase">Example · one wallet</p>
          <p className="mt-0.5 font-semibold">You bought the top. Four ways it plays out.</p>
        </div>
        <span className="mt-0.5 shrink-0 rounded bg-amber/15 px-1.5 py-0.5 font-mono text-[11px] text-amber">scripted</span>
      </header>
      <p className="sr-only">
        A scripted example of one wallet that buys {sol(final.putIn, 1)} SOL near the top of a pump. Choose an ending: hold while the price recovers, hold
        while it never recovers, buy more with each payout, or sell. Press Pause to read each step.
      </p>

      <div role="tablist" aria-label="Choose how it plays out" onKeyDown={onTabKey} className="mt-3 grid grid-cols-2 border-y border-line sm:grid-cols-4">
        {CASES.map((k, i) => {
          const net = FINAL.get(k.id)!
          return (
            <button
              key={k.id}
              type="button"
              role="tab"
              data-case={i}
              id={`${id}-tab-${k.id}`}
              aria-selected={i === caseIdx}
              aria-controls={`${id}-panel`}
              tabIndex={i === caseIdx ? 0 : -1}
              onClick={() => choose(i)}
              className={`relative min-h-11 px-3 py-2 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent ${
                i === caseIdx ? 'bg-haze/40 text-ink' : 'text-ink-2 hover:text-ink'
              } ${i % 2 ? 'border-l border-line' : ''} ${i > 1 ? 'border-t border-line sm:border-t-0' : ''} ${i === 2 ? 'sm:border-l' : ''}`}
            >
              <span className="block text-[15px] font-semibold">{k.label}</span>
              <span className={`block font-mono text-[11px] whitespace-nowrap ${net >= 0 ? 'text-mint' : 'text-red'}`}>net {signed(net)} SOL</span>
              {i === caseIdx && (
                <span aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 bg-accent">
                  {!touched && !still && <span className="block h-full bg-ink/70" style={{ width: `${(t / END) * 100}%` }} />}
                </span>
              )}
            </button>
          )
        })}
      </div>

      <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-tab-${c.id}`}>
        <p aria-hidden key={pos.caption} className="rise-in display min-h-[4.5rem] px-4 pt-4 text-lg leading-snug font-semibold sm:min-h-[3.75rem] sm:text-xl">
          {pos.caption}
        </p>
        <p className="sr-only" role="status">
          {`${c.label}: ${final.caption} Net ${signed(final.net)} SOL.`}
        </p>

        <div ref={plot} className="relative mt-2">
          <svg
            height={H}
            viewBox={`0 0 ${W} ${H}`}
            className="block w-full overflow-visible font-mono"
            role="img"
            aria-label={`${c.label}: the price against your average buy, with each buy and payout marked.`}
          >
            <defs>
              <clipPath id={`${id}-reveal`}>
                <rect ref={reveal} x={-8} y={-40} width={0} height={H + 80} />
              </clipPath>
              {g.steps.map((s, i) => (
                <g key={i}>
                  <clipPath id={`${id}-dn-${i}`}>
                    <rect x={s.x0} y={s.ya} width={Math.max(0, s.x1 - s.x0)} height={H} />
                  </clipPath>
                  <clipPath id={`${id}-up-${i}`}>
                    <rect x={s.x0} y={0} width={Math.max(0, s.x1 - s.x0)} height={s.ya} />
                  </clipPath>
                </g>
              ))}
            </defs>

            {[0.3, 0.55, 0.8].map(k => (
              <line key={k} x1={0} x2={W} y1={H * k} y2={H * k} className="stroke-line" strokeWidth={1} />
            ))}

            {/* Every round end: the pot pays whoever is in line. */}
            {ROUND_ENDS.map(r => (
              <line
                key={r}
                x1={x(r)}
                x2={x(r)}
                y1={TOP - 14}
                y2={H - BOTTOM + 6}
                className={`stroke-amber ${r <= t ? 'opacity-70' : 'opacity-25'}`}
                strokeWidth={1}
                strokeDasharray="2 4"
              />
            ))}

            <g clipPath={`url(#${id}-reveal)`}>
              {/* Under water in red, above it in green, measured against the average buy. */}
              {g.steps.map((s, i) => (
                <g key={i}>
                  <path d={s.area} clipPath={`url(#${id}-dn-${i})`} className="fill-red/15" />
                  <path d={s.area} clipPath={`url(#${id}-up-${i})`} className="fill-mint/15" />
                  <line x1={s.x0} x2={s.x1} y1={s.ya} y2={s.ya} className="stroke-red" strokeWidth={1.5} strokeDasharray="5 5" />
                  {i > 0 && <line x1={s.x0} x2={s.x0} y1={g.steps[i - 1].ya} y2={s.ya} className="stroke-red" strokeWidth={1.5} strokeDasharray="2 3" />}
                </g>
              ))}
              <path d={g.line} fill="none" className="stroke-ink" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            </g>
            {showAvgLabel && (
              <text x={avgLabelX} y={firstAvg.ya - 6} className="rise-in fill-red text-[12px]">
                your avg buy
              </text>
            )}

            {/* The hold clock runs from the first buy. */}
            {t >= BUY_AT && (
              <g>
                <rect x={x(BUY_AT)} y={H - 5} width={Math.max(0, x(Math.min(t, QUALIFIES_AT)) - x(BUY_AT))} height={3} rx={1.5} className="fill-amber" />
                {t >= QUALIFIES_AT - 4 && (
                  <text x={x(BUY_AT)} y={H - 9} className="fill-amber text-[11px]">
                    {DEFAULT_RULES.minHoldMinutes}-min hold
                  </text>
                )}
              </g>
            )}

            {/* How far from the average buy, right now. */}
            {ay !== null && dd !== null && Math.abs(hy - ay) > 12 && (
              <g className={dd < 0 ? 'stroke-red' : 'stroke-mint'}>
                <path d={`M${hx + (labelLeft ? -6 : 6)} ${ay}H${hx + (labelLeft ? -2 : 2)}V${hy}H${hx + (labelLeft ? -6 : 6)}`} fill="none" strokeWidth={1.5} />
                <text
                  x={hx + (labelLeft ? -10 : 10)}
                  y={(ay + hy) / 2 + 4}
                  textAnchor={labelLeft ? 'end' : 'start'}
                  className={`stroke-none text-[12px] font-semibold ${dd < 0 ? 'fill-red' : 'fill-mint'}`}
                >
                  {dd > 0 ? '+' : ''}
                  {(dd * 100).toFixed(0)}%
                </text>
              </g>
            )}

            {past
              .filter(e => e.kind === 'payout' && t - e.t < 2.5)
              .map(e => (
                <rect key={`flash-${c.id}-${e.t}`} x={x(e.t) - 16} y={0} width={32} height={H} className="pay-flash fill-ink" />
              ))}
            {past.map(e => (
              <Marker key={`${c.id}-${e.kind}-${e.t}`} e={e} x={x(e.t)} y={y(e.p)} W={W} H={H} fresh={t - e.t < 2.5} />
            ))}

            <circle ref={head} cx={-20} cy={-20} r={3.5} className="fill-ink" />
          </svg>
          <div aria-hidden className="relative h-5 font-mono text-[11px] text-ink-3">
            {ROUND_ENDS.map((r, i) => (
              <span key={r} className={`absolute -translate-x-1/2 whitespace-nowrap ${r <= t ? 'text-amber' : ''}`} style={{ left: `${(r / END) * 100}%` }}>
                R{i + 1}
                <span className="hidden sm:inline"> pays</span>
              </span>
            ))}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] items-end gap-x-6 border-t border-line px-4 pt-4">
          <div>
            <p className="font-mono text-[11px] tracking-wider text-ink-3 uppercase">Net</p>
            <p
              className={`font-mono text-4xl tabular sm:text-5xl ${pos.net > 0.0005 ? 'text-mint' : pos.net < -0.0005 ? 'text-red' : 'text-ink'}`}
            >
              <span key={`${c.id}-${paidCount}`} className={paidCount ? 'net-pop' : ''}>
                {pos.putIn > 0 ? signed(pos.net) : '0'}
              </span>
              <span className="ml-1.5 text-base text-ink-3">SOL</span>
            </p>
          </div>
          <dl className="grid gap-1 pb-1.5 font-mono text-xs text-ink-3">
            <div className="flex justify-between gap-3">
              <dt>bag worth</dt>
              <dd className="text-ink tabular">{sol(pos.bag, 3)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt>paid to you{c.id === 'stack' && pos.paid > 0 ? ', stacked' : ''}</dt>
              <dd key={pos.paid.toFixed(3)} className={pos.paid > 0 ? 'rise-in text-mint tabular' : 'tabular'}>
                {pos.paid > 0 ? `+${sol(pos.paid, 3)}` : '0'}
              </dd>
            </div>
            {pos.sold > 0 && (
              <div className="flex justify-between gap-3">
                <dt>sold for</dt>
                <dd className="rise-in text-ink tabular">{sol(pos.sold, 3)}</dd>
              </div>
            )}
            <div className="flex justify-between gap-3">
              <dt>put in</dt>
              <dd className="tabular">{sol(pos.putIn, 3)}</dd>
            </div>
          </dl>
        </div>

        <div className="mt-4 flex items-center gap-3 border-t border-line px-4 py-2">
          <button
            type="button"
            onClick={togglePlay}
            className="min-h-11 w-20 shrink-0 rounded-md border border-line-strong px-2 text-sm text-ink-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
          >
            {playing ? 'Pause' : ended ? 'Replay' : 'Play'}
          </button>
          <input
            type="range"
            min={0}
            max={END}
            step={1}
            value={Math.round(t)}
            onChange={e => scrub(Number(e.target.value))}
            aria-label="Scrub through the example"
            aria-valuetext={`minute ${Math.round(t)} of ${END}: ${pos.status[0]}`}
            className="h-11 min-w-0 flex-1 cursor-pointer accent-[var(--color-accent)]"
          />
          <span className={`shrink-0 rounded px-2 py-1 font-mono text-[11px] ${TONE[pos.status[1]]}`}>
            {pos.holdLeft != null ? `hold ${Math.ceil(pos.holdLeft)} min more` : pos.status[0]}
          </span>
        </div>
      </div>
      <p className="border-t border-line px-4 py-2.5 text-xs text-ink-3">
        Scripted to the real rules, with prices picked to show each ending. Prices often don&rsquo;t come back (see No bounce), and a payout rarely covers the loss; what you&rsquo;re paid is yours either way.
      </p>
    </div>
  )
}

const CHIP_H = 20
const charW = 7.3

function Chip({ x, y, text, className, W }: { x: number; y: number; text: string; className: string; W: number }) {
  const w = Math.round(text.length * charW + 12)
  const left = Math.min(Math.max(x - w / 2, 0), W - w)
  return (
    <g transform={`translate(${left.toFixed(1)} ${y.toFixed(1)})`}>
      <rect width={w} height={CHIP_H} rx={3} className={className} />
      <text x={w / 2} y={14} textAnchor="middle" className="fill-deep text-[12px] font-semibold">
        {text}
      </text>
    </g>
  )
}

function Marker({ e, x, y, W, H, fresh }: { e: ScenarioEvent; x: number; y: number; W: number; H: number; fresh: boolean }) {
  const below = Math.min(H - BOTTOM - CHIP_H - 6, y + 12)
  const above = Math.max(0, y - 30)
  if (e.kind === 'buy')
    return (
      <g>
        <circle cx={x} cy={y} r={5} className="fill-mint stroke-deep" strokeWidth={2} />
        <Chip x={x} y={above} W={W} text={`BUY ${sol(e.sol, 1)} SOL`} className="fill-mint" />
      </g>
    )
  if (e.kind === 'payout')
    return (
      <g>
        {fresh && <circle cx={x} cy={y} r={9} className="svg-burst fill-none stroke-mint" strokeWidth={2} />}
        <circle cx={x} cy={y} r={5} className="fill-mint stroke-deep" strokeWidth={2} />
        <Chip x={x} y={above} W={W} text={`#${e.place} +${sol(e.sol, 3)} SOL`} className="fill-mint" />
      </g>
    )
  if (e.kind === 'stack')
    return (
      <g>
        <circle cx={x} cy={y} r={4.5} className="fill-accent stroke-deep" strokeWidth={2} />
        <Chip x={x + 24} y={below} W={W} text="BOUGHT MORE" className="fill-accent-text" />
      </g>
    )
  return (
    <g>
      <circle cx={x} cy={y} r={5} className="fill-red stroke-deep" strokeWidth={2} />
      <Chip x={x + 20} y={below} W={W} text="SOLD HALF · OUT" className="fill-red" />
    </g>
  )
}
