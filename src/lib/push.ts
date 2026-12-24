import { useSyncExternalStore } from 'react'

/**
 * Alerts that arrive with the site closed, on a computer or a phone. The
 * browser gives this page an address at its maker's message service; our server
 * keeps that address with the wallet typed in here, and sends to it
 * (live/push.ts). Switching off deletes both.
 */

const KEY = 'wicked.push'
/** Signed up again after this long, so a browser in use is never forgotten. */
const AGAIN_MS = 7 * 86_400_000

interface Kept {
  endpoint: string
  wallet: string | null
  at: number
}

const listeners = new Set<() => void>()
function keep(kept: Kept | null) {
  try {
    if (kept) localStorage.setItem(KEY, JSON.stringify(kept))
    else localStorage.removeItem(KEY)
  } catch {
    // Nowhere to remember it: the switch shows off next time, and works again when pressed.
  }
  for (const l of listeners) l()
}
function kept(): Kept | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null')
  } catch {
    return null
  }
}

export const canPush = () => 'serviceWorker' in navigator && 'PushManager' in window && typeof Notification === 'function'

/** An iPhone or iPad that shows the site in a tab. There, only an app on the Home Screen may send alerts. */
export const needsHomeScreen = () => !canPush() && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1))

/** The browser inside another Android app, such as X's: it has no alerts at all, while the phone's own browser does. */
export const needsOwnBrowser = () => !canPush() && /Android/.test(navigator.userAgent)

const isOn = () => {
  try {
    return canPush() && Notification.permission === 'granted' && localStorage.getItem(KEY) != null
  } catch {
    return false
  }
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
/** Whether this browser gets alerts with the site closed. */
export const usePush = () => useSyncExternalStore(subscribe, isOn, () => false)

async function ask(method: 'POST' | 'DELETE', body: object): Promise<string | null> {
  const res = await fetch('/api/push', { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  if (res.ok) return null
  return ((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? 'Something didn’t answer.'
}

const SORRY = 'Your browser couldn’t switch alerts on. Try again in a minute.'

async function signUp(wallet: string | null): Promise<string | null> {
  await navigator.serviceWorker.register('/alerts.js')
  const { pushManager } = await navigator.serviceWorker.ready
  const res = await fetch('/api/push')
  if (!res.ok) return 'Alerts aren’t available right now.'
  const { key } = (await res.json()) as { key: string }
  const how = { userVisibleOnly: true, applicationServerKey: key }
  // One made with another key has to go before there can be a new one.
  const sub = await pushManager.subscribe(how).catch(async () => {
    await (await pushManager.getSubscription())?.unsubscribe()
    return pushManager.subscribe(how)
  })
  const { endpoint, keys } = sub.toJSON()
  const error = await ask('POST', { endpoint, p256dh: keys?.p256dh, auth: keys?.auth, wallet })
  if (!error) keep({ endpoint: endpoint!, wallet, at: Date.now() })
  return error
}

/** Null when they are on, or else why not. Has to be called from a click: the browser asks its owner. */
export async function pushOn(wallet: string | null): Promise<string | null> {
  if ((await Notification.requestPermission()) !== 'granted') return 'Your browser blocks alerts from this site. Allow notifications in its site settings, then try again.'
  return signUp(wallet).catch(() => SORRY)
}

export async function pushOff(): Promise<void> {
  const was = kept()
  keep(null)
  const sub = await navigator.serviceWorker.getRegistration('/alerts.js').then(r => r?.pushManager.getSubscription()).catch(() => null)
  const endpoint = sub?.endpoint ?? was?.endpoint
  // Without the browser's own part a message can't arrive, whether our server hears of it or not.
  await sub?.unsubscribe().catch(() => undefined)
  if (endpoint) await ask('DELETE', { endpoint }).catch(() => undefined)
}

/** On a visit: follows a wallet that has changed, and signs up again now and then. */
export async function pushKeep(wallet: string | null, now = Date.now()): Promise<void> {
  const was = kept()
  if (!was || !isOn() || (was.wallet === wallet && now - was.at < AGAIN_MS)) return
  await signUp(wallet).catch(() => undefined)
}
