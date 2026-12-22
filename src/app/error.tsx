'use client'

import Link from 'next/link'

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto grid max-w-xl place-items-center px-4 py-28 text-center">
      <p className="font-mono text-[11px] tracking-wider text-red uppercase">Something broke</p>
      <h1 className="display mt-2 text-4xl font-semibold">This page hit a snag.</h1>
      <p className="mt-3 text-ink-2">Try again. If it keeps happening, the rest of the site still works.</p>
      {error.digest && <p className="mt-2 font-mono text-xs text-ink-3">ref {error.digest}</p>}
      <div className="mt-8 flex gap-3">
        <button type="button" onClick={reset} className="rounded-lg bg-accent px-4 py-2 font-semibold text-white hover:bg-accent-2">
          Try again
        </button>
        <Link href="/" className="rounded-lg border border-line-strong px-4 py-2 hover:border-ink-3">
          Home
        </Link>
      </div>
    </div>
  )
}
