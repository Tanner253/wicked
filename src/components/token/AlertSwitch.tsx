'use client'

import { useState, useSyncExternalStore } from 'react'
import { canAlert, setAlerts, show, useAlerts } from '@/lib/alerts'
import { useMyWallet } from '@/lib/my-wallet'
import { canPush, needsHomeScreen, needsOwnBrowser, pushOff, pushOn, usePush } from '@/lib/push'

const never = () => () => {}
type How = 'push' | 'tab' | 'iphone' | 'android' | null
/** The best this browser can do: alerts with the site closed, only from an open tab, or none. */
const how = (): How => (canPush() ? 'push' : needsHomeScreen() ? 'iphone' : canAlert() ? 'tab' : needsOwnBrowser() ? 'android' : null)

/**
 * The switch for alerts, and what to say once it is used. They come with the
 * site closed where the browser can do that, and from the open tab where not.
 */
export function useAlertSwitch() {
  const can = useSyncExternalStore(never, how, () => null)
  const wallet = useMyWallet()
  const push = usePush()
  const tab = useAlerts()
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const on = push || tab

  const turn = async (): Promise<string> => {
    if (on) {
      if (tab) await setAlerts(false)
      if (push) await pushOff()
      return push ? 'Alerts are off, and what we kept for them is deleted.' : 'Alerts are off.'
    }
    if (can === 'iphone') return 'An iPhone only allows alerts from its Home Screen: open this page in Safari, tap Share, then “Add to Home Screen”. Open Wicked from there and switch them on.'
    if (can === 'android') return 'You’re in the browser of another app, and it can’t get alerts. Open this page in Chrome and switch them on there.'
    if (can === 'push')
      return (
        (await pushOn(wallet)) ??
        `Alerts are on, also with the site closed: when the pot is nearly full or a new high opens it, about three minutes before it pays${wallet ? ', and when it pays you' : ''}. ${wallet ? '' : 'Type your wallet in under “Do I qualify?” to hear your place too. '}For that we keep this browser’s message address${wallet ? ' and your wallet’s address' : ''} until you switch them off.`
      )
    const now = await setAlerts(true)
    if (now === 'on') show({ tag: 'wicked-on', title: 'Alerts are on', body: 'This is what they look like.' })
    return now === 'on' ? 'Alerts are on while this tab stays open, also in the background: about two minutes before a round would pay you, and when you’re paid.' : 'Your browser blocks alerts from this site. Allow notifications in its site settings, then try again.'
  }
  const flip = async () => {
    setBusy(true)
    setNote(await turn())
    setBusy(false)
  }
  // A tab can only look out for a wallet it knows.
  return { possible: can != null && (can !== 'tab' || wallet != null), on, busy, note, flip }
}

export const Bell = () => (
  <svg aria-hidden viewBox="0 0 16 16" className="size-4 flex-none" fill="currentColor">
    <path d="M8 1a1 1 0 0 0-1 1v.6A4.5 4.5 0 0 0 3.5 7v3L2 12v1h12v-1l-1.5-2V7A4.5 4.5 0 0 0 9 2.6V2a1 1 0 0 0-1-1ZM6.5 14a1.5 1.5 0 0 0 3 0h-3Z" />
  </svg>
)

/** The switch on its own, for a place that isn't about the visitor's wallet. `wide` fills the width it has, everywhere or on phones only; `locked` while a new high has to open the pot first. */
export function AlertSwitch({ className = '', wide, locked }: { className?: string; wide?: 'always' | 'phone'; locked?: boolean }) {
  const { possible, on, busy, note, flip } = useAlertSwitch()
  if (!possible) return null
  return (
    <div className={className}>
      <button
        type="button"
        aria-pressed={on}
        disabled={busy}
        onClick={flip}
        className={`inline-flex ${wide ? 'w-full justify-center' : ''} ${wide === 'phone' ? 'sm:w-auto' : ''} min-h-11 items-center gap-2 rounded-lg border px-4 py-2 text-sm font-semibold whitespace-nowrap disabled:opacity-60 ${on ? 'border-mint text-mint' : 'border-line-strong text-ink hover:border-ink-3'}`}
      >
        <Bell />
        {busy ? 'One moment…' : on ? 'Alerts on' : locked ? 'Alert me when it opens' : 'Alert me when it pays'}
      </button>
      <p role="status" className={note ? 'mt-2 max-w-xl text-xs text-ink-3' : undefined}>
        {note}
      </p>
    </div>
  )
}
