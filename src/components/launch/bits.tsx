'use client'

import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { solscanAccount } from '@/live/public'
import { openIn, subscribeWallets, walletApps, type WalletApp } from '@/lib/wallet'

/** Small pieces the listing pages share. */

export const BUTTON = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-accent px-5 py-2.5 font-semibold text-white hover:bg-accent-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50'
export const PLAIN = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-line-strong px-4 py-2.5 text-sm hover:border-ink-3 disabled:opacity-50'
export const LABEL = 'font-mono text-[11px] tracking-wider text-ink-3 uppercase'
export const FIELD = 'mt-1.5 w-full rounded-lg border border-line bg-deep/60 px-3 py-2.5 font-mono text-base text-ink placeholder:text-ink-3 focus:border-accent-text focus:outline-none sm:text-sm'

/** Its text is ours and can be shown as it is. A wallet's own errors can't: most are codes. */
export class Told extends Error {}

/** The server's clock minus this computer's. A signature made by a clock that is minutes off would be turned down. */
let ahead = 0
export const siteNow = () => Date.now() + ahead
/** Every answer says when it was sent. A second or two of travel is no reason to make a countdown jump. */
export function hearClock(res: Response) {
  const at = Date.parse(res.headers.get('date') ?? '')
  if (Math.abs(at - siteNow()) > 3_000) ahead = at - Date.now()
}

/** Posts JSON to our server. Rejects with words for the visitor, from the server if it had any. */
export async function post(path: string, body: unknown): Promise<Response> {
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
  if (!res) throw new Told('Couldn’t reach the site. Check your connection and try again.')
  hearClock(res)
  if (!res.ok) throw new Told(await errorOf(res))
  return res
}
export const errorOf = async (res: Response) => ((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? 'Something didn’t answer. Try again in a moment.'

/** Whether somebody pressed No in their wallet. What the network turned down, or may have, isn't that: it could have been sent. */
export function saidNo(err: unknown): boolean {
  const { code, message } = (err ?? {}) as { code?: unknown; message?: unknown }
  if (code === 4001) return true
  const text = String(message ?? '')
  return /reject|denied|declin|cancel/i.test(text) && !/network|node|rpc|block|confirm|simulat|expire|time/i.test(text)
}

const NONE: readonly WalletApp[] = []
export const useWallets = () => useSyncExternalStore(subscribeWallets, walletApps, () => NONE)

const still = () => () => undefined
/** This page's own address. Empty on the server and for the first render, which must match it. */
export const usePageUrl = () =>
  useSyncExternalStore(
    still,
    () => location.origin + location.pathname,
    () => '',
  )

/** One button per wallet in this browser. */
export function WalletButtons({ wallets, verb, disabled, onPick }: { wallets: readonly WalletApp[]; verb: string; disabled: boolean; onPick: (app: WalletApp) => void }) {
  return wallets.map(app => (
    <button key={app.name} type="button" className={BUTTON} disabled={disabled} onClick={() => onPick(app)}>
      {app.icon && (
        // eslint-disable-next-line @next/next/no-img-element -- the wallet's own icon, inlined by it
        <img src={app.icon} alt="" width={20} height={20} className="size-5 rounded" />
      )}
      {verb} with {app.name}
    </button>
  ))
}

/** What to do without a wallet in this browser. On a phone these links open the page inside the wallet's app. */
export function NoWallet() {
  const url = usePageUrl()
  return (
    <div className="w-full border-l-4 border-amber pl-4 text-sm text-ink-2">
      <p>
        <span className="font-semibold text-amber">No Solana wallet in this browser.</span> Open this page where Phantom, Solflare or another one is installed. On a phone, open it inside the wallet’s app:
      </p>
      {url && (
        <p className="mt-2 flex flex-wrap gap-2">
          {openIn(url, new URL(url).origin).map(x => (
            <a key={x.name} href={x.href} className={PLAIN}>
              Open in {x.name}
            </a>
          ))}
        </p>
      )}
    </div>
  )
}

export function Copy({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2_000)
    return () => clearTimeout(timer)
  }, [copied])
  return (
    <button
      type="button"
      className={PLAIN}
      onClick={() =>
        void navigator.clipboard.writeText(value).then(
          () => setCopied(true),
          () => undefined,
        )
      }
    >
      <span aria-live="polite">{copied ? 'Copied' : label}</span>
    </button>
  )
}

/** Something to copy, in full, with its buttons beside it. */
export function CopyLine({ value, children }: { value: string; children?: ReactNode }) {
  return (
    <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-center">
      <code className="min-w-0 rounded-lg border border-line-strong bg-deep px-3 py-2.5 font-mono text-sm break-all select-all">{value}</code>
      <span className="flex shrink-0 gap-2">
        <Copy value={value} />
        {children}
      </span>
    </div>
  )
}

export const Address = ({ value }: { value: string }) => (
  <CopyLine value={value}>
    <a href={solscanAccount(value)} target="_blank" rel="noopener noreferrer" className={PLAIN}>
      Solscan ↗
    </a>
  </CopyLine>
)

/** Green once the chain says so, amber until then. */
export function Light({ on, children }: { on: boolean; children: ReactNode }) {
  return (
    <p role="status" className={`flex items-baseline gap-2 font-mono text-xs ${on ? 'text-mint' : 'text-amber'}`}>
      <span aria-hidden className={`size-2 shrink-0 rounded-full ${on ? 'bg-mint' : 'bg-amber'}`} />
      <span className="min-w-0">{children}</span>
    </p>
  )
}

export function Trouble({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="border-l-4 border-red pl-4 text-sm text-ink">
      {children}
    </p>
  )
}

/** This browser's clock, once a second. Null on the server and for the first render, which must match it. */
export function useNow(): number | null {
  const [now, setNow] = useState<number | null>(null)
  useEffect(() => {
    const first = setTimeout(() => setNow(siteNow()), 0)
    const timer = setInterval(() => setNow(siteNow()), 1_000)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [])
  return now
}
