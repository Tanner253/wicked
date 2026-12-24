'use client'

import { useSyncExternalStore, type ReactNode } from 'react'

const never = () => () => {}

/**
 * The site's header, footer and everything else around a page. All of it leaves
 * when the page is a stream overlay: somebody else's video shows only that. The
 * overlay's own style hides it until this runs.
 *
 * It asks the address bar and not Next, whose hooks would keep it out of the
 * prerendered part of every page with an unknown address. It can't be a layout
 * for some pages only either: share pictures inside a route group get another
 * address, and the ones already shared would be lost.
 */
export function SiteOnly({ children }: { children: ReactNode }) {
  const onStream = useSyncExternalStore(never, () => location.pathname.startsWith('/overlay/'), () => false)
  return onStream ? null : children
}
