import { splitPot, tooSmall, type PotSplit } from './payout'
import { closeWindow, twap } from './price'
import { rank, type Ranked } from './ranking'
import { judge, type CheckId, type Rules } from './rules'
import type { Holder } from './types'

/**
 * A round's receipt: everything needed to work out its winners again. The
 * server publishes it, the browser reruns the same rules over it, and a paid
 * round's transaction carries its fingerprint, so it can't be rewritten later.
 *
 * What it proves: given these holders and prices, the rules pick these winners
 * and these amounts. That the holders and prices are true is what the coin's
 * own trades on Solana show.
 */
export interface Receipt {
  v: 1
  /** The coin's mint, or "demo:<slug>" on demo data. */
  token: string
  round: number
  /** The round's 0:00, unix ms (demo: the market's own clock). */
  endsAt: number
  rules: Rules
  /** SOL in the pot, and the least a pot must hold to be paid out. */
  pot: number
  minPot: number
  /** The closing price, SOL per token. */
  price: number
  /** What it averages: [time, price], oldest first. Empty when the last trade alone set it. */
  prices: [number, number][]
  /** Wallets judged, and how many passed all eight rules. */
  judged: number
  eligible: number
  /** Wallets that passed, in payout order, from the first. */
  line: Holder[]
  /** Wallets as deep as someone who was paid that didn't pass, deepest first. */
  passedOver: Holder[]
  /** How many of those there were, listed or not. */
  passedOverCount: number
  /** Wallets that passed the rules but weren't paid their place. */
  dropped: { wallet: string; why: DropReason }[]
  winners: { wallet: string; sol: number }[]
  split: Pick<PotSplit, 'payout' | 'burn' | 'platform' | 'carry'>
  /** Nobody was sent anything: payouts were off. */
  practice?: true
  /** Wallets were in line for a full pot, but payouts were paused, so nobody was paid. */
  paused?: true
}

/**
 * `blocked`: an address that can't be sent SOL, so the next in line takes its place.
 * `unchecked`: its transactions couldn't all be read in time. It keeps its place, and
 * its share stays in the pot, so nobody gains by burying it in transactions.
 */
export type DropReason = 'unchecked' | 'blocked'

/** Most wallets listed on each side. Enough to check the winners and see who came next. */
export const RECEIPT_ROWS = 40

/** Only what the rules read. */
function facts(h: Holder): Holder {
  return {
    wallet: h.wallet,
    balance: h.balance,
    bought: h.bought,
    spent: h.spent,
    firstBuyAt: h.firstBuyAt,
    sold: h.sold,
    movedOut: h.movedOut,
    gotTransfer: h.gotTransfer,
    lastWinRound: h.lastWinRound,
    recent: (h.recent ?? []).map(l => ({ at: l.at, tokens: l.tokens, sol: l.sol, ...(l.cap != null ? { cap: l.cap } : {}) })),
    capCutSol: h.capCutSol ?? 0,
    paidSol: h.paidSol ?? 0,
  }
}

export interface ReceiptInput {
  token: string
  round: number
  endsAt: number
  rules: Rules
  pot: number
  minPot: number
  price: number
  points: readonly { at: number; price: number }[]
  /** Every holder, as ranked at 0:00. */
  ranked: readonly Ranked[]
  dropped?: readonly { wallet: string; why: DropReason }[]
  winners: readonly { wallet: string; sol: number }[]
  split: PotSplit
  practice?: boolean
  paused?: boolean
}

export function buildReceipt(r: ReceiptInput): Receipt {
  const passed = r.ranked.filter(x => x.verdict.eligible)
  const dropped = [...(r.dropped ?? [])]
  // The wallets a reader will ask about: at least as deep as the last one paid, but not in line.
  const last = passed.find(x => x.holder.wallet === r.winners.at(-1)?.wallet) ?? passed.at(-1)
  const depth = last?.verdict.drawdownPct ?? 0
  const over = r.ranked.filter(x => !x.verdict.eligible && x.holder.balance > 0 && x.verdict.drawdownPct != null && x.verdict.drawdownPct < 0 && x.verdict.drawdownPct <= depth)
  // Always list as far as the last winner, however many were dropped before it.
  const lastPlace = Math.max(-1, ...r.winners.map(w => passed.findIndex(x => x.holder.wallet === w.wallet)))
  return {
    v: 1,
    token: r.token,
    round: r.round,
    endsAt: r.endsAt,
    rules: r.rules,
    pot: r.pot,
    minPot: r.minPot,
    price: r.price,
    prices: r.points.map(p => [p.at, p.price]),
    judged: r.ranked.length,
    eligible: passed.length,
    line: passed.slice(0, Math.max(RECEIPT_ROWS, lastPlace + 1)).map(x => facts(x.holder)),
    passedOver: over.slice(0, RECEIPT_ROWS).map(x => facts(x.holder)),
    passedOverCount: over.length,
    dropped,
    winners: r.winners.map(w => ({ wallet: w.wallet, sol: w.sol })),
    split: { payout: r.split.payout, burn: r.split.burn, platform: r.split.platform, carry: r.split.carry },
    ...(r.practice ? { practice: true as const } : {}),
    ...(r.paused ? { paused: true as const } : {}),
  }
}

export interface ReceiptCheck {
  id: 'price' | 'line' | 'order' | 'winners' | 'amounts'
  ok: boolean
  /** What was checked, in plain words. */
  what: string
  /** What came out. */
  detail: string
}

const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(1e-12, Math.abs(b) * 1e-9)
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** Works the round out again from its receipt alone, with the same rules the payout ran. */
export function recheck(r: Receipt): ReceiptCheck[] {
  const checks: ReceiptCheck[] = []
  const ctx = { price: r.price, pot: r.pot, now: r.endsAt, round: r.round }

  const [from, to] = closeWindow(r.endsAt, r.rules)
  const close = twap(r.prices.map(([at, price]) => ({ at, price })), from, to)
  checks.push({
    id: 'price',
    ok: close == null ? r.prices.length === 0 : near(close, r.price),
    what: `Closing price is the average of the last ${r.rules.closeWindowMinutes} minutes`,
    detail: close == null ? 'No trade was big enough to average, so the last trade set it' : `${count(r.prices.length, 'price point')} averaged`,
  })

  const line = r.line.map(h => ({ h, v: judge(h, ctx, r.rules) }))
  const over = r.passedOver.map(h => ({ h, v: judge(h, ctx, r.rules) }))
  const wrong = line.filter(x => !x.v.eligible).length + over.filter(x => x.v.eligible).length
  checks.push({
    id: 'line',
    ok: wrong === 0,
    what: 'Every wallet in line passes all eight rules, and every wallet passed over fails one',
    detail: wrong === 0 ? `${count(line.length, 'wallet')} in line, ${over.length} passed over` : `${count(wrong, 'wallet')} judged differently`,
  })

  const again = rank(r.line, ctx, r.rules).map(x => x.holder.wallet)
  const inOrder = again.every((w, i) => w === r.line[i].wallet)
  checks.push({
    id: 'order',
    ok: inOrder,
    what: 'The line runs from the deepest below its average buy',
    detail: inOrder ? 'Same order' : 'The order differs',
  })

  const why = (reason: DropReason) => new Set(r.dropped.filter(d => d.why === reason).map(d => d.wallet))
  const [blocked, kept] = [why('blocked'), why('unchecked')]
  const front = again.filter(w => !blocked.has(w)).slice(0, r.rules.shares.length)
  const nobody = r.winners.length === 0
  const lossOf = new Map(line.map(x => [x.h.wallet, x.v.lossSol]))
  const shares = splitPot(r.pot, front.length, r.rules, front.map(w => (kept.has(w) ? 0 : (lossOf.get(w) ?? 0)))).winners
  // Everyone whose place is paid, with what it pays.
  const places = front.map((wallet, i) => ({ wallet, sol: shares[i] })).filter(p => !kept.has(p.wallet))
  const keptBack = front.length - places.length
  const same = nobody
    ? r.paused || places.length === 0 || tooSmall(r.pot, places.map(p => p.sol), r.minPot)
    : places.length === r.winners.length && places.every((p, i) => p.wallet === r.winners[i].wallet)
  checks.push({
    id: 'winners',
    ok: same,
    what: 'The winners are the first in line',
    detail: nobody
      ? places.length === 0
        ? keptBack
          ? 'The first in line couldn’t be checked in time, so nobody was paid'
          : 'Nobody was in line, so nobody was paid'
        : r.paused
          ? `${count(again.filter(w => !blocked.has(w)).length, 'wallet')} in line, but payouts were paused, so nobody was paid and the pot carried over`
        : same
          ? r.pot < r.minPot
            ? `${count(again.filter(w => !blocked.has(w)).length, 'wallet')} in line, but the pot held less than the ${r.minPot} SOL it takes to pay, so it carried over`
            : 'The pot was too small to pay out, so it carried over'
          : 'Wallets were in line, but nobody was paid'
      : same
        ? `${count(r.winners.length, 'winner')} from the front of the line${blocked.size ? `, after ${count(blocked.size, 'wallet')} lost ${blocked.size === 1 ? 'its' : 'their'} place` : ''}${keptBack ? `, ${count(keptBack, 'place')} kept back` : ''}`
        : 'Different wallets come first',
  })

  const due = new Map(places.map(p => [p.wallet, p.sol]))
  const amounts = r.winners.every(w => near(w.sol, due.get(w.wallet) ?? NaN))
  checks.push({
    id: 'amounts',
    ok: amounts,
    what: 'Each got its share of the pot, and never more than it was down',
    detail: nobody ? 'Nothing was paid' : amounts ? 'Same amounts' : 'The amounts differ',
  })
  return checks
}

/** The rule that kept a passed-over wallet out, from the receipt. */
export function failedRule(r: Receipt, h: Holder): { id: CheckId; rule: string; status: string } | null {
  const bad = judge(h, { price: r.price, pot: r.pot, now: r.endsAt, round: r.round }, r.rules).checks.find(c => !c.ok)
  return bad ? { id: bad.id, rule: bad.rule, status: bad.status } : null
}

/** What a payout transaction's memo says. */
export const receiptMemo = (round: number, sha: string) => `Wicked round ${round} receipt sha256 ${sha}`

/** sha256 of the receipt's exact text, as hex. The same call works in Node and in browsers. */
export async function fingerprint(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('')
}
