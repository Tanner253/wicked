'use client'

import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { burnedBy, type Graduation } from '@/live/graduation'
import { solscanAccount, solscanTx } from '@/live/public'
import { Flame } from './Flame'
import './graduation-burn.css'

const PLAY_MS = 4_500
const whole = (n: number) => Math.round(n).toLocaleString('en-US')
const when = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

/** The coin leaving pump.fun's curve: one stick for each burn that came with it, as tall as it was big. They go off in order once they can be seen. */
export function GraduationBurn({ ticker, graduation }: { ticker: string; graduation: Graduation }) {
  const { boost } = graduation
  const root = useRef<HTMLDivElement>(null)
  const count = useRef<HTMLSpanElement>(null)
  const [take, setTake] = useState(0)
  const most = Math.max(...boost.burns.map(([, n]) => n))

  useEffect(() => {
    const el = root.current
    if (!el || take > 0) return
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setTake(1), { threshold: 0.3 })
    io.observe(el)
    return () => io.disconnect()
  }, [take])

  // The number is set directly: it changes with every frame.
  useEffect(() => {
    if (take === 0 || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const began = performance.now()
    let frame = 0
    const step = (now: number) => {
      const share = (now - began) / PLAY_MS
      if (count.current) count.current.textContent = whole(burnedBy(graduation, share))
      if (share < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [take, graduation])

  return (
    <div ref={root} className="mt-10 grid items-end gap-x-10 gap-y-8 lg:grid-cols-[1fr_1.5fr]">
      <div>
        <h3 className="display text-2xl leading-tight font-semibold sm:text-3xl">The day ${ticker} graduated</h3>
        <p className="mt-3">
          <span className="sr-only">{whole(boost.tokens)}</span>
          <span ref={count} aria-hidden className="display text-[2.6rem] leading-none font-semibold tabular sm:text-6xl">
            {whole(boost.tokens)}
          </span>{' '}
          <span className="block font-semibold">
            ${ticker} burned in {boost.burns.length} blasts, in under {Math.ceil(boost.burns[boost.burns.length - 1][0] / 60)} minutes
          </span>
        </p>
        <p className="mt-3 text-abyss/80">
          On {when.format(graduation.at)} UTC the coin left pump.fun&rsquo;s launch curve for its own trading pool. Of the {Math.round(graduation.curveSol)} SOL the curve had collected,{' '}
          {graduation.poolSol.toFixed(1)} went into the pool. The other {boost.sol.toFixed(1)} bought ${ticker} and burned it. That was pump.fun&rsquo;s program, not our fees.
        </p>
        <p className="mt-2 flex flex-wrap gap-x-6 text-sm font-semibold">
          <a href={solscanTx(graduation.sig)} target="_blank" rel="noopener noreferrer" className="grad-link">
            The move <span aria-hidden>↗</span>
          </a>
          <a href={solscanAccount(boost.account)} target="_blank" rel="noopener noreferrer" className="grad-link">
            All {boost.burns.length} burns <span aria-hidden>↗</span>
          </a>
          <button type="button" onClick={() => setTake(n => n + 1)} className="grad-link motion-reduce:hidden">
            Light it again
          </button>
        </p>
      </div>
      <div key={take} className={`grad-row ${take ? 'go' : ''}`} role="img" aria-label={`${boost.burns.length} sticks of dynamite, one for each burn. The biggest burned ${whole(most)} $${ticker}.`}>
        {boost.burns.map(([, n], i) => (
          <span key={i} title={`${whole(n)} $${ticker}`} style={{ height: `${(n / most) * 100}%`, '--at': `${Math.round((i / boost.burns.length) * PLAY_MS)}ms` } as CSSProperties}>
            <i />
            <Flame className="grad-flame" />
          </span>
        ))}
      </div>
    </div>
  )
}
