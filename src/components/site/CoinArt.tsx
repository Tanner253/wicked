/** Generated coin art for a listing: a flat disc in the token's hue with its ticker. */
export function CoinArt({ ticker, hue, size = 40 }: { ticker: string; hue: number; size?: number }) {
  return (
    <span
      aria-hidden
      className="inline-grid shrink-0 place-items-center rounded-full font-mono font-bold"
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.32),
        background: `hsl(${hue} 70% 62%)`,
        color: `hsl(${hue} 60% 12%)`,
      }}
    >
      {ticker.slice(0, 2)}
    </span>
  )
}
