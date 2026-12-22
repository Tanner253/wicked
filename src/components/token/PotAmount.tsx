'use client'

import { useEffect, useRef } from 'react'
import { useMoney } from '@/components/site/Money'
import { Roll } from '@/components/site/Roll'
import { potStep, type PotMark } from '@/lib/pot-step'

/** The pot, counting up as fees come in, with a slip that says how much just did. */
export function PotAmount({ sol, round }: { sol: number; round: number }) {
  const money = useMoney()
  const { currency, rate, signed } = money
  const slip = useRef<HTMLSpanElement>(null)
  const mark = useRef<PotMark | null>(null)
  useEffect(() => {
    const step = potStep(mark.current, { round, sol, at: Date.now() })
    mark.current = step.mark
    const el = slip.current
    if (!step.came || !el) return
    // Less than a cent reads as nothing in dollars.
    el.textContent = currency === 'usd' && step.came * (rate ?? 0) >= 0.01 ? signed(step.came) : `+${step.came.toFixed(4)} SOL`
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const rest = 'rotate(-2deg)'
    el.animate(
      still
        ? [{ opacity: 1 }, { opacity: 1 }]
        : [
            { opacity: 1, transform: `translateY(10px) scale(0.7) ${rest}`, easing: 'cubic-bezier(0.2, 1.6, 0.4, 1)' },
            { opacity: 1, transform: rest, offset: 0.1 },
            { opacity: 1, transform: rest, offset: 0.88, easing: 'ease-in' },
            { opacity: 0, transform: `translateY(-12px) ${rest}` },
          ],
      { duration: 2_000 },
    )
  }, [sol, round, currency, rate, signed])
  const text = money.fmt(sol)
  return (
    <span className="relative inline-block">
      <span className="sr-only">{text}</span>
      <Roll text={text} />
      <span ref={slip} aria-hidden className="pointer-events-none absolute bottom-1 left-full ml-2 rounded-sm bg-amber px-1.5 py-0.5 text-xs font-bold whitespace-nowrap text-abyss opacity-0" />
    </span>
  )
}
