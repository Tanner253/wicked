'use client'

import { useState } from 'react'
import { SPEEDS } from '@/data/demo-universe'
import { useDemoUniverse } from '@/data/hooks'

/**
 * Always visible while the site runs on demo data, so nobody mistakes a
 * simulated payout for a real one. Also sets how fast demo time runs.
 */
export function DemoBar() {
  const universe = useDemoUniverse()
  const [open, setOpen] = useState(false)

  return (
    <div className="border-b border-amber/20 bg-amber/[0.07] text-xs">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-1.5 sm:px-6">
        <p className="text-ink-2">
          <span className="mr-1.5 inline-block size-1.5 rounded-full bg-amber align-middle" aria-hidden />
          <strong className="font-semibold text-amber">Demo data.</strong>{' '}
          <span className="sm:hidden">All simulated.</span>
          <span className="hidden sm:inline">Every token, trade and payout on this site is simulated by the real rules engine.</span>
          {universe?.speed === 0 && <span className="ml-1.5 text-amber">Paused: press 1× to run it.</span>}
        </p>
        <button
          type="button"
          onClick={() => setOpen(o => !o)}
          aria-expanded={open}
          aria-controls="demo-speed-group"
          className="min-h-11 rounded px-2 font-mono text-ink-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-amber sm:hidden"
        >
          demo speed {universe?.speed === 0 ? "· paused" : `· ${universe?.speed ?? ""}×`} {open ? "▴" : "▾"}
        </button>
        <div id="demo-speed-group" role="group" aria-labelledby="demo-speed" className={`${open ? 'flex' : 'hidden'} w-full items-center gap-1.5 pb-1 font-mono sm:flex sm:w-auto sm:pb-0`}>
          <span id="demo-speed" className="mr-1 text-ink-3">
            demo speed
          </span>
          {SPEEDS.map(s => (
            <button
              key={s}
              type="button"
              disabled={!universe}
              aria-pressed={universe?.speed === s}
              onClick={() => universe?.setSpeed(s)}
              className={`min-h-11 min-w-11 rounded px-2.5 py-1 sm:min-h-8 sm:min-w-9 focus-visible:outline-2 focus-visible:outline-amber ${universe?.speed === s ? 'bg-amber text-abyss' : 'text-ink-2 hover:text-ink'}`}
            >
              {s === 0 ? 'pause' : `${s}×`}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
