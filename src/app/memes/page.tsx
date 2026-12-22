import type { Metadata } from 'next'
import { pageMeta } from '@/lib/page-meta'
import { MemeGallery } from '@/components/memes/MemeGallery'
import { MEME_PARTS, memesToShow } from '@/data/memes'
import { xIntent } from '@/lib/share'
import { SITE_URL } from '@/lib/site'
import { liveConfig } from '@/live/config'

export const metadata: Metadata = pageMeta(
  'Memes',
  'Got wicked? Copy, save or share the memes, on your phone or computer.',
  '/memes',
)

export default function MemesPage() {
  // Read when the site is built, like every setting: turning payouts on takes a redeploy, which brings in the memes about them.
  const memes = memesToShow(liveConfig())
  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
      <p className="font-mono text-[11px] tracking-wider text-accent-text uppercase">Memes</p>
      <h1 className="display mt-3 text-5xl font-semibold sm:text-6xl">Got wicked? Post one.</h1>
      <p className="mt-4 max-w-xl text-ink-2">Pick one, then copy it, save it or share it. Tap a picture to see it full size.</p>
      <MemeGallery memes={memes} parts={MEME_PARTS} postUrl={xIntent('got wicked?', `${SITE_URL}/memes`)} />
    </div>
  )
}
