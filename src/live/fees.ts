import bs58 from 'bs58'
import { firstBytes } from './base58'
import { splitFees } from '@/engine/payout'
import { PUMP_AMM_PROGRAM, PUMP_PROGRAM } from '@/engine/pump/events'
import type { Rules } from '@/engine/rules'
import { rowTime, settledRow, type SignatureInfo, type SignatureSource } from './backfill'
import { accountKeys, signersOf, type RawTransaction } from './parse'
import type { LiveStore } from './store'

/**
 * SOL that reaches the payout wallet without a claim of ours: creator fees
 * someone else released, and gifts to the pot.
 *
 * Anyone can make pump.fun pay a coin's waiting creator fees to whoever they
 * belong to. The SOL lands in the payout wallet all the same, but no claim of
 * ours brought it, so nothing would add it to the pot. This walks the payout
 * wallet's transactions and adds what each such release brought, less the burn
 * share, which is set aside for the buyback.
 *
 * SOL anybody simply sends there is a gift: all of it goes to the pot, because
 * the burn share is a share of trading fees. SOL from the operator's own
 * wallets is not a gift. That is how the wallet is topped up for its costs.
 *
 * A walk starts at the newest transaction and goes back to where the last one
 * started, a part at a time over as many ticks as it takes, so a pile of spam
 * only makes it take longer. A release counts once: its amount is added and the
 * walk moved past it in one step, which only works while the walk is still
 * where this run found it. Transactions the payout wallet signed are skipped, because a claim is counted
 * where it is made.
 */

/** pump.fun and PumpSwap instructions that pay creator fees out: their first eight bytes, in hex. */
const RELEASES: ReadonlySet<string> = new Set([
  '1416567bc61cdb84', // collect_creator_fee
  'cf118af204221338', // collect_creator_fee_v2
  'a572670079cef751', // distribute_creator_fees
  'ffcb134ff444089f', // distribute_creator_fees_v2
  'a039592ab58b2b42', // collect_coin_creator_fee
])

const SYSTEM_PROGRAM = '11111111111111111111111111111111'
/** Smallest gift counted, in lamports. Less than this is the dust advertisers send. */
export const MIN_GIFT = 1_000_000

const PAGE = 1000
/** Rows looked at between two writes, and how many are fetched at once. */
const CHUNK = 96
const CONCURRENCY = 12
/** A listed transaction still missing after this long was dropped by the chain, not delayed by the RPC. */
const MISSING_AFTER_MS = 10 * 60_000

/** SOL (in lamports) of creator fees a transaction somebody else signed paid to `payer`. */
export function releasedTo(tx: RawTransaction, payer: string): number {
  if (!tx.meta || tx.meta.err != null) return 0
  const keys = accountKeys(tx)
  const signers = tx.transaction.message.header?.numRequiredSignatures ?? 1
  const at = keys.indexOf(payer)
  if (at < signers) return 0
  const releases = [...(tx.transaction.message.instructions ?? []), ...(tx.meta.innerInstructions ?? []).flatMap(g => g.instructions)].some(ix => {
    const program = ix.programId ?? (ix.programIdIndex != null ? keys[ix.programIdIndex] : undefined)
    if ((program !== PUMP_PROGRAM && program !== PUMP_AMM_PROGRAM) || !ix.data) return false
    return RELEASES.has(firstBytes(ix.data, 8).toString('hex'))
  })
  if (!releases) return 0
  return Math.max(0, (tx.meta.postBalances?.[at] ?? 0) - (tx.meta.preBalances?.[at] ?? 0))
}

/** SOL (in lamports) somebody simply sent to `payer`. Nothing that comes from `own`, the operator's wallets, and nothing that came with released fees. */
export function giftTo(tx: RawTransaction, payer: string, own: readonly string[]): number {
  if (!tx.meta || tx.meta.err != null || releasedTo(tx, payer) > 0) return 0
  const keys = accountKeys(tx)
  const at = keys.indexOf(payer)
  const signers = signersOf(tx)
  if (at < signers.length || signers.some(s => own.includes(s))) return 0
  let sent = 0n
  for (const ix of [...(tx.transaction.message.instructions ?? []), ...(tx.meta.innerInstructions ?? []).flatMap(g => g.instructions)]) {
    const program = ix.programId ?? (ix.programIdIndex != null ? keys[ix.programIdIndex] : undefined)
    if (program !== SYSTEM_PROGRAM || !ix.data || !ix.accounts) continue
    const data = bs58.decode(ix.data)
    if (data.length < 12) continue
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
    // Transfer is from, to. TransferWithSeed is from, its base, to.
    const to = { 2: 1, 11: 2 }[view.getUint32(0, true)]
    // Places in the key list, or the addresses themselves, by how the RPC wrote the transaction down.
    const who = (a: number | string) => (typeof a === 'number' ? keys[a] : a)
    if (to == null || who(ix.accounts[to]) !== payer || own.includes(who(ix.accounts[0]))) continue
    sent += view.getBigUint64(4, true)
  }
  // Never more than the wallet really gained.
  const gift = Math.min(Number(sent), (tx.meta.postBalances?.[at] ?? 0) - (tx.meta.preBalances?.[at] ?? 0))
  return gift >= MIN_GIFT ? gift : 0
}

/** What a fee landing in the payout wallet adds to the books: its burn share set aside, and the rest to the pot. */
export function creditOf(sol: number, rules: Pick<Rules, 'feeBurnPct'>): { potSol: number; burnOwedSol: number; feesSol: number } {
  const { pot, burn } = splitFees(sol, rules)
  return { potSol: pot, burnOwedSol: burn, feesSol: pot + burn }
}

export async function creditReleasedFees(
  store: LiveStore,
  rpc: SignatureSource,
  payer: string,
  start: number,
  now: number,
  rules: Pick<Rules, 'feeBurnPct'>,
  { maxFetch = 2_000, maxMs = 15_000, own = [], gifts: giving = true }: {
    maxFetch?: number
    maxMs?: number
    /** The operator's wallets. */
    own?: readonly string[]
    /** False where SOL sent there is for network fees, and so never the pot's. */
    gifts?: boolean
  } = {},
): Promise<string[]> {
  const meta = await store.meta(start)
  const cursor = meta.feeCursor
  if (cursor == null) {
    // First look: whatever this wallet received before is not the pot's.
    const [newest] = await rpc.signatures(payer, { limit: 1 })
    await store.applyMeta({ feeWalk: { cursor: null, before: null } }, {}, { feeCursor: newest?.signature ?? '', feeCursorSlot: newest?.slot ?? 0 })
    return []
  }

  const notes: string[] = []
  const stopAt = Date.now() + maxMs
  let budget = maxFetch
  /** How far this walk has got, as stored; and the row the next list starts after. */
  let before = meta.feeBefore ?? null
  let from = before
  let top = { signature: meta.feeTop ?? '', slot: meta.feeTopSlot ?? 0 }
  while (budget > 0 && Date.now() < stopAt) {
    const slot = Math.max(top.slot, meta.feeCursorSlot ?? 0)
    const page = await rpc.signatures(payer, { before: from ?? undefined, until: cursor || undefined, limit: PAGE, ...(slot ? { minContextSlot: slot } : {}) })
    // A node that doesn't know the cursor lists past it, and fees already counted would count again.
    if (page.some(s => s.signature === cursor || (s.slot ?? 0) < (meta.feeCursorSlot ?? 0))) {
      return [...notes, 'fees released by others: this node does not know the last one counted, trying again']
    }
    const last = page.length < PAGE
    from = page.at(-1)?.signature ?? from
    let rows = page
    if (before == null) {
      // Leave the newest for later: a node can list an older transaction after a newer one.
      const settled = settledRow(page, now)
      if (!settled && last) return notes
      if (!settled) continue
      rows = page.slice(page.indexOf(settled))
      top = { signature: settled.signature, slot: settled.slot ?? 0 }
    }

    for (let i = 0; i === 0 || i < rows.length; i += CHUNK) {
      const chunk = rows.slice(i, i + CHUNK)
      const { lamports, gifts, read, lost } = await readReleases(rpc, chunk, payer, giving ? own : null, now)
      budget -= chunk.filter(s => s.err == null).length
      const done = last && i + CHUNK >= rows.length && read === chunk.length
      const at = read > 0 ? chunk[read - 1].signature : before
      if (!done && at === before) return notes
      const credit = creditOf(lamports / 1e9, rules)
      const moved = await store.applyMeta(
        { feeWalk: { cursor, before } },
        { ...credit, potSol: credit.potSol + gifts / 1e9, giftsSol: gifts / 1e9 },
        done
          ? { feeCursor: top.signature, feeCursorSlot: top.slot, feeTop: null, feeTopSlot: 0, feeBefore: null, feeWalkAt: 0 }
          : { feeTop: top.signature, feeTopSlot: top.slot, feeBefore: at, feeWalkAt: meta.feeWalkAt || now },
      )
      // Another instance is walking too, and has counted these.
      if (!moved) return notes
      if (lamports > 0) notes.push(`added ${lamports / 1e9} SOL of creator fees someone else released`)
      if (gifts > 0) notes.push(`added ${gifts / 1e9} SOL given to the pot`)
      if (lost > 0) notes.push(`payout wallet: the RPC can't show ${lost} transaction(s) more than ten minutes old, so any creator fees in them aren't in the pot`)
      if (done || read < chunk.length) return notes
      before = at
      if (budget <= 0 || Date.now() >= stopAt) break
    }
    from = before
  }
  return [...notes, "fees released by others: still going through the payout wallet's transactions"]
}

/** What these rows released, and gave unless `own` is null, up to the first one the RPC can't show yet, and how many rows that covers. */
async function readReleases(rpc: SignatureSource, rows: readonly SignatureInfo[], payer: string, own: readonly string[] | null, now: number): Promise<{ lamports: number; gifts: number; read: number; lost: number }> {
  let lamports = 0
  let gifts = 0
  let lost = 0
  for (let i = 0; i < rows.length; i += CONCURRENCY) {
    const batch = rows.slice(i, i + CONCURRENCY)
    const got = await Promise.all(batch.map(s => (s.err == null ? rpc.transaction(s.signature) : null)))
    for (const [j, s] of batch.entries()) {
      const tx = got[j]
      if (s.err == null && tx == null && rowTime(s) > now - MISSING_AFTER_MS) return { lamports, gifts, read: i + j, lost }
      if (s.err == null && tx == null) lost++
      if (!tx) continue
      lamports += releasedTo(tx, payer)
      if (own) gifts += giftTo(tx, payer, own)
    }
  }
  return { lamports, gifts, read: rows.length, lost }
}
