import { LINKS } from '@/lib/brand'

export const X_NAME = `@${LINKS.x.split('/').pop()}`

export function XSign({ size = 16 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden className="shrink-0">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  )
}

/** Our account on X, in the header of every page. A phone gets the sign alone, with a thumb's room around it. */
export function FollowX() {
  return (
    <a
      href={LINKS.x}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${X_NAME} on X`}
      title={`Follow ${X_NAME} on X`}
      className="relative inline-flex h-9 w-7 shrink-0 items-center justify-center gap-2 rounded-lg text-ink before:absolute before:-inset-y-1 before:-right-3 before:-left-1 hover:text-accent-text focus-visible:outline-2 focus-visible:outline-accent sm:w-9 sm:border sm:border-line-strong sm:before:inset-x-0 sm:hover:border-ink-3 sm:hover:text-ink xl:w-auto xl:px-3"
    >
      <XSign />
      <span className="hidden text-sm font-semibold xl:inline">{X_NAME}</span>
    </a>
  )
}
