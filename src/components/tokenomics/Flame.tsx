/** The flame on a burnt stick. */
export function Flame({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="0 0 40 56" width="40" height="56" aria-hidden>
      <path d="M20 3c2 9 14 15 14 30 0 12-7 20-15 20S5 46 5 35c0-8 5-11 6-18 3 2 5 5 5 8 4-5 6-13 4-22Z" fill="var(--color-red)" stroke="var(--color-abyss)" strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M21 21c1 6 7 10 7 18 0 7-4 12-9 12s-8-5-8-11c0-5 3-7 4-11 2 1 3 3 3 5 2-3 4-8 3-13Z" fill="var(--color-amber)" />
      <path d="M20 37c1 3 4 5 4 9 0 3-2 5-5 5s-4-2-4-5c0-4 4-5 5-9Z" fill="var(--color-ink)" />
    </svg>
  )
}
