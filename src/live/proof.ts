import bs58 from 'bs58'
import { failedRule, receiptMemo, type Receipt } from '@/engine/receipt'
import type { Holder } from '@/engine/types'
import { foldWallet } from './fold'
import { accountKeys, parseTransaction, signersOf, type LedgerEvent, type RawTransaction } from './parse'
import { TOKEN_2022_PROGRAM, TOKEN_PROGRAM, tokenAccount } from './pda'

/**
 * Checks a paid round against Solana itself, from the visitor's own browser
 * through a public node that isn't ours.
 *
 * The receipt shows that the rules pick these winners from these holders. This
 * shows that the holders are true: it reads every transaction of the token
 * accounts of the wallets that were paid, and of the deepest ones passed over,
 * rebuilds what each bought, held, sold and sent with the code the payouts run
 * on, and compares that with the receipt. It also reads the payout, for what
 * each winner was sent and the fingerprint of the receipt.
 *
 * Not covered, and said on the page: the closing price, the 15-minute caps on
 * what a buy counts for, what a wallet was paid before, and tokens a wallet
 * keeps in a second token account of the same coin. The public code and
 * Solscan show those.
 */

export interface Listed {
  signature: string
  err?: unknown
}

/** Where the chain is read. Null and throws both mean the node didn't answer. */
export interface ChainReader {
  transaction(signature: string): Promise<RawTransaction | null>
  /** An account's transactions, newest first, `PAGE` at most. */
  signatures(account: string): Promise<Listed[]>
}

export interface Proof {
  id: string
  /** The wallet it is about, if any. */
  wallet?: string
  /** True or false once compared; null if the node couldn't show enough to tell. */
  ok: boolean | null
  what: string
  detail: string
}

/** A list this long may be cut short. */
export const PAGE = 1000
/** Most transactions read for one wallet: a public node only answers a few a second. */
export const MAX_READ = 60
/** Passed-over wallets checked, deepest first. */
export const OVER = 3

const MEMO_PROGRAM = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'

const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(1e-6, Math.abs(b) * 1e-9)
const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`
const whole = (n: number) => Math.round(n).toLocaleString('en-US')

/** Every memo in a transaction, as text. */
function memos(tx: RawTransaction): string[] {
  const keys = accountKeys(tx)
  return (tx.transaction.message.instructions ?? [])
    .filter(ix => (ix.programId ?? (ix.programIdIndex != null ? keys[ix.programIdIndex] : '')) === MEMO_PROGRAM && ix.data)
    .map(ix => new TextDecoder().decode(bs58.decode(ix.data!)))
}

/** The payout: who sent it, what each winner got, and whose receipt it carries. */
export function provePayment(tx: RawTransaction | null, receipt: Receipt, sha: string, payer: string | null): Proof[] {
  const paid = 'The payout on Solana sent each winner this amount'
  const memo = 'It carries this receipt’s fingerprint, so the receipt can’t have changed since'
  if (!tx?.meta) return [{ id: 'paid', ok: null, what: paid, detail: 'The node couldn’t show the payout' }]
  const keys = accountKeys(tx)
  const got = (wallet: string) => {
    const at = keys.indexOf(wallet)
    return at < 0 ? 0 : (tx.meta!.postBalances?.[at] ?? 0) - (tx.meta!.preBalances?.[at] ?? 0)
  }
  // Paid to the lamport, rounded down.
  const right = receipt.winners.filter(w => Math.abs(got(w.wallet) - w.sol * 1e9) <= 1.5).length
  const sender = payer == null || signersOf(tx)[0] === payer
  const landed = tx.meta.err == null
  return [
    {
      id: 'paid',
      ok: landed && sender && right === receipt.winners.length,
      what: paid,
      detail: !landed ? 'The transaction failed' : !sender ? 'Another wallet sent it' : `${right} of ${count(receipt.winners.length, 'winner')}, from the payout wallet`,
    },
    { id: 'memo', ok: memos(tx).includes(receiptMemo(receipt.round, sha)), what: memo, detail: `Memo of round ${receipt.round}` },
  ]
}

const lots = (h: Pick<Holder, 'recent' | 'capCutSol'>) => (h.recent ?? []).reduce((s, l) => s + l.tokens, 0)

/** Whether the chain's account of a wallet is the receipt's. */
function sameFacts(a: Holder, b: Holder): boolean {
  return (
    near(a.balance, b.balance) &&
    near(a.bought, b.bought) &&
    near(a.spent, b.spent) &&
    a.firstBuyAt === b.firstBuyAt &&
    a.sold === b.sold &&
    a.movedOut === b.movedOut &&
    a.gotTransfer === b.gotTransfer &&
    lots(b) <= a.bought + 1e-6
  )
}

/**
 * Whether a wallet's transactions give what the receipt says about it. A round
 * is judged a few seconds after 0:00 on all that was known by then, so the
 * receipt matches the wallet as it was at 0:00 or after one of the next trades.
 */
export function matchHolder(h: Holder, events: readonly LedgerEvent[], endsAt: number): boolean {
  const sorted = events.filter(e => e.wallet === h.wallet).sort((a, b) => a.slot - b.slot || a.ix - b.ix)
  const before = sorted.filter(e => e.at <= endsAt).length
  for (let n = before; n <= sorted.length; n++) if (sameFacts(foldWallet(h.wallet, sorted.slice(0, n)), h)) return true
  return false
}

/** Everything a wallet did with the coin, read from its token accounts. Null if the node couldn't show it all. */
async function tradesOf(wallet: string, mint: string, chain: ChainReader): Promise<{ events: LedgerEvent[]; read: number } | 'many' | null> {
  try {
    // A coin lives under one of two token programs; the other list is empty.
    const lists = [await chain.signatures(tokenAccount(wallet, mint, TOKEN_2022_PROGRAM)), await chain.signatures(tokenAccount(wallet, mint, TOKEN_PROGRAM))]
    if (lists.some(l => l.length >= PAGE)) return 'many'
    const rows = [...new Set(lists.flat().filter(s => s.err == null).map(s => s.signature))]
    if (rows.length > MAX_READ) return 'many'
    const events: LedgerEvent[] = []
    for (const signature of rows) {
      const tx = await chain.transaction(signature)
      if (!tx?.meta) return null
      events.push(...parseTransaction(tx, mint))
    }
    return { events, read: rows.length }
  } catch {
    return null
  }
}

async function proveHolder(h: Holder, r: Receipt, chain: ChainReader, paid: boolean): Promise<Proof> {
  const got = await tradesOf(h.wallet, r.token, chain)
  const base = { id: h.wallet, wallet: h.wallet }
  const bought = `bought ${whole(h.bought)} tokens for ${h.spent.toFixed(3)} SOL`
  const why = failedRule(r, h)?.status ?? 'No rule failed'
  const what = paid ? `Paid: ${bought}, never sold or sent any away` : `Passed over (${why[0].toLowerCase()}${why.slice(1)}): ${bought}`
  if (got === 'many') return { ...base, ok: null, what, detail: 'It traded too often to read here' }
  if (got == null) return { ...base, ok: null, what, detail: 'The node couldn’t show all of its transactions' }
  const ok = matchHolder(h, got.events, r.endsAt)
  return { ...base, ok, what, detail: ok ? `${count(got.read, 'transaction')} read, same as the receipt` : `${count(got.read, 'transaction')} read, and they say something else` }
}

/** Checks a paid round, handing over each result as it comes. Never throws. */
export async function proveOnChain(o: { receipt: Receipt; sha: string; sig: string; payer: string | null; chain: ChainReader; onProof: (p: Proof) => void }): Promise<void> {
  const { receipt: r, chain, onProof } = o
  const tx = await chain.transaction(o.sig).catch(() => null)
  provePayment(tx, r, o.sha, o.payer).forEach(onProof)
  const line = new Map(r.line.map(h => [h.wallet, h]))
  for (const w of r.winners) {
    const h = line.get(w.wallet)
    onProof(h ? await proveHolder(h, r, chain, true) : { id: w.wallet, wallet: w.wallet, ok: false, what: 'A winner', detail: 'It isn’t in the receipt’s line' })
  }
  for (const h of r.passedOver.slice(0, OVER)) onProof(await proveHolder(h, r, chain, false))
}
