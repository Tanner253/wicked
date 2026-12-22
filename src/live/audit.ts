import { rowTime, settledRow, type SignatureInfo, type SignatureSource } from './backfill'
import { balanceOf, foldWallet } from './fold'
import { ingest } from './ingest'
import type { LedgerEvent, RawTransaction } from './parse'
import type { LiveStore } from './store'

/**
 * Finds token moves the coin's own transaction list can't show.
 *
 * A plain SPL `Transfer` names two token accounts and not the coin, so it is
 * missing from the mint's signature list, which is what the webhook and the
 * backfill read. Someone could send a bag away like that, sell it elsewhere,
 * bring tokens back for 0:00 and still look like they never let go.
 *
 * So a wallet is paid only on proof that it held all along:
 *
 * 1. Its token accounts and what they hold are read at one slot, after 0:00.
 *    Empty ones need no check: tokens the ledger saw arrive in one and nothing
 *    saw leave are missing from the total in step 3.
 * 2. Every transaction on those accounts up to that slot is in the ledger.
 *    Whatever came into them is therefore a buy, or a transfer the ledger
 *    counts on top of the buys, or tokens from another account of its own,
 *    which counts as sending them (parse.ts).
 * 3. They hold at least what the ledger says for that slot. If tokens ever left
 *    through an account that has since been closed or given away, they hold
 *    less, or the tokens that replaced them show up in step 2.
 *
 * Rows are matched by slot, not by time, so nothing can slip in between the
 * list and the balance. What has been checked is kept for each account
 * (AuditMark), so the next look only lists what is new or was left over, and a
 * pile of junk sent to an account only ever has to be worked through once.
 */

/** One wallet's token accounts, as the chain had them at `slot`. */
export interface Held {
  /** Display units, over all of them. */
  amount: number
  /** Its token accounts for the coin that hold any. */
  accounts: string[]
  slot: number
}

export type AuditTarget = Held & { wallet: string }

/** What has been checked on one token account: every row up to `top`, except the gaps (newest first). */
export interface AuditMark {
  /** Null until a row is old enough to go by. */
  top: string | null
  topSlot: number
  gaps: AuditGap[]
  /** The whole list was checked once, up to this slot. Another look at the same slot has nothing left to do. */
  doneSlot: number
}

/** Rows still to check: older than `before`, and newer than `until` (or all the way back). */
export interface AuditGap {
  before: string
  until: string | null
  untilSlot: number
}

export interface AuditOptions {
  now: number
  roundMinutes: number
  maxFetch: number
  /** Stop fetching at this time, unix ms. */
  stopAt: number
}

export interface AuditResult {
  /** Wallets whose accounts were read to the end. */
  complete: Set<string>
  /** Wallets left with nothing but old transactions the RPC can't show. Waiting won't help them much. */
  stuck: Set<string>
  /** Complete, but holding less than the ledger says. Marked as moved out. */
  short: Set<string>
  /** Token moves the ledger didn't have. */
  events: number
  fetched: number
}

const PAGE = 1000
/** Part of the time that may go into listing, so some is left to fetch with. */
const LIST_SHARE = 0.6
/** With more gaps than this, the two oldest are joined: what lies between them is listed again, not fetched again. */
const MAX_GAPS = 20
const CONCURRENCY = 12
/** Lists asked for at once. Anyone can open token accounts in a leader's name, so there may be hundreds. */
const LIST_CONCURRENCY = 8
/** A node writes its transaction list a moment after the balances. One this many slots further (about two seconds) has it all. */
const LIST_LAG_SLOTS = 4
/** An RPC that can't show a transaction this old is unlikely to do so in the next minute. */
const STUCK_AFTER_MS = 10 * 60_000

/** Part of an account's list, newest first. */
interface Stretch {
  /** Null for the newest part, above the mark. */
  gap: AuditGap | null
  rows: SignatureInfo[]
  /** Listed to its end. */
  whole: boolean
}

/**
 * An RPC that fails or is too slow is not an error here: those accounts are
 * left for the next call. Somebody else can cause that, so it must not decide
 * anything.
 */
export async function auditAccounts(store: LiveStore, rpc: SignatureSource, mint: string, targets: readonly AuditTarget[], o: AuditOptions): Promise<AuditResult> {
  const result: AuditResult = { complete: new Set(), stuck: new Set(), short: new Set(), events: 0, fetched: 0 }
  const marks = await store.auditMarks(targets.flatMap(t => t.accounts))
  const stored = new Set<string>()
  const isMissing = (s: SignatureInfo) => s.err == null && !stored.has(s.signature)

  /** Wallets the RPC gave no answer about. */
  const unanswered = new Set<string>()
  const listUntil = Date.now() + (o.stopAt - Date.now()) * LIST_SHARE
  const list = async (t: AuditTarget, account: string, gap: AuditGap | null): Promise<Stretch> => {
    const mark = marks.get(account)
    const until = (gap ? gap.until : mark?.top) ?? undefined
    const rows: SignatureInfo[] = []
    let from = gap?.before
    // A node that hasn't got as far as `from` may answer as if nothing came before it.
    let knows = t.slot
    let missing = 0
    // No more than can be fetched: the rest is for next time.
    while (Date.now() < listUntil && missing < o.maxFetch) {
      const page = await rpc.signatures(account, { before: from, until, limit: PAGE, minContextSlot: knows + LIST_LAG_SLOTS }).catch(() => null)
      if (!page) {
        unanswered.add(t.wallet)
        break
      }
      // What came after the balance was read is for the next check.
      const wanted = gap ? page : page.filter(s => (s.slot ?? 0) <= t.slot)
      for (const sig of await store.knownSignatures(wanted.map(s => s.signature))) stored.add(sig)
      missing += wanted.filter(isMissing).length
      rows.push(...wanted)
      if (page.length < PAGE) return { gap, rows, whole: true }
      const last = page.at(-1)!
      from = last.signature
      knows = Math.max(t.slot, last.slot ?? 0)
    }
    return { gap, rows, whole: false }
  }

  const work = targets.map(target => ({ target, accounts: target.accounts.map(account => ({ account, stretches: [] as Stretch[] })) }))
  // Fewest accounts first, for the same reason as below.
  const lists = [...work]
    .sort((a, b) => a.accounts.length - b.accounts.length)
    .flatMap(t => t.accounts.flatMap(a => {
      const mark = marks.get(a.account)
      if (mark && mark.doneSlot >= t.target.slot) return []
      // Rows newer than one that ran after the balance was read don't matter to it.
      const gaps = (mark?.gaps ?? []).filter(g => g.untilSlot <= t.target.slot)
      const top = !mark || mark.topSlot <= t.target.slot ? [null] : []
      return [...top, ...gaps].map((gap, i) => async () => (a.stretches[i] = await list(t.target, a.account, gap)))
    }))
  let nextList = 0
  await Promise.all(Array.from({ length: LIST_CONCURRENCY }, async () => {
    while (nextList < lists.length) await lists[nextList++]()
  }))
  const missing = (t: (typeof work)[number]) => {
    const rows = t.accounts.flatMap(a => a.stretches.flatMap(x => x.rows.filter(isMissing)))
    return [...new Map(rows.map(s => [s.signature, s])).values()]
  }
  // Shortest list first: spam sent to one wallet can't use up the time the others need.
  const size = new Map(work.map(t => [t, missing(t).length]))
  work.sort((a, b) => size.get(a)! - size.get(b)!)

  let budget = o.maxFetch
  const done = new Map<string, AuditMark>()
  for (const t of work) {
    const { wallet } = t.target
    // An earlier wallet may have shared some of these.
    const todo = missing(t)
    const take = todo.slice(0, Math.max(0, budget))
    budget -= take.length
    let tried = 0
    for (; tried < take.length && Date.now() < o.stopAt; tried += CONCURRENCY) {
      const batch = take.slice(tried, tried + CONCURRENCY)
      const got = await Promise.all(batch.map(s => rpc.transaction(s.signature).catch(() => void unanswered.add(wallet))))
      const txs = got.filter((x): x is RawTransaction => x != null)
      result.fetched += txs.length
      result.events += (await ingest(store, txs, mint, o.now, o.roundMinutes)).events
      batch.forEach((s, j) => got[j] != null && stored.add(s.signature))
    }
    const left = missing(t)
    const whole = t.accounts.every(a => a.stretches.every(x => x.whole))
    if (whole && left.length === 0) {
      result.complete.add(wallet)
      if (await markIfShort(store, t.target, o.now)) result.short.add(wallet)
    } else if (whole && tried >= todo.length && !unanswered.has(wallet) && left.every(s => rowTime(s) < o.now - STUCK_AFTER_MS)) {
      result.stuck.add(wallet)
    }
    for (const a of t.accounts) {
      const next = nextMark(marks.get(a.account), a.stretches, isMissing, t.target.slot, o.now)
      if (next) done.set(a.account, next)
    }
  }
  await store.setAuditMarks(done)
  return result
}

/** The account's mark after this look, or null if it got no further. */
function nextMark(mark: AuditMark | undefined, stretches: readonly Stretch[], isMissing: (s: SignatureInfo) => boolean, slot: number, now: number): AuditMark | null {
  if (stretches.length === 0) return null
  let { top, topSlot } = mark ?? { top: null, topSlot: 0 }
  const gaps: AuditGap[] = []
  const doneSlot = stretches.every(x => x.whole && !x.rows.some(isMissing)) ? slot : (mark?.doneSlot ?? 0)
  let changed = doneSlot !== (mark?.doneSlot ?? 0)
  /** Rows done, counted from the newest, and whether that is all of them. */
  const progress = (x: Stretch) => {
    const at = x.rows.findIndex(isMissing)
    const done = x.rows.slice(0, at < 0 ? undefined : at)
    return { done, all: x.whole && at < 0 }
  }

  const newest = stretches.find(x => x.gap == null)
  if (newest) {
    const { done, all } = progress(newest)
    // Up to a row old enough that nothing older can still turn up.
    const settled = settledRow(done, now)
    if (settled) {
      changed = true
      if (!all) gaps.push({ before: done.at(-1)!.signature, until: mark?.top ?? null, untilSlot: mark?.topSlot ?? 0 })
      ;({ signature: top, slot: topSlot = 0 } = settled)
    }
  }
  for (const gap of mark?.gaps ?? []) {
    const x = stretches.find(s => s.gap === gap)
    const { done, all } = x ? progress(x) : { done: [], all: false }
    if (all || done.length > 0) changed = true
    if (!all) gaps.push(done.length > 0 ? { ...gap, before: done.at(-1)!.signature } : gap)
  }
  if (!changed) return null
  while (gaps.length > MAX_GAPS) {
    const [newer, older] = gaps.splice(-2)
    gaps.push({ ...older, before: newer.before })
  }
  return { top, topSlot, gaps, doneSlot }
}

/** Marks a wallet as moved out if it holds less than its ledger said at that slot: tokens left, and nothing says how. */
async function markIfShort(store: LiveStore, t: AuditTarget, now: number): Promise<boolean> {
  const events = await store.eventsOf([t.wallet])
  const ledger = balanceOf(events.filter(e => e.slot <= t.slot))
  if (t.amount + 1e-6 >= ledger * (1 - 1e-9)) return false
  const event: LedgerEvent = {
    id: `verify:${t.wallet}:${t.slot}`,
    sig: `verify:${t.wallet}:${t.slot}`,
    slot: t.slot,
    ix: 0,
    at: now,
    wallet: t.wallet,
    kind: 'out',
    tokens: ledger - t.amount,
    sol: 0,
    venue: null,
    pre: ledger,
    post: t.amount,
  }
  await store.insertEvents([event])
  await store.saveHolders([foldWallet(t.wallet, await store.eventsOf([t.wallet]))])
  return true
}
