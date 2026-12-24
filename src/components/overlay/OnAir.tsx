'use client'

import { useSearchParams } from 'next/navigation'
import { useEffect } from 'react'
import { useOnAir } from '@/data/hooks'
import type { Look } from '@/lib/overlay'
import { SITE_URL } from '@/lib/site'
import { Overlay } from './Overlay'

const FRESH_MS = 6 * 60 * 60_000
const LOOK_MS = 30_000

/**
 * The overlay on a page of its own, as OBS or another website opens it. On a
 * website it asks for news as rarely as any page nobody touches, since it may
 * be on many screens at once. It may stay open for days,
 * so every few hours it loads itself anew, which also brings in what we have
 * changed since. Only between two moments worth seeing, and only while the site
 * answers: a browser source that fails to load stays blank.
 */
export function OnAir({ slug, look }: { slug: string; look: Look }) {
  const asked = useSearchParams()
  const onSite = asked.get('on') === 'site'
  useOnAir(!onSite)
  useEffect(() => {
    const timer = setInterval(() => {
      if (performance.now() < FRESH_MS || !document.querySelector('.ov[data-calm]')) return
      fetch(location.href, { method: 'HEAD', cache: 'no-store' }).then(
        res => res.ok && location.reload(),
        () => undefined,
      )
    }, LOOK_MS)
    return () => clearInterval(timer)
  }, [])
  return <Overlay slug={slug} look={look} inSol={asked.get('in') === 'sol'} replay={asked.get('replay') === '1' ? 1 : 0} href={onSite ? `${SITE_URL}/t/${slug}` : undefined} />
}
