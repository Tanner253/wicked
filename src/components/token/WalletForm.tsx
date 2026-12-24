'use client'

import { useRef, useState, useSyncExternalStore } from 'react'
import { addressIn, setMyWallet } from '@/lib/my-wallet'
import { usePush } from '@/lib/push'

const never = () => () => {}
/** Whether this browser lets a page read the clipboard when a button asks for it. */
const canRead = () => typeof navigator.clipboard?.readText === 'function'

/** Asks for the visitor's own wallet address, to follow it on every page. */
export function WalletForm({ id, label, example }: { id?: string; label: string; example?: { wallet: string; text: string } | null }) {
  const [text, setText] = useState('')
  const [bad, setBad] = useState<string | null>(null)
  const field = useRef<HTMLInputElement>(null)
  const alerts = usePush()
  const paste = useSyncExternalStore(never, canRead, () => false) && text === ''
  const fromClipboard = async () => {
    // Refused: the field is ready to paste into by hand.
    const clip = await navigator.clipboard.readText().catch(() => null)
    const found = clip && addressIn(clip)
    if (found) return setMyWallet(found)
    field.current?.focus()
    if (clip != null) setBad('No Solana address on your clipboard. Copy yours from your wallet app first.')
  }
  return (
    <form
      id={id}
      className="scroll-mt-40 grid grid-cols-1 gap-x-6 gap-y-2 rounded-lg border border-line bg-deep px-4 py-3 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center"
      onSubmit={e => {
        e.preventDefault()
        const found = addressIn(text)
        setBad(found ? null : 'That isn’t a Solana address. Copy it from your wallet app and paste it whole.')
        if (found) setMyWallet(found)
      }}
    >
      <label htmlFor="my-wallet" className="display text-xl font-semibold">
        {label}
      </label>
      <div className="grid grid-cols-1 gap-1.5">
        <div className="flex gap-2">
          <input
            id="my-wallet"
            ref={field}
            value={text}
            onChange={e => {
              setText(e.target.value)
              setBad(null)
            }}
            placeholder="Wallet address"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            aria-invalid={bad != null}
            aria-describedby="my-wallet-note"
            className="min-h-11 min-w-0 flex-1 rounded-lg border border-line-strong bg-abyss px-3 font-mono text-base text-ink sm:text-sm placeholder:text-ink-3 focus:border-accent-text focus:outline-none"
          />
          <button type={paste ? 'button' : 'submit'} onClick={paste ? fromClipboard : undefined} className="min-h-11 min-w-24 rounded-lg bg-accent px-5 font-semibold text-white hover:bg-accent-2">
            {paste ? 'Paste' : 'Check'}
          </button>
        </div>
        <p id="my-wallet-note" role={bad ? 'alert' : undefined} className={`text-xs ${bad ? 'text-amber' : 'text-ink-3'}`}>
          {bad ?? (alerts ? 'Only the public address. Nothing to connect or sign. Your alerts are on, so we keep it with them to tell you when it’s paid.' : 'Only the public address. Nothing to connect or sign, and it stays in this browser.')}
          {example && !bad && (
            <button type="button" onClick={() => setMyWallet(example.wallet)} className="ml-2 text-accent-text hover:underline">
              {example.text}
            </button>
          )}
        </p>
      </div>
    </form>
  )
}
