'use client'

import { useRouter } from 'next/navigation'
import { useId, useState, type FormEvent } from 'react'
import { isAddress } from '@/live/address'
import { mintFrom } from '@/lib/coin-profile'

interface Words {
  /** Where the coin's own page is, up to its address. */
  to: '/launch' | '/what-if'
  label: string
  button: string
  help: string
}

const LIST: Words = {
  to: '/launch',
  label: 'Start with your coin',
  button: 'Check my coin',
  help: 'Any pump.fun coin paired with SOL whose creator fees you control. Checking it costs nothing.',
}

/** The first step: which coin. Everything after it happens on that coin's own page, which can be left and come back to. */
export function StartListing({ words: { to, label, button, help } = LIST }: { words?: Words }) {
  const id = useId()
  const router = useRouter()
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const mint = mintFrom(value)
    if (isAddress(mint)) return router.push(`${to}/${mint}`)
    setError(value.trim() ? 'That isn’t a coin’s address. Copy it from the coin’s page on pump.fun.' : 'Paste a coin’s address first.')
    document.getElementById(id)?.focus()
  }

  return (
    <form onSubmit={submit} noValidate className="max-w-2xl">
      <label htmlFor={id} className="display text-2xl font-semibold">
        {label}
      </label>
      <div className="mt-3 flex flex-col gap-3 sm:flex-row">
        <input
          id={id}
          value={value}
          onChange={e => {
            setValue(e.target.value)
            setError(null)
          }}
          placeholder="Coin address or pump.fun link"
          spellCheck={false}
          autoComplete="off"
          aria-invalid={error != null}
          aria-describedby={`${id}-help`}
          className="min-w-0 flex-1 rounded-lg border border-line bg-deep/60 px-3 py-2.5 font-mono text-base text-ink placeholder:text-ink-3 focus:border-accent-text focus:outline-none sm:text-sm"
        />
        <button type="submit" className="min-h-11 rounded-lg bg-accent px-5 py-2.5 font-semibold text-white hover:bg-accent-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          {button}
        </button>
      </div>
      <p id={`${id}-help`} role={error ? 'alert' : undefined} className={`mt-2 text-sm ${error ? 'text-red-text' : 'text-ink-3'}`}>
        {error ?? help}
      </p>
    </form>
  )
}
