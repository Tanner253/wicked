'use client'

import { useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent } from 'react'
import { flushSync } from 'react-dom'
import { useMoney } from '@/components/site/Money'
import { useListing } from '@/data/hooks'
import { FEATURED_SLUG } from '@/data/tokens'
import { marketCap } from '@/data/view'
import { boardNow, leaveAddress, loadPrize, prizeNow, watchBoard } from '@/game/post'
import { PLACES, canBePaid, looksSecret, prizesAt } from '@/game/prizes'
import { shortAddress } from '@/lib/format'
import { addressIn } from '@/lib/my-wallet'
import { PRACTICE_RUN } from '@/live/public'

/** $WICK's market cap in dollars, whichever currency the page shows. Null while it isn't known. */
export function useCap(): number | null {
  const market = useListing(FEATURED_SLUG)?.market
  const { rate } = useMoney()
  // In a practice run the coin on the site is somebody else's.
  return market && rate && !PRACTICE_RUN ? marketCap(market) * rate : null
}

/** The end screen is a slip of cream paper, the page is dark. */
const LOOKS = {
  slip: { box: 'run-claim mt-3 border-t border-abyss/25 pt-3 text-sm', note: 'text-abyss/70', bad: 'font-semibold', field: 'run-name', put: 'run-put', link: 'run-plain' },
  page: {
    box: 'mt-5 max-w-2xl rounded-lg border border-line bg-deep px-4 py-3 text-sm',
    note: 'text-ink-3',
    bad: 'text-amber',
    field: 'min-h-11 min-w-0 rounded-lg border border-line-strong bg-abyss px-3 font-mono text-base text-ink sm:text-sm placeholder:text-ink-3 focus:border-accent-text focus:outline-none',
    put: 'min-h-11 rounded-lg bg-accent px-5 font-semibold text-white hover:bg-accent-2 disabled:opacity-55',
    link: 'font-semibold whitespace-nowrap underline underline-offset-4',
  },
} as const

/**
 * Where a prize would go, for whoever is among the first three of the week.
 * Shown to that browser alone, and only once prizes are unlocked: until then
 * there is nothing to ask an address for.
 */
export function PrizeClaim({ on }: { on: keyof typeof LOOKS }) {
  const prize = useSyncExternalStore(watchBoard, prizeNow, () => undefined)
  const board = useSyncExternalStore(watchBoard, boardNow, () => undefined)
  const { state } = prizesAt(useCap())
  // The market cap goes both ways. A form somebody is typing in stays.
  const [open, setOpen] = useState(state === 'open')
  if (!open && state === 'open') setOpen(true)
  const [changing, setChanging] = useState(false)
  const [text, setText] = useState('')
  const [bad, setBad] = useState('')
  /** What was just sent, to check by eye. The server never says it back. */
  const [kept, setKept] = useState('')
  const [busy, setBusy] = useState(false)
  const note = useId()
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (open && board) loadPrize()
  }, [open, board])

  if (!open || !prize || prize.place > PLACES) return null
  const look = LOOKS[on]

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (looksSecret(text)) {
      setText('')
      return setBad('That looks like a secret key or a seed phrase. It went nowhere. Never paste one into any site.')
    }
    const address = addressIn(text)
    if (!address || !canBePaid(address)) return setBad('That isn’t a wallet’s public address. Copy it from your wallet app and paste it whole.')
    setBusy(true)
    const no = await leaveAddress(address)
    setBusy(false)
    setBad(no?.error ?? '')
    if (no) return
    flushSync(() => {
      setKept(address)
      setText('')
      setChanging(false)
    })
    // The field is gone, and the keyboard with it: on to what it says now.
    box.current?.querySelector<HTMLElement>('[role=status]')?.focus({ preventScroll: true })
  }
  const change = () => {
    flushSync(() => setChanging(true))
    box.current?.querySelector('input')?.focus()
  }

  return (
    <div ref={box} className={look.box} onPointerDown={e => e.stopPropagation()}>
      {!prize.can ? (
        <p>Your run can’t win a prize: it wasn’t on a course from the site. That happens offline, after a long pause, or when it’s saved more than 20 minutes late.</p>
      ) : prize.left && !changing ? (
        <p role="status" tabIndex={-1} className="flex items-baseline justify-between gap-3">
          <span>
            Address saved{kept && <>: <b className="font-mono">{shortAddress(kept)}</b></>}. It isn’t shown on the board.
          </span>
          <button type="button" onClick={change} className={look.link}>
            Change it
          </button>
        </p>
      ) : (
        <form onSubmit={submit} className="grid gap-2">
          <p>
            {/* On the slip, the line above has just said so. */}
            {on === 'page' && <b>Of this week’s runs that can win, yours is no. {prize.place}. </b>}
            If there is a prize, where would it go?
          </p>
          <div className="grid grid-cols-[1fr_auto] gap-2.5">
            {/* No maxLength: half of a secret key pasted here could pass for an address. */}
            <input
              value={text}
              onChange={e => {
                setText(e.target.value)
                setBad('')
              }}
              aria-label="Your public Solana address"
              aria-describedby={note}
              aria-invalid={!!bad}
              placeholder="Solana address"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              enterKeyHint="send"
              className={look.field}
            />
            <button type="submit" disabled={busy || !text.trim()} className={look.put}>
              {busy ? 'Saving' : 'Save it'}
            </button>
          </div>
          <p id={note} role={bad ? 'alert' : undefined} className={`text-xs ${bad ? look.bad : look.note}`}>
            {bad || 'Only the public address. Never a wallet connection, a signature, a seed phrase or a key.'}
          </p>
        </form>
      )}
    </div>
  )
}
