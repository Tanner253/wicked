import type { Board, Placed, Standing } from './entries'
import { weekOf } from './entries'
import { save, saved } from './memory'

/** The page's side of the leaderboard: reading it, fetching courses for it, and sending a run in. */

/** A run as the server wants it: enough to play it again. */
export interface Sendable {
  rules: number
  seed: number
  lesson: boolean
  keys: string
  /** Shows that the course came from the server. Without it the run can't win a prize, and that is all. */
  ticket?: string
}

/** Undefined until it has been asked for, null when there is none to be had. */
let board: Board | null | undefined
/** The same for where this browser's run of the week stands for a prize. */
let prize: Standing | null | undefined
const watching = new Set<() => void>()
const tell = () => {
  for (const f of watching) f()
}
const show = (next: Board | null) => {
  board = next
  tell()
}
export const boardNow = () => board
export const prizeNow = () => prize
export function watchBoard(f: () => void): () => void {
  watching.add(f)
  return () => watching.delete(f)
}

export async function loadBoard() {
  try {
    const res = await fetch('/api/run')
    show(res.ok ? ((await res.json()) as Board) : null)
  } catch {
    show(null)
  }
}

// ------------------------------------------------------------------- courses

/** A course from the server, and the ticket that shows it (tickets.ts). */
export interface Course {
  seed: number
  ticket: string
}

/** A course waits this long for its run. The server gives it a good while more, for the run, a pause and typing a name. */
const FRESH_MS = 5 * 60_000
/** Between asking and asking again, whatever came of it. */
const AGAIN_MS = 15_000
let ahead: (Course & { at: number }) | null = null
let asked = 0

const ready = () => (ahead && Math.abs(Date.now() - ahead.at) < FRESH_MS ? ahead : null)

/** Sees to it that there is a course for the next run. Call it as often as you like: it seldom asks, and nothing ever waits for it. */
export function courseAhead() {
  if (ready() || Math.abs(Date.now() - asked) < AGAIN_MS) return
  asked = Date.now()
  void askCourse(asked)
}

async function askCourse(at: number) {
  try {
    const res = await fetch('/api/run/ticket', { method: 'POST', signal: AbortSignal.timeout(8_000) })
    if (!res.ok) return
    const { seed, ticket } = (await res.json()) as Course
    if (Number.isInteger(seed) && seed >= 0 && seed < 2 ** 31 && typeof ticket === 'string') ahead = { seed, ticket, at }
  } catch {
    // Offline, most likely. The game picks its own course, as it always could.
  }
}

/** The course for a run that starts now, if there is one, and the next one is on its way. */
export function takeCourse(): Course | null {
  const course = ready()
  if (course) {
    ahead = null
    asked = 0
  }
  courseAhead()
  return course && { seed: course.seed, ticket: course.ticket }
}

// -------------------------------------------------------------------- sending

function playerId(): string {
  const { player } = saved()
  if (player) return player
  const id = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('')
  const made = [id.slice(0, 8), id.slice(8, 12), id.slice(12, 16), id.slice(16, 20), id.slice(20)].join('-')
  save({ player: made })
  return made
}

/** Is it worth sending? Only somebody's best of the week can change anything. One without a ticket can't win, so it isn't in the way of one that can. */
export function beatsWhatWasSent(score: number, ticket?: string, now = Date.now()): boolean {
  const { sent } = saved()
  return !sent || sent.week !== weekOf(now) || score > (ticket ? (sent.ticketed ?? 0) : sent.score)
}

export async function sendRun(name: string, score: number, run: Sendable): Promise<{ place: Placed } | { error: string }> {
  try {
    const res = await fetch('/api/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, player: playerId(), ...run }) })
    const answer = (await res.json()) as { place: Placed; prize?: Standing | null; board: Board } | { error: string }
    if ('error' in answer) return answer
    const week = weekOf(Date.now())
    const { sent } = saved()
    const before = sent?.week === week ? sent : { score: 0, ticketed: undefined }
    save({ name, sent: { week, score: Math.max(score, before.score), ticketed: run.ticket ? Math.max(score, before.ticketed ?? 0) : before.ticketed } })
    prize = answer.prize ?? null
    show(answer.board)
    return { place: answer.place }
  } catch {
    return { error: 'No connection. The run is still yours.' }
  }
}

// --------------------------------------------------------------------- prizes

async function askPrize(address?: string): Promise<{ error: string } | null> {
  try {
    const res = await fetch('/api/run/claim', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ player: saved().player, address }) })
    const answer = (await res.json()) as { prize: Standing | null } | { error: string }
    if ('error' in answer) return answer
    prize = answer.prize
    tell()
    return null
  } catch {
    return { error: 'No connection. Try again in a moment.' }
  }
}

/** Asks where this browser's run stands for a prize, if it sent one this week. The board can't tell: runs that can't win are on it too. */
export function loadPrize() {
  const { player, sent } = saved()
  if (prize !== undefined || !player || sent?.week !== weekOf(Date.now())) return
  // Once is enough.
  prize = null
  void askPrize()
}

/** Leaves a public address for a prize. Null when it is kept. */
export const leaveAddress = (address: string) => askPrize(address)
