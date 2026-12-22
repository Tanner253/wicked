import Image from 'next/image'
import Link from 'next/link'
import { IS_LIVE } from '@/live/public'
import { ART } from '@/lib/brand'

export default function NotFound() {
  return (
    <div className="mx-auto grid max-w-xl place-items-center px-4 py-16 text-center">
      <Image
        src={ART.dud404}
        width={520}
        height={650}
        sizes="260px"
        alt="The fuse burned out. A tiny figure sits against the dynamite, waiting."
        className="h-auto w-[260px] mix-blend-lighten"
      />
      <p className="mt-6 font-mono text-[11px] tracking-wider text-accent-text uppercase">404</p>
      <h1 className="display mt-2 text-4xl font-semibold">This one was a dud.</h1>
      <p className="mt-3 text-ink-2">Nothing lives at this address. The {IS_LIVE ? 'real' : 'demo'} fuses are still burning, though.</p>
      <div className="mt-8 flex gap-3">
        <Link href="/" className="rounded-lg bg-accent px-4 py-2 font-semibold text-white hover:bg-accent-2">
          Home
        </Link>
        <Link href="/tokens" className="rounded-lg border border-line-strong px-4 py-2 hover:border-ink-3">
          Tokens
        </Link>
      </div>
    </div>
  )
}
