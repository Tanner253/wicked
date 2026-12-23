import type { Board, Placed, Standing } from './entries'
import { SHOWN, WEEK_MS, weekOf } from './entries'
import { save, saved } from './memory'
import { RULES } from './tune'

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

/** How far this browser's clock is behind the server's, which counts the weeks. A ticket says when it was given out. */
let behind = 0
const now = () => Date.now() + behind
const issued = (ticket: string) => Number(ticket.split('.')[1])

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
  // Another tab may save a run, or leave one. And while nobody was looking, a ticket may have run out.
  if (!watching.size) {
    addEventListener('storage', tell)
    document.addEventListener('visibilitychange', tell)
  }
  watching.add(f)
  return () => {
    watching.delete(f)
    if (watching.size) return
    removeEventListener('storage', tell)
    document.removeEventListener('visibilitychange', tell)
  }
}

export async function loadBoard() {
  try {
    const res = await fetch('/api/run')
    if (res.ok) return show((await res.json()) as Board)
  } catch {}
  // The one that is there already is better than none.
  show(board ?? null)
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
    if (Number.isInteger(seed) && seed >= 0 && seed < 2 ** 31 && typeof ticket === 'string') {
      ahead = { seed, ticket, at }
      behind = issued(ticket) - Date.now() || 0
      // Now that the time is known for certain, last week's runs can go.
      if (!unsent().every(thisWeek)) keep(unsent().filter(thisWeek))
      tell()
    }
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
export function beatsWhatWasSent(score: number, ticket?: string): boolean {
  const { sent } = saved()
  return !sent || sent.week !== weekOf(now()) || score > (ticket ? (sent.ticketed ?? 0) : sent.score)
}

/** A run and what it scored. */
export interface Scored {
  score: number
  run: Sendable
}
type Answer = { place: Placed; name: string } | { error: string }

/** A ticket is good for the run and 20 minutes more (SPARE_S in tickets.ts). */
const GOOD_MS = 20 * 60_000
/** Some of them are for saving it. */
const CAN_WIN_MS = 15 * 60_000
/** `at` is by this browser's clock, right or wrong: how wrong may only be known later. */
type Ended = Scored & { at: number; seconds: number }

const WAITING = 'wicked-unsaved-runs'
/** What was last read or kept, and whether the browser really keeps it. `newer` belongs to a tab that has a newer game than this one. */
let waiting: { text: string | null; runs: Ended[]; newer: Ended[] } = { text: null, runs: [], newer: [] }
let keeps = true

/**
 * Of this week's runs that aren't on the board: the best one, and the best of
 * those that can still win. Whoever runs again without saving can do it later,
 * and so can somebody whose page was loaded again in between: apps with a
 * browser of their own do that when one comes back to them.
 */
function unsent(): Ended[] {
  if (keeps)
    try {
      const text = localStorage.getItem(WAITING)
      if (text !== waiting.text) waiting = { text, ...unpackRuns(text ?? '') }
    } catch {
      keeps = false
    }
  return waiting.runs
}
function keep(runs: Ended[]) {
  const { newer } = waiting
  const text = runs.length + newer.length ? JSON.stringify({ behind, runs: [...runs, ...newer] }) : null
  waiting = { text, runs, newer }
  try {
    if (text) localStorage.setItem(WAITING, text)
    else localStorage.removeItem(WAITING)
    keeps = true
  } catch {
    // Full, or not allowed. They hold for this visit.
    keeps = false
  }
}
function unpackRuns(text: string): { runs: Ended[]; newer: Ended[] } {
  try {
    const kept = JSON.parse(text) as { behind: number; runs: Ended[] }
    // Until there is a ticket to tell the time by.
    behind ||= Number(kept.behind) || 0
    const runs = kept.runs.filter(
      ({ score, at, seconds, run }) => [score, at, seconds, run.seed, run.rules].every(Number.isFinite) && typeof run.lesson === 'boolean' && typeof run.keys === 'string' && ['string', 'undefined'].includes(typeof run.ticket),
    )
    // The server doesn't take runs from an older game.
    return { runs: runs.filter(r => r.run.rules === RULES), newer: runs.filter(r => r.run.rules > RULES) }
  } catch {
    return { runs: [], newer: [] }
  }
}

const idOf = ({ seed, lesson, keys }: Sendable) => `${seed} ${lesson} ${keys}`
/** On their way to the server right now, and under which name. */
const underway = new Set<string>()
let under = ''
/** The last run of somebody who is on the board, on its way there by itself. */
let going: { run: Sendable; answer: Promise<Answer> } | null = null

/** The name this browser is on the board with, or is about to be. */
export const nameNow = () => saved().name || under
const thisWeek = (r: Ended) => weekOf(r.at + behind) === weekOf(now())
const canWin = ({ run, seconds }: Ended, within: number) => !!run.ticket && now() - issued(run.ticket) - seconds * 1000 < within
const best = (of: Ended[]) => of.reduce<Ended | null>((a, b) => (a && a.score > b.score ? a : b), null)

/** A run is over, whether or not anybody gets to see its end card. */
export function runOver(score: number, run: Sendable, seconds: number) {
  const all = [...unsent(), { score, run, seconds, at: Date.now() }].filter(r => r.score > 0 && thisWeek(r))
  const two = [best(all.filter(r => canWin(r, CAN_WIN_MS))), best(all)]
  keep(two.filter((r, i): r is Ended => !!r && two.indexOf(r) === i))
  // Somebody who is on the board stays on it. A run that would change nothing isn't sent.
  const name = nameNow()
  const runs = name ? notSaved() : []
  going = runs.length ? { run, answer: sendAll(name, runs) } : null
  tell()
}
/** The answer about that run, if it is on its way or has been. */
export const onItsWay = (run: Sendable) => (going?.run === run ? going.answer : null)

/** The runs that would change something on the board and aren't on their way there, the best one last. */
export const notSaved = (): Scored[] => unsent().filter(r => thisWeek(r) && !underway.has(idOf(r.run)) && beatsWhatWasSent(r.score, canWin(r, GOOD_MS) ? r.run.ticket : undefined))
/** Nothing to save, because this week's best is on the board already. If not, the week is over. */
export const bestStands = () => saved().sent?.week === weekOf(now())
/** What the best of them scored. */
export const couldSave = (): number => notSaved().at(-1)?.score ?? 0

/** One after the other: what is said about the last one is the answer. */
export async function sendAll(name: string, runs: Scored[]): Promise<Answer> {
  let answer: Answer = { error: '' }
  for (const { run } of runs) underway.add(idOf(run))
  under = name
  for (const { score, run } of runs) {
    answer = await sendRun(name, score, run)
    underway.delete(idOf(run))
  }
  if (!underway.size) under = ''
  tell()
  return answer
}

/** Where that score would stand this week, if the board that was last read shows as much. */
export function wouldStand(score: number): number | null {
  if (!board) return null
  const above = board.week.filter(e => e.score >= score).length
  return above < SHOWN ? above + 1 : null
}

/** What the server says to a run that doesn't add up, is too long, or is from an older game. */
const NEVER = new Set([409, 413, 422])
const done = (run: Sendable) => keep(unsent().filter(r => idOf(r.run) !== idOf(run)))

export async function sendRun(name: string, score: number, run: Sendable): Promise<Answer> {
  try {
    const body = JSON.stringify({ name, player: playerId(), ...run })
    // It goes on when the page is closed, unless it is longer than browsers allow for that.
    const res = await fetch('/api/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: body.length < 30_000 })
    const answer = (await res.json()) as { place: Placed; prize?: Standing | null; held?: boolean; of?: string; board: Board } | { error: string }
    if ('error' in answer) {
      // Not this run, today or ever. The next ones aren't to wait behind it.
      if (NEVER.has(res.status)) done(run)
      return answer
    }
    const week = answer.of ?? weekOf(now())
    const { sent } = saved()
    const before = sent?.week === week ? sent : { score: 0, ticketed: undefined }
    save({ name, sent: { week, score: Math.max(score, before.score), ticketed: answer.held ? Math.max(score, before.ticketed ?? 0) : before.ticketed } })
    done(run)
    prize = answer.prize ?? null
    show(answer.board)
    return { place: answer.place, name }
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
  // A clock that is wrong may take this week for the one next to it. Asking says which it is.
  if (prize !== undefined || !player || !sent || ![-WEEK_MS, 0, WEEK_MS].some(ms => sent.week === weekOf(now() + ms))) return
  // Once is enough.
  prize = null
  void askPrize()
}

/** Leaves a public address for a prize. Null when it is kept. */
export const leaveAddress = (address: string) => askPrize(address)
