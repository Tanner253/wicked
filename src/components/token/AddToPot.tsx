'use client'

import { useState } from 'react'
import { shortAddress } from '@/lib/format'

/**
 * The payout wallet's address, for anyone who wants a bigger pot. Meant to be
 * found, not seen: it sits inside a closed section. live/fees.ts counts what arrives.
 */
export function AddToPot({ wallet, given }: { wallet: string; given: string | null }) {
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null)
  const copy = async () => {
    const done = await navigator.clipboard?.writeText(wallet).then(() => true, () => false)
    setCopied(done ? 'yes' : 'no')
    if (done) setTimeout(() => setCopied(null), 1_500)
  }
  return (
    <div className="mt-1 border-t border-line px-1 pt-3 pb-2 text-sm text-ink-3">
      <p>
        Donate to make the pot bigger. SOL sent to{' '}
        <button type="button" onClick={copy} aria-label="Copy the pot’s address" className="font-mono text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-ink">
          {copied === 'yes' ? 'copied' : shortAddress(wallet)}
        </button>{' '}
        is added within a few minutes.
      </p>
      {copied === 'no' && <p className="mt-1 font-mono text-xs break-all text-ink select-all">{wallet}</p>}
      <p className="mt-1 text-xs">SOL only. It&rsquo;s a gift: no refund, and no better place in line.{given && ` ${given} given so far.`}</p>
      <p role="status" className="sr-only">
        {copied === 'yes' ? 'Address copied' : ''}
      </p>
    </div>
  )
}
