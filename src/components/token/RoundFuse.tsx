import './round-fuse.css'

/** The round's clock as the poster's fuse: `left` is the share of the round still to come, null while the feed loads. */
export function RoundFuse({ left, late }: { left: number | null; late: boolean }) {
  const at = { transform: `translateX(${(1 - Math.min(1, Math.max(0, left ?? 1))) * 100}%)` }
  return (
    <span aria-hidden className={`round-fuse block ${late ? 'late' : ''}`}>
      <span className="rf-lane">
        <span className="rf-clip">
          <span className="rf-rope" style={at} />
        </span>
        {left != null && (
          <span className="rf-ride" style={at}>
            <span className="rf-flame" />
          </span>
        )}
      </span>
      <span className="rf-stick" />
    </span>
  )
}
