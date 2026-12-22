'use client'

import { useMemo, useSyncExternalStore } from 'react'
import { ballotOf, COUNT_EVERY_MS, parseBallot, tally, type Ballot } from '@/engine/ballot'
import { SETTING_OPTIONS } from '@/engine/listing'
import type { Rules } from '@/engine/rules'
import { Rng } from '@/demo/rng'
import { IS_LIVE, LIVE_MINT } from '@/live/public'
import type { VoteView } from '@/live/server'

/** The always-open vote, asked for every 20 seconds while its panel is on a visible page. The demo makes its votes up. */

const POLL_MS = 20_000
const MINE_KEY = `wicked.vote.${LIVE_MINT ?? 'demo'}`

/** What this browser voted, as a visitor and with a wallet: both count, each in its place. Kept so the panel can show it; the server has its own record. */
export interface MyVotes {
  visitor: Ballot | null
  holder: { wallet: string; ballot: Ballot } | null
}

interface State {
  view: VoteView | null
  failed: boolean
  mine: MyVotes
}

const NONE: MyVotes = { visitor: null, holder: null }
const NOTHING: State = { view: null, failed: false, mine: NONE }
let state = NOTHING
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setInterval> | null = null

function set(patch: Partial<State>) {
  state = { ...state, ...patch }
  for (const l of listeners) l()
}

function readMine(): MyVotes {
  try {
    const kept = JSON.parse(globalThis.localStorage?.getItem(MINE_KEY) ?? 'null') as MyVotes | null
    const ballot = parseBallot(kept?.holder?.ballot)
    return { visitor: parseBallot(kept?.visitor), holder: ballot && typeof kept!.holder!.wallet === 'string' ? { wallet: kept!.holder!.wallet, ballot } : null }
  } catch {
    return NONE
  }
}

/**
 * The server's clock, for a vote's signature: a computer whose clock is off
 * could never sign a vote that is taken. An answer can only be late, never
 * early, so the furthest ahead of this browser's clock is the closest.
 */
let ahead = Number.NEGATIVE_INFINITY
export const serverNow = () => Date.now() + (Number.isFinite(ahead) ? ahead : 0)
const readClock = (view: VoteView) => {
  ahead = Math.max(ahead, view.serverNow - Date.now())
}

function keepMine(mine: MyVotes) {
  try {
    globalThis.localStorage?.setItem(MINE_KEY, JSON.stringify(mine))
  } catch {
    // Only the reminder is lost.
  }
}

/** Forty made-up voters who lean toward paying more people, plus this browser. */
function demoView(rules: Rules, mine: Ballot | null): VoteView {
  const rng = new Rng(11)
  const pick = <T>(xs: readonly T[], lean: readonly number[]): T => {
    let at = rng.next() * lean.reduce((s, x) => s + x, 0)
    return xs[lean.findIndex(x => (at -= x) < 0)] ?? xs[0]
  }
  const votes = Array.from({ length: 40 }, () => ({
    ballot: { winners: pick(SETTING_OPTIONS.winners, [1, 1, 6, 9, 4]), split: pick(SETTING_OPTIONS.split, [5, 4, 2]), roundMinutes: pick(SETTING_OPTIONS.roundMinutes, [7, 4, 2]), minPot: pick(SETTING_OPTIONS.minPot, [1, 3, 8, 5, 2]) } as Ballot,
    weight: 1,
  }))
  const now = Date.now()
  return {
    serverNow: now,
    decides: 'visitors',
    deciding: tally(mine ? [...votes, { ballot: mine, weight: 1 }] : votes),
    quorum: { voters: 1, weight: 1 },
    crowd: null,
    now: ballotOf(rules),
    round: 0,
    next: null,
    countAt: (Math.floor(now / COUNT_EVERY_MS) + 1) * COUNT_EVERY_MS,
    log: [],
  }
}

async function refresh() {
  if (globalThis.document?.visibilityState === 'hidden') return
  if (!IS_LIVE) return
  try {
    const res = await fetch('/api/vote', { cache: 'no-store' })
    if (!res.ok) throw new Error(String(res.status))
    const view = (await res.json()) as VoteView
    readClock(view)
    // The CDN's copy can be from before a vote just cast here.
    if (!state.view || view.serverNow >= state.view.serverNow) set({ view, failed: false })
  } catch {
    set({ failed: true })
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (!timer) {
    state = { ...state, mine: readMine() }
    void refresh()
    timer = setInterval(refresh, POLL_MS)
    document.addEventListener('visibilitychange', refresh)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size > 0 || !timer) return
    clearInterval(timer)
    timer = null
    document.removeEventListener('visibilitychange', refresh)
  }
}

export function useVote(rules: Rules): State {
  const s = useSyncExternalStore(subscribe, () => state, () => NOTHING)
  return useMemo(() => (IS_LIVE || s === NOTHING ? s : { ...s, view: demoView(rules, s.mine.visitor) }), [s, rules])
}

/** Casts a vote: a visitor's, or a wallet's with its signature. Rejects with words for the voter. */
export async function castVote(ballot: Ballot, signed?: { wallet: string; signature: string; at: number }): Promise<void> {
  const mine: MyVotes = signed ? { ...state.mine, holder: { wallet: signed.wallet, ballot } } : { ...state.mine, visitor: ballot }
  if (IS_LIVE) {
    const res = await fetch('/api/vote', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ballot, ...signed }) }).catch(() => null)
    const body = (await res?.json().catch(() => null)) as (VoteView & { error?: string }) | null
    if (!res?.ok || !body) throw new Error(body?.error ?? 'The vote didn’t get through. Check your connection and try again.')
    readClock(body)
    keepMine(mine)
    set({ view: body, mine, failed: false })
  } else {
    keepMine(mine)
    set({ mine })
  }
}
