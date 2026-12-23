/** Answers the clock goes by. */
const KEEP = 9
/** The most it moves with one answer, so a countdown never skips or repeats a second. */
const STEP_MS = 150
/** Further off than this it isn't drift: the computer slept, or its clock was set. */
const LOST_MS = 3_000

/**
 * The server's clock minus this browser's. Every answer tells it a little
 * wrong, up to two seconds early or late: most are a copy from the CDN, which
 * gives the copy's age in whole seconds. So it goes by the middle one of the
 * last few, and drifts there.
 */
export class ServerClock {
  private readonly seen: number[] = []
  private offset: number | null = null

  /** What one answer says the difference is, in milliseconds. Returns the one to use. */
  hear(offset: number): number {
    this.seen.push(offset)
    if (this.seen.length > KEEP) this.seen.shift()
    const middle = [...this.seen].sort((a, b) => a - b)[Math.floor((this.seen.length - 1) / 2)]
    const off = this.offset == null ? Infinity : middle - this.offset
    this.offset = Math.abs(off) > LOST_MS ? middle : this.offset! + Math.max(-STEP_MS, Math.min(STEP_MS, off))
    return this.offset
  }
}
