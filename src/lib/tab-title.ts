/** A hidden tab's title. Minutes only: browsers slow a hidden tab's timers down too far for seconds. */
export function tabTitle(msLeft: number, round: number, ticker: string): string {
  const tail = `$${ticker}`
  if (msLeft <= 0) return `Round ${round} is over · ${tail}`
  const left = msLeft <= 60_000 ? 'Under a minute' : `${Math.ceil(msLeft / 60_000)} min left`
  return `${left} · round ${round} · ${tail}`
}
