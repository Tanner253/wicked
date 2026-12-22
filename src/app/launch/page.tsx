import type { Metadata } from 'next'
import { LaunchForm } from '@/components/launch/LaunchForm'

export const metadata: Metadata = {
  title: 'List a token',
  description: 'How listing will work: share your pump.fun creator fees with a Wicked pot that pays your deepest holders every round. Listings are not open yet.',
}

export default function LaunchPage() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
      <p className="font-mono text-[11px] tracking-wider text-accent-text uppercase">For creators</p>
      <h1 className="display mt-3 max-w-3xl text-5xl font-semibold sm:text-6xl">List your token. Pay the people who stayed.</h1>
      <p className="mt-4 max-w-xl text-ink-2">
        Listings aren&rsquo;t open yet. This is how it will work: your creator fees become a pot, and every round it pays the holders who rode the
        dip without selling.
      </p>
      <div className="mt-12">
        <LaunchForm />
      </div>
    </div>
  )
}
