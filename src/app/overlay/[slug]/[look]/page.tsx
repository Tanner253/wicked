import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { OnAir } from '@/components/overlay/OnAir'
import { findAny } from '@/data/listed'
import { LISTED } from '@/data/tokens'
import { isLook, LOOK_NAMES } from '@/lib/overlay'

/** For a streamer's OBS, not for searches. */
export const metadata: Metadata = { title: 'Stream overlay', robots: { index: false } }

/**
 * Nothing but the overlay: no page behind it, and the site's own header and
 * footer hidden until SiteOnly takes them away. A light color scheme, because a
 * dark one paints a black sheet under a page with no background.
 */
const BARE = 'html{color-scheme:light}html,body{background:transparent!important}body{overflow:hidden}body>:not(#main){display:none!important}#main{position:fixed;inset:0}'

export function generateStaticParams() {
  return LISTED.flatMap(t => LOOK_NAMES.map(look => ({ slug: t.slug, look })))
}

export default function OverlayPage({ params }: PageProps<'/overlay/[slug]/[look]'>) {
  return (
    <>
      <style>{BARE}</style>
      <Suspense fallback={null}>
        <Shown params={params} />
      </Suspense>
    </>
  )
}

async function Shown({ params }: Pick<PageProps<'/overlay/[slug]/[look]'>, 'params'>) {
  const { slug, look } = await params
  if (!isLook(look) || !(await findAny(slug))) notFound()
  return <OnAir slug={slug} look={look} />
}
