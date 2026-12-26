import 'server-only'
import { cacheLife } from 'next/cache'
import { Keypair } from '@solana/web3.js'
import { alertOn } from './alerts'
import { auditAccounts } from './audit'
import { backfill } from './backfill'
import { RawRpc, SolanaChain } from './chain'
import { firstRoundStart, lastEndedRound, roundAt, roundEnd } from './clock'
import { liveConfig, type LiveConfig } from './config'
import { errorText, hideSecrets } from './errors'
import { creditReleasedFees } from './fees'
import { claimBooks, creditTrades, PracticeChain } from './practice'
import type { StoredHolder } from './fold'
import { boardOf, handOf, type HandCard } from './hands-board'
import { findProblems, type Problem } from './health'
import { MongoListings } from './listings-mongo'
import { INGEST_MARGIN_MS } from './mature'
import { MongoStore } from './mongo'
import { LIVE_TOKEN } from './public'
import { isLocked, openLock, sealBooks } from './lock'
import { finishClaim, roundLengthChanged, runBurn, settleDue, type Chain, type SettleDeps, type SettleReport } from './settle'
import { paidOf } from './paid-to'
import type { RawTransaction } from './parse'
import type { Round } from './push'
import { buildSnapshot, standOf, toResult, type LiveResult, type LiveSnapshot, type Standing, type WalletAnswer } from './snapshot'
import { FINAL_STATUSES, type LiveMeta, type VoteChange } from './store'
import { TOKEN_SUPPLY } from '@/demo/tokens'
import { nextInLine } from '@/lib/next-in-line'
import { ballotOf, COUNT_EVERY_MS, type Ballot } from '@/engine/ballot'
import { splitFees, splitPot, tooSmall } from '@/engine/payout'
import { winners } from '@/engine/ranking'
import type { Rules } from '@/engine/rules'
import type { HandsBoard } from '@/lib/hands'
import type { PaidWallet } from '@/lib/paid-wallet'
import type { Wrapped } from '@/lib/wrapped'
import { maySettle, thisVersion } from './version'
import { applyVote, checkVoters, clockNow, countVotes, rulesNow, standings, votersNow, type Standings } from './vote'
import { runTestPayout } from './testpay'
import { wrappedOf } from './wrapped'

/**
 * Live mode's services for route handlers: the store, the chain, and the
 * maintenance every trigger shares. Built once per server instance.
 */

export interface Live {
  config: LiveConfig
  store: MongoStore
  /** Null without an RPC URL or a usable payout key; `chainError` says why. */
  chain: Chain | null
  chainError: string | null
  /** The payout wallet itself. Null in a practice run, which has none. */
  wallet: SolanaChain | null
  /** That wallet in a practice run, for its one test payout and nothing else (testpay.ts). Null unless that is switched on. */
  testWallet?: SolanaChain | null
  rpc: RawRpc | null
  deps: SettleDeps
  /** What alerts call the coin, when it isn't the site's own. */
  label?: string
  /** Trades and transfers kept for it, when there is a limit. */
  maxEvents?: number
  /** True while the database is too full to store more of its trades. $WICK's own never ask. */
  noRoom?: () => Promise<boolean>
}

let cached: Promise<Live> | null = null

/** Null when the site runs the demo, or live mode has no database yet. */
export async function getLive(): Promise<Live | null> {
  const config = liveConfig()
  if (!config?.mongoUri) return null
  cached ??= open(config).catch(err => {
    cached = null
    throw err
  })
  return cached
}

async function open(config: LiveConfig): Promise<Live> {
  hideSecrets([
    config.payoutKey, config.testPayoutKey, config.mongoUri, config.webhookSecret, config.cronSecret, config.jupiterKey, config.alerts.telegramToken,
    // An address can carry a key: hide it whole, and each part that could be the key.
    ...[config.rpcUrl, config.historyRpcUrl, config.jupiterUrl, config.alerts.webhookUrl].filter(u => u != null).flatMap(u => {
      const { searchParams, pathname, username, password } = new URL(u)
      return [u, ...searchParams.values(), ...pathname.split('/'), username, password]
    }),
  ])
  const store = await MongoStore.open(config.mongoUri!, config.mongoDb, config.mint)
  const solana = (secretKey: string) =>
    new SolanaChain({
      rpcUrl: config.rpcUrl!,
      secretKey,
      mint: config.mint,
      priorityMicroLamports: config.priorityMicroLamports,
      jupiterUrl: config.jupiterUrl,
      jupiterKey: config.jupiterKey,
    })
  let wallet: SolanaChain | null = null
  let chain: Chain | null = null
  let chainError = await claimBooks(store, config.practiceRun, config.rules)
  if (chainError) config = { ...config, payoutsEnabled: false, listingErrors: [...config.listingErrors, chainError] }
  else if (!config.rpcUrl) chainError = 'SOLANA_RPC_URL is not set'
  // Reading the chain takes a client, and a client takes a key: a made-up one that owns nothing.
  else if (config.practiceRun) chain = new PracticeChain(solana(JSON.stringify([...Keypair.generate().secretKey])))
  else if (!config.payoutKey) chainError = 'PAYOUT_WALLET_PRIVATE_KEY is not set'
  else {
    try {
      chain = wallet = solana(config.payoutKey)
    } catch (err) {
      // Never echo the key: only the reason.
      chainError = err instanceof Error && /64-byte/.test(err.message) ? err.message : 'PAYOUT_WALLET_PRIVATE_KEY could not be read'
    }
  }
  let testWallet: SolanaChain | null = null
  if (config.testPayoutKey && config.rpcUrl && !chainError) {
    try {
      testWallet = solana(config.testPayoutKey)
    } catch {
      chainError = 'PAYOUT_WALLET_PRIVATE_KEY could not be read, so there will be no test payout'
    }
  }
  const rpc = config.historyRpcUrl ? new RawRpc(config.historyRpcUrl, config.rpcConcurrency) : null
  return {
    config,
    store,
    chain,
    chainError,
    wallet,
    testWallet,
    rpc,
    deps: {
      mint: config.mint,
      store,
      chain,
      rpc,
      rules: config.rules,
      // Listings buy this coin to burn it. Between the two their wallets hold some, and no pot is for them.
      neverPaid: async () => (await (await MongoListings.open(config.mongoUri!, config.mongoDb)).all('active')).map(l => l.wallet),
      config: {
        payoutsEnabled: config.payoutsEnabled,
        payoutsOver: config.payoutsOver,
        excludeWallets: config.excludeWallets,
        minPayoutSol: config.minPayoutSol,
        platformWallet: config.platformWallet,
        burnEnabled: config.burnEnabled,
        minBurnSol: config.minBurnSol,
        reserveSol: config.reserveSol,
        practiceRun: config.practiceRun,
      },
    },
  }
}

/** The coin's books, which its rounds are timed by. */
const metaOf = (live: Live, now = Date.now()): Promise<LiveMeta> => live.store.meta(firstRoundStart(now, live.config.rules.roundMinutes), live.config.rules.roundMinutes)

const FEES_FRESH_MS = 20_000
const PAGE_SYNC_MS = 10_000
/** How often a waiting round may be polled for, across all instances. */
const DUE_SYNC_MS = 3_000
/** How long one call keeps retrying a payout that hit a passing fault. Leaves the rest of the minute for the last try to finish. */
const RETRY_FOR_MS = 20_000

/**
 * How long a poll may go on fetching: while a round waits, once a minute, and
 * behind a page view. Time is the limit rather than a number of transactions,
 * because anybody can name the coin in thousands of empty ones a minute, and a
 * poll that stops short of the newest leaves the round waiting.
 */
const DUE_MS = 15_000
const TICK_MS = 25_000
const VIEW_MS = 8_000
/** How often the scheduler calls (vercel.json), and how much sooner a payout must go out for a call to stay for it. */
const SCHEDULE_MS = 60_000
const WORTH_MS = 5_000
const MAX_FETCH = 30_000
/** A practice run stops storing trades at this many: it shares its database, and nobody asked it to keep a busy coin's for good. */
const PRACTICE_EVENTS = 250_000
/** Why a listing stops: anybody can send a coin around for next to nothing, and every coin shares one database. */
export const TOO_MUCH = 'more than is kept for one coin'
/** Why every listing stops: what they store may never take the room $WICK's own rounds need. */
export const NO_ROOM = 'the database has no room for more trades'
/** How long before 0:00 the leaders' token accounts are first checked, so a payout has little left to look up. */
const AUDIT_BEFORE_MS = 150_000
const AUDIT_LEADERS = 10
/** Counted from when their balances are in, so one that takes long to answer leaves time for the others. */
const AUDIT_MS = 10_000
const AUDIT_FETCH = 1_500

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

/** Re-reads unclaimed creator fees for the pot display, at most every 20 seconds across all instances. */
async function refreshFees(live: Live, now: number) {
  if (!live.wallet) return
  if (!(await live.store.applyMeta({ feesCheckedBefore: now - FEES_FRESH_MS }, {}, { pendingFeesAt: now }))) return
  const read = live.wallet.feesWaiting?.() ?? live.wallet.pendingFeesSol().then(claimable => ({ claimable, small: 0 }))
  const fees = await read.catch(() => null)
  if (fees) await live.store.setMeta({ pendingFeesSol: fees.claimable, smallFeesSol: fees.small })
}

/** Reads the payout wallet's balance and fee route for the health check, at most every 5 minutes. */
async function refreshWallet(live: Live, now: number) {
  if (!live.wallet) return
  if (!(await live.store.applyMeta({ walletCheckedBefore: now - 5 * 60_000 }, {}, { walletCheckedAt: now }))) return
  const owed = async () => {
    const m = await live.store.meta(now)
    return m.claim || m.burn ? null : m.potSol + m.burnOwedSol
  }
  const before = await owed()
  const [sol, route] = await Promise.allSettled([live.wallet.walletSol(), live.wallet.feeRoute()])
  const after = await owed()
  await live.store.setMeta({
    ...(sol.status === 'fulfilled' ? { walletSol: sol.value } : {}),
    // Only when no claim, payout or buyback moved SOL while it was read.
    ...(sol.status === 'fulfilled' && after != null && after === before ? { walletSpareSol: sol.value - after } : {}),
    ...(route.status === 'fulfilled' ? { feeRouteProblem: route.value.kind === 'none' ? route.value.reason : null, feeShared: route.value.kind === 'shared' } : {}),
  })
}

async function poll(live: Live, now: number, maxMs: number, prove: boolean) {
  const { store, config } = live
  if (config.practiceRun && (await store.eventCount(PRACTICE_EVENTS)) > PRACTICE_EVENTS) throw new Error(`the practice run stopped at ${PRACTICE_EVENTS} stored trades`)
  if (live.maxEvents && (await store.eventCount(live.maxEvents)) > live.maxEvents) throw new Error(`${TOO_MUCH}: it has over ${live.maxEvents} trades and transfers`)
  if (await live.noRoom?.()) throw new Error(NO_ROOM)
  // A real coin's fees are claimed. A practice run works them out from the trades themselves.
  const onNew = config.practiceRun ? (txs: RawTransaction[]) => creditTrades(store, txs, config.mint, config.rules, now) : undefined
  const before = live.rpc!.bulk
  const report = await backfill(store, live.rpc!, config.mint, { maxFetch: MAX_FETCH, maxMs, now, prove, onNew, roundMinutes: config.rules.roundMinutes })
  const after = live.rpc!.bulk
  if (after.works != null && (after.works !== before.works || after.fault !== before.fault)) await store.setMeta({ reads: { bulk: after.works, fault: after.fault } })
  return report
}

/**
 * Pays any round that has ended. Cheap when nothing is due: one read.
 *
 * Before paying, it polls the chain itself: only a poll shows that no trade is
 * missing, and this way a round pays about 20 seconds after 0:00 instead of
 * waiting for the next tick. `polled` says the caller just made one. While the
 * ledger isn't there yet, or a payout hits a passing fault, it tries again for
 * a while instead of leaving the winners to the next trigger.
 */
export async function settleIfDue(live: Live, now = Date.now(), polled = false, retryMs = RETRY_FOR_MS): Promise<SettleReport | null> {
  const meta = await metaOf(live, now)
  if (roundLengthChanged(meta, rulesNow(live.config.rules, meta).roundMinutes) || !maySettle(meta, now)) return null
  const { start, rules } = clockNow(live.config.rules, meta, now)
  const due = lastEndedRound(now, start, rules.roundMinutes)
  if (meta.lastSettledRound >= due) return null

  const complete = roundEnd(due, start, rules.roundMinutes) + INGEST_MARGIN_MS
  const behind = async () => live.rpc != null && (await live.store.meta(meta.start)).ingestedUntil < complete
  let polling = polled
  if (!polled && now >= complete && (await behind())) {
    // One poll at a time: whoever loses this leaves the round to the winner.
    if (!(await live.store.applyMeta({ syncedBefore: now - DUE_SYNC_MS }, {}, { lastSyncAt: now }))) return null
    await poll(live, now, DUE_MS, true)
    polling = true
  }

  let report = await settleDue(live.deps)
  while ((report.retry || (report.waiting && polling)) && Date.now() - now < retryMs) {
    await sleep(1_500)
    if (report.waiting && live.rpc) await poll(live, Date.now(), DUE_MS, true)
    report = await settleDue(live.deps)
  }
  // A payout changes the pot; show the new one straight away. Waiting for trades changes nothing.
  if (!report.waiting && live.config.payoutsEnabled) await live.store.setMeta({ pendingFeesSol: 0, pendingFeesAt: 0 })
  // A vote's result takes over right behind the last round it doesn't apply to. The next tick does it if this can't.
  await applyVote(live.store, live.config.rules).catch(() => undefined)
  return report
}

/**
 * Checks the token accounts of everyone near the front of the line for
 * transfers the coin's own list can't show (audit.ts), twice before each 0:00.
 * A payout checks its winners again; this leaves it only the last few minutes.
 */
async function auditLeaders(live: Live, by: number): Promise<string[]> {
  const { chain, rpc, store, config } = live
  if (!chain || !rpc) return []
  const now = Date.now()
  const meta = await metaOf(live, now)
  const clock = clockNow(config.rules, meta, now)
  const minutes = clock.rules.roundMinutes
  const next = roundEnd(lastEndedRound(now, clock.start, minutes) + 1, clock.start, minutes)
  if (!meta.historyDone || (next - now > AUDIT_BEFORE_MS && !meta.auditBehind)) return []

  const { rows, stored } = await buildSnapshot(store, { mint: config.mint, rules: config.rules, now, payoutsOn: config.payoutsEnabled, exclude: await excluded(live) })
  const leaders = [...rows.values()].filter(x => x.place != null && x.verdict.eligible).sort((a, b) => a.place! - b.place!).slice(0, AUDIT_LEADERS).map(x => x.holder.wallet)
  if (leaders.length === 0) return []
  const held = await chain.tokenBalances(leaders, Math.max(...leaders.map(w => stored.get(w)?.slot ?? 0)))
  const found = await auditAccounts(store, rpc, config.mint, [...held].map(([wallet, h]) => ({ wallet, ...h })), { now, roundMinutes: minutes, maxFetch: AUDIT_FETCH, stopAt: Math.min(Date.now() + AUDIT_MS, by) })
  const auditBehind = found.complete.size < leaders.length
  if (auditBehind !== meta.auditBehind) await store.setMeta({ auditBehind })
  return [
    ...(found.events > 0 ? [`found ${found.events} token move(s) by the leaders that the coin's own list doesn't show`] : []),
    ...[...found.short].map(w => `${w} holds less than its trades say: marked as moved out`),
    ...(auditBehind ? [`${leaders.length - found.complete.size} of the first ${leaders.length} in line still have transactions to check`] : []),
  ]
}

/** What a page view may do after its response is sent. */
export async function afterView(live: Live) {
  const now = Date.now()
  await Promise.allSettled([
    settleIfDue(live, now),
    refreshFees(live, now),
    // Without a webhook, page views keep trades flowing between ticks. With the bulk call they cost next to nothing, so they do anyway.
    (!live.config.webhookSecret || live.rpc?.bulk.works) && live.rpc && (await live.store.applyMeta({ syncedBefore: now - PAGE_SYNC_MS }, {}, { lastSyncAt: now })) ? poll(live, now, VIEW_MS, false) : null,
  ])
}

/** How much of a minute one coin may use when it shares the tick with others (listings-server.ts). */
export interface Turn {
  /** Fetching trades, and looking for released fees. */
  pollMs: number
  /** Trying a payout again after a passing fault. */
  retryMs: number
  /** Past this moment nothing that can wait is started. */
  by: number
}

/**
 * The scheduled tick: catch up, pay, burn, and report what needs attention.
 * Runs after the response is sent, because free schedulers hang up long before
 * a payout confirms. What it did is kept in meta and shown by /api/live/status.
 */
export async function tick(live: Live, turn?: Turn) {
  const now = Date.now()
  const { store, config } = live
  // Only the site's own coin has a vote. A listing keeps the settings its creator signed.
  const hasVote = !turn
  const notes: string[] = []
  const step = async <T>(name: string, run: () => Promise<T>, canWait = false): Promise<T | undefined> => {
    if (canWait && turn && Date.now() > turn.by) return
    try {
      return await run()
    } catch (err) {
      notes.push(`${name}: ${errorText(err)}`)
    }
  }
  const meta = await metaOf(live, now)
  const { start, rules } = clockNow(config.rules, meta, now)
  const version = thisVersion()
  await store.setMeta({ lastTickAt: now, ...(version && { version }) })
  const sealed = await step('seal', () => sealBooks(store, config.payoutsOver, meta, rules.roundMinutes))
  if (sealed) notes.push(sealed)

  // Schedulers ping on the minute, which is exactly when rounds end. Wait out the
  // settling margin here rather than leave an unwatched round to the next minute.
  const due = lastEndedRound(now, start, rules.roundMinutes)
  const wait = roundEnd(due, start, rules.roundMinutes) + INGEST_MARGIN_MS + 500 - now
  if (!turn && live.rpc && meta.lastSettledRound < due && wait > 0) await sleep(wait)

  const at = Date.now()
  const [polled, released] = await Promise.all([
    live.rpc
      ? step('poll', async () => {
          await store.setMeta({ lastSyncAt: at })
          return poll(live, at, turn?.pollMs ?? TICK_MS, true)
        })
      : undefined,
    live.rpc && live.wallet
      ? step('released fees', async () => creditReleasedFees(store, live.rpc!, live.wallet!.payer, meta.start, at, live.config.rules, {
            own: [...(await excluded(live)), ...(meta.launchers ?? [])],
            // A listing's project pays its wallet's network fees: what it sends for them must not end up in the pot.
            ...(turn && { maxMs: turn.pollMs, gifts: false }),
          }))
      : undefined,
  ])
  if (polled && polled.events > 0) notes.push(`stored ${polled.events} new event(s) from ${polled.fetched} transaction(s)`)
  notes.push(...(released ?? []))
  // Looked for every minute, so the pages say within a minute that payouts are on again.
  const high = await step('new high', async () => openLock(store, config.payoutsOver, await metaOf(live, at), Date.now()))
  if (high?.note) notes.push(high.note)
  notes.push(...((await step('settle', () => settleIfDue(live, at, polled != null, turn?.retryMs)))?.notes ?? []))
  if (live.testWallet) notes.push(...((await step('test payout', () => runTestPayout(store, live.testWallet!, meta.start))) ?? []))
  notes.push(...((await step('claim', () => finishClaim(live.deps), true)) ?? []))
  if (hasVote) notes.push(...((await step('vote', async () => [...(await applyVote(store, config.rules)), ...(await countVotes(store, config.rules, async () => standings(store, await voteInput(live))))])) ?? []))
  notes.push(...((await step('burn', () => runBurn(live.deps), true)) ?? []))
  notes.push(...((await step('audit', () => auditLeaders(live, turn?.by ?? now + 50_000), true)) ?? []))
  // A minute missed here is made up for in the next one.
  if (hasVote && live.chain && !config.practiceRun) await step('voters', async () => checkVoters(store, live.chain!, await votersNow(store, await voteInput(live)), { now: Date.now(), by: now + 52_000, secret: config.cronSecret ?? config.mongoUri! }))
  await step('fees', () => refreshFees(live, at), true)
  await step('wallet', () => refreshWallet(live, at), true)
  await step('alerts', async () => {
    const sent = await alertOn(store, config.alerts, await problems(live), live.label ?? `$${LIVE_TOKEN?.ticker ?? ''}`.trim(), Date.now())
    if (sent.length) notes.push(`alerted: ${sent.join(', ')}`)
  })
  await store.setMeta({ lastTickNotes: notes.slice(-20) })

  // Page views pay a round too, but with nobody watching it would wait for the next call: the last one before 0:00 stays and pays it.
  // Not on a listing's turn: it is short, and the coins after it are waiting.
  const stay = live.rpc && !turn ? stayFor(now, start, rules.roundMinutes) : null
  if (stay != null) {
    await sleep(stay - Date.now())
    const before = notes.length
    notes.push(...((await step('settle', () => settleIfDue(live)))?.notes ?? []))
    if (notes.length > before) await store.setMeta({ lastTickNotes: notes.slice(-20) })
  }
  return notes
}

/** When the round under way can be paid, if a call made now should stay for that because the next one comes too late. */
export function stayFor(now: number, start: number, roundMinutes: number): number | null {
  const end = roundEnd(lastEndedRound(now, start, roundMinutes) + 1, start, roundMinutes)
  const ready = end + INGEST_MARGIN_MS + 500
  return now + SCHEDULE_MS >= ready + WORTH_MS ? ready : null
}

/** What needs the operator's attention right now. */
export async function problems(live: Live, now = Date.now()): Promise<Problem[]> {
  const { config } = live
  const [meta, rounds] = await Promise.all([metaOf(live, now), live.store.rounds(5)])
  return findProblems({
    meta,
    rounds,
    rules: rulesNow(config.rules, meta),
    clock: clockNow(config.rules, meta, now),
    now,
    payoutsEnabled: config.payoutsEnabled,
    chainError: live.chainError,
    listingErrors: config.listingErrors,
    webhook: config.webhookSecret != null || config.practiceRun || (live.rpc?.bulk.works ?? meta.reads?.bulk) === true,
    launcherKnown: config.excludeWallets.length > 0,
    reserveSol: config.reserveSol,
    minBurnSol: config.minBurnSol,
  })
}

export interface LiveRound {
  result: LiveResult
  prices: { at: number; price: number }[]
  from: number
  payoutPrice: number
  buys: number[]
}

/**
 * A finished round for its share page and card. A finished round never
 * changes, so it is cached for good; an open one is looked up again within seconds.
 * The chart starts and is marked by the buys of the wallet paid `place`.
 */
export async function liveRound(n: number, place = 1): Promise<LiveRound | null> {
  'use cache'
  return roundOf(n, getLive, place)
}

/** Only ever called inside `use cache`, which is what the cache lives are for. */
export async function roundOf(n: number, open: () => Promise<Live | null>, place = 1): Promise<LiveRound | null> {
  if (!Number.isInteger(n) || n < 1) return null
  const live = await open()
  if (!live) {
    cacheLife('seconds')
    return null
  }
  const doc = await live.store.round(n)
  if (!doc || !FINAL_STATUSES.has(doc.status)) {
    cacheLife('seconds')
    return null
  }
  cacheLife('max')
  const result = toResult(doc)
  const to = result.at
  const winners = doc.winners.length ? doc.winners : (doc.practice?.winners ?? [])
  const top = winners.find(w => w.place === place) ?? winners[0]
  const buys = top ? ((await live.store.eventsOf([top.wallet])).filter(e => e.kind === 'buy' && e.at <= to).map(e => e.at).sort((a, b) => a - b).slice(-8)) : []
  // Back to where it bought, however long ago: a fall drawn from a price that isn't in the picture explains nothing.
  const from = Math.min(to - 3_600_000, (buys[0] ?? to) - Math.max(5 * 60_000, (to - (buys[0] ?? to)) * 0.05))
  const step = Math.max(5_000, Math.ceil((to - from) / 180))
  const [inWindow, before] = await Promise.all([live.store.pricePoints(from, to, step), live.store.lastTradeAt(from)])
  const prices: { at: number; price: number }[] = before && before.tokens > 0 ? [{ at: from, price: before.sol / before.tokens }] : []
  for (const p of inWindow) {
    const last = prices[prices.length - 1]
    if (last && Math.floor(last.at / step) === Math.floor(p.at / step)) prices[prices.length - 1] = p
    else prices.push(p)
  }
  return { result, prices, from, payoutPrice: doc.price, buys }
}

const snaps = new WeakMap<Live, { at: number; value: Promise<Standing> }>()
const SNAP_MS = 1_500

/**
 * Every holder, kept in this instance's memory. After the first full read it
 * asks the database only for holders written since the last look (with a
 * minute of overlap for slow writes), and re-reads everything every 10 minutes.
 * Without this, each snapshot would read every holder document.
 */
const HOLDER_OVERLAP_MS = 60_000
const HOLDER_FULL_MS = 10 * 60_000
const holderCaches = new WeakMap<Live, { byWallet: Map<string, StoredHolder>; syncedAt: number; fullAt: number }>()

async function cachedHolders(live: Live, now = Date.now()): Promise<StoredHolder[]> {
  const c = holderCaches.get(live)
  if (!c || now - c.fullAt > HOLDER_FULL_MS) {
    const all = await live.store.holders()
    holderCaches.set(live, { byWallet: new Map(all.map(h => [h.wallet, h])), syncedAt: now, fullAt: now })
    return all
  }
  const changed = await live.store.holdersChangedSince(c.syncedAt - HOLDER_OVERLAP_MS)
  for (const h of changed) c.byWallet.set(h.wallet, h)
  c.syncedAt = now
  return [...c.byWallet.values()].filter(h => h.balance > 0 || h.bought > 0)
}

/** A finished round's receipt, exactly as it was fingerprinted. */
export async function liveReceipt(n: number, open: () => Promise<Live | null> = getLive): Promise<string | null> {
  if (!Number.isInteger(n) || n < 1) return null
  const live = await open()
  const doc = await live?.store.round(n)
  if (!live || !doc?.receipt || !FINAL_STATUSES.has(doc.status)) return null
  return live.store.receipt(n, doc.receipt)
}

/** Wallets never shown in line or paid. The coin's creator is read once per instance; until it can be, the rest still apply. */
async function excluded(live: Live): Promise<string[]> {
  const creator = await live.chain?.coinCreator().catch(() => null)
  let more = skipped.get(live)
  if (live.deps.neverPaid && (!more || Date.now() - more.at > SKIPPED_MS)) {
    const before = more?.wallets ?? []
    more = { at: Date.now(), wallets: await live.deps.neverPaid().catch(() => before) }
    skipped.set(live, more)
  }
  return [live.chain?.payer, live.config.platformWallet, creator, ...live.config.excludeWallets, ...(more?.wallets ?? [])].filter((w): w is string => !!w)
}
/** What `neverPaid` last said, for showing the line. A payout asks again. */
const skipped = new WeakMap<Live, { at: number; wallets: readonly string[] }>()
const SKIPPED_MS = 60_000

/** The state every page polls. Shared within an instance for 1.5 seconds. */
export function snapshot(live: Live, now = Date.now()): Promise<LiveSnapshot> {
  return standing(live, now).then(s => s.snapshot)
}

function standing(live: Live, now: number): Promise<Standing> {
  const snap = snaps.get(live)
  if (snap && now - snap.at < SNAP_MS) return snap.value
  const value = Promise.all([cachedHolders(live, now), excluded(live)]).then(([holders, exclude]) =>
    buildSnapshot(live.store, {
      holders,
      mint: live.config.mint,
      rules: live.config.rules,
      now,
      payoutsOn: live.config.payoutsEnabled && live.chain != null,
      payoutsOver: live.config.payoutsOver,
      minPot: live.config.minPayoutSol,
      minBurnSol: live.config.minBurnSol,
      exclude,
    }),
  )
  snaps.set(live, { at: now, value })
  value.catch(() => snaps.delete(live))
  return value
}

/** The round as the alerts tell people about it (push.ts). */
export async function roundNow(live: Live, now = Date.now()): Promise<Round> {
  const [meta, rounds] = await Promise.all([metaOf(live, now), live.store.rounds(2)])
  const { start, rules } = clockNow(live.config.rules, meta, now)
  const round = roundAt(now, start, rules.roundMinutes)
  const paid = rounds.find(r => r.status === 'paid')
  const inLine = async () => {
    const { snapshot: s, rows } = await standing(live, Date.now())
    return { s, line: winners([...rows.values()], s.rules) }
  }
  const pays = live.config.payoutsEnabled && live.chain != null && rules.minPotSol > 0 && !isLocked(live.config.payoutsOver, meta)
  const needs = Math.max(live.config.minPayoutSol, rules.minPotSol)
  const before = rounds.find(r => r.round === round - 1)
  return {
    round,
    msLeft: roundEnd(round, start, rules.roundMinutes) - now,
    last: paid ? { round: paid.round, paidAt: paid.at, winners: paid.winners } : null,
    openedAt: pays && live.config.payoutsOver != null && meta.unlocked ? meta.unlocked.at : null,
    pot: pays ? { holds: meta.potSol + splitFees(meta.pendingFeesSol, rules).pot, needs } : null,
    // `small` is a round that had somebody in line.
    idleAt: pays && before?.status === 'rollover' && !before.small && before.potBefore >= needs ? before.endsAt : null,
    fill: async () => (await live.store.paidRounds(1))[0]?.round ?? 0,
    front: async () => (await inLine()).line.map(r => r.holder.wallet),
    next: async () => {
      const { snapshot: s, rows } = await standing(live, Date.now())
      return nextInLine([...rows.values()], s.price).map(n => n.wallet)
    },
    line: async () => {
      const { s, line } = await inLine()
      const pay = splitPot(s.pot, line.length, s.rules, line.map(r => r.verdict.lossSol)).winners
      return s.payouts === 'on' && line.length > 0 && !tooSmall(s.pot, pay, s.minPot) ? line.map((r, i) => ({ wallet: r.holder.wallet, sol: pay[i] })) : []
    },
  }
}

async function voteInput(live: Live, now = Date.now()) {
  const [meta, exclude] = await Promise.all([metaOf(live, now), excluded(live)])
  return {
    rules: rulesNow(live.config.rules, meta),
    practice: live.config.practiceRun,
    supply: meta.supply?.tokens ?? TOKEN_SUPPLY,
    now,
    exclude: new Set([...exclude, ...(meta.launchers ?? [])]),
    holders: () => cachedHolders(live, now),
  }
}

/** The vote, as pages show it. */
export interface VoteView extends Standings {
  serverNow: number
  /** Whose votes change the pot. */
  decides: 'holders' | 'visitors'
  /** What the round under way runs under. Null under rules that aren't on the ballot. */
  now: Ballot | null
  round: number
  next: { ballot: Ballot; fromRound: number } | null
  /** When votes are counted next. */
  countAt: number
  log: VoteChange[]
}

let votes: { at: number; value: Promise<VoteView> } | null = null

/** Shared within an instance for a few seconds. */
export function voteView(live: Live): Promise<VoteView> {
  return votes && Date.now() - votes.at < VOTES_MS ? votes.value : recount(live)
}

let queued: Promise<VoteView> | null = null
/** With the votes cast up to now. One recount runs at a time, and everybody who votes meanwhile shares the next. */
export function freshVoteView(live: Live): Promise<VoteView> {
  if (queued) return queued
  const running = votes?.value.catch(() => undefined) ?? Promise.resolve()
  return (queued = running.then(() => {
    queued = null
    return recount(live)
  }))
}

function recount(live: Live): Promise<VoteView> {
  const now = Date.now()
  const value = Promise.all([metaOf(live, now), voteInput(live, now).then(input => standings(live.store, input))]).then(([meta, s]): VoteView => {
    const { rules, start } = clockNow(live.config.rules, meta, now)
    const round = roundAt(now, start, rules.roundMinutes)
    const next = meta.voteNext && meta.voteNext.fromRound > round ? { ballot: meta.voteNext.ballot, fromRound: meta.voteNext.fromRound } : null
    return {
      ...s,
      serverNow: now,
      decides: live.config.practiceRun ? 'visitors' : 'holders',
      now: ballotOf(rules),
      round,
      next,
      countAt: (Math.floor(now / COUNT_EVERY_MS) + 1) * COUNT_EVERY_MS,
      log: meta.voteLog ?? [],
    }
  })
  votes = { at: now, value }
  value.catch(() => (votes = null))
  return value
}
const VOTES_MS = 3_000

/**
 * The rules of the round under way. Null without a database, or before the
 * coin has any rounds. Asked for while the site is being built, hours before
 * it may open, so it must not go through getLive: that starts round 1.
 */
export async function votedRules(): Promise<Rules | null> {
  const config = liveConfig()
  if (!config?.mongoUri) return null
  const meta = await MongoStore.peek(config.mongoUri, config.mongoDb, config.mint)
  return meta && clockNow(config.rules, meta, Date.now()).rules
}

/** The wallet as the ledger has it, for its vote. `never` for wallets that are never paid: they don't vote either. */
export async function voter(live: Live, wallet: string): Promise<StoredHolder | 'never' | null> {
  const [meta, exclude, holders] = await Promise.all([metaOf(live), excluded(live), cachedHolders(live)])
  if (exclude.includes(wallet) || meta.launchers?.includes(wallet)) return 'never'
  return holders.find(h => h.wallet === wallet) ?? null
}

/** Every wallet that never sold. */
export async function handsBoard(live: Live, now = Date.now()): Promise<HandsBoard> {
  return boardOf(live.store, await standing(live, now))
}

/** One of them, for its card. Null if the wallet isn't one. */
export async function handCard(live: Live, wallet: string, now = Date.now()): Promise<HandCard | null> {
  return handOf(live.store, await standing(live, now), wallet)
}

/** Everything the pot ever paid one wallet. Null if it never paid it. */
export async function paidTo(live: Live, wallet: string, now = Date.now()): Promise<PaidWallet | null> {
  return paidOf(live.store, await standing(live, now), wallet)
}

/** The coin's year, and one wallet's in it (lib/wrapped.ts). Null before its first trade. */
export async function wrapped(live: Live, ticker: string, wallet: string | null, now = Date.now()): Promise<Wrapped | null> {
  return wrappedOf(live.store, await standing(live, now), ticker, wallet)
}

/** Where any one wallet stands, including those too far down to be on the board. */
export async function lookUp(live: Live, wallet: string, now = Date.now()): Promise<WalletAnswer> {
  return standOf(await standing(live, now), wallet)
}
