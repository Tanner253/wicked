/** What keeps the pot shut until a new all-time high. The shackle is its own part, so it can spring open. */
export const Padlock = ({ className }: { className: string }) => (
  <svg viewBox="0 0 64 84" className={className} aria-hidden>
    <g className="shackle">
      <path d="M16 40V24a16 16 0 0 1 32 0v16" className="fill-none stroke-abyss" strokeWidth={14} />
      <path d="M16 40V24a16 16 0 0 1 32 0v16" className="fill-none stroke-ink" strokeWidth={8} />
    </g>
    <rect x={4} y={36} width={56} height={44} rx={5} className="fill-amber stroke-abyss" strokeWidth={4} />
    <path d="M32 48a6 6 0 0 1 3 11l3 11H26l3-11a6 6 0 0 1 3-11Z" className="fill-abyss" />
  </svg>
)
