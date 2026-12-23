import type { Metadata } from 'next'
import { BagRunner } from '@/components/run/BagRunner'
import { RunGuide } from '@/components/run/RunGuide'
import { pageMeta } from '@/lib/page-meta'

const title = 'John Wicked'
const description = 'Got wicked? Run. An endless parkour run along a candlestick chart, with the fuse tied to your own bag.'

/** The game's cover. The site's own card talks about payouts, and a score has nothing to do with those. */
const CARD = { url: '/brand/run-card.jpg', width: 1200, height: 630, alt: 'John Wicked: a man with long black hair, a red blindfold and a sack with a lit fuse points a silenced pistol straight at you, a violet moon and a candlestick chart behind him. They rugged his dog.' }

const meta = pageMeta(title, description, '/run')
export const metadata: Metadata = { ...meta, openGraph: { ...meta.openGraph, images: [CARD] }, twitter: { ...meta.twitter, images: [CARD] } }

export default function RunPage() {
  return (
    <>
      <BagRunner />
      <RunGuide />
    </>
  )
}
