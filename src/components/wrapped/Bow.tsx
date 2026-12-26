/** The bow around the stick. */
export const Bow = ({ className }: { className: string }) => (
  <svg viewBox="54 96 92 66" className={className} fill="#ffbd4a" stroke="#18181a" strokeWidth={2.4} strokeLinejoin="round" aria-hidden>
    <path d="M62 118H138V134H62Z" />
    <path d="M100 124C84 104 62 104 62 116S84 130 100 124C116 104 138 104 138 116S116 130 100 124Z" />
    <path d="M96 126L84 152L92 150L97 156L102 128M104 126L116 150L108 149L104 156L99 128" />
    <circle cx={100} cy={124} r={6.5} />
  </svg>
)
