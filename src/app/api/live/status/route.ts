import { connection } from 'next/server'
import { describeRules } from '@/engine/listing'
import { firstRoundStart, roundAt, roundEnd } from '@/live/clock'
import { alertsConfigured } from '@/live/alerts'
import { getListings } from '@/live/listings-server'
import { liveConfig, payoutAddress } from '@/live/config'
import { getLive, problems } from '@/live/server'
import { roundLengthChanged } from '@/live/settle'
import { maySettle } from '@/live/version'
import { clockNow, rulesNow } from '@/live/vote'
import { MINT_SET, PAYOUT_WALLET } from '@/live/public'
import { TEST_SOL } from '@/live/testpay'

/**
 * Setup check. Says which settings live mode found and what is missing.
 * Shows public keys and on/off flags only, never a secret.
 */

export async function GET(req: Request) {
  await connection()
  // Every viewer must share one cached copy: a query string would make its own, and each one costs RPC calls.
  if (new URL(req.url).search) return Response.json({ error: 'no query parameters' }, { status: 400, headers: { 'Cache-Control': 'public, s-maxage=3600' } })
  const config = liveConfig()
  // Cached for 15 seconds: it makes RPC calls, so it must not be free to hammer.
  const headers = { 'Cache-Control': 'public, max-age=0, s-maxage=15' }
  if (!config) {
    const hint = MINT_SET
      ? 'NEXT_PUBLIC_TOKEN_MINT is set but is not a valid mint address: paste the address only, not a pump.fun link.'
      : 'Live mode needs NEXT_PUBLIC_TOKEN_MINT plus the server variables in docs/DEPLOY.md. Set them all, then redeploy once.'
    return Response.json({ mode: 'demo', hint }, { headers })
  }

  const out: Record<string, unknown> = {
    mode: 'live',
    mint: config.mint,
    slug: config.slug,
    settings: {
      MONGODB_URI: !!config.mongoUri,
      SOLANA_RPC_URL: !!config.rpcUrl,
      HELIUS_WEBHOOK_SECRET: !!config.webhookSecret,
      PAYOUT_WALLET_PRIVATE_KEY: !!config.payoutKey,
      CRON_SECRET: !!config.cronSecret,
      PAYOUTS_ENABLED: config.payoutsEnabled,
      PLATFORM_WALLET: config.platformWallet,
      BURN_ENABLED: config.burnEnabled,
      MIN_BURN_SOL: config.minBurnSol,
      TOPBLAST_EXCLUDE: config.excludeWallets,
      alerts: alertsConfigured(config.alerts),
    },
    rules: describeRules(config.rules),
    // Any problem here turns payouts off until TOPBLAST_LISTING (or TOPBLAST_EXCLUDE) is fixed.
    listingErrors: config.listingErrors,
  }
  const live = await getLive().catch(err => {
    out.database = `error: ${err instanceof Error ? err.name : 'unreachable'}`
    return null
  })
  if (!live) {
    out.database ??= 'MONGODB_URI is not set'
    out.blockers = [...config.listingErrors, `database: ${out.database}`]
    out.readyToEnable = false
    out.ready = false
    return Response.json(out, { headers })
  }
  out.database = 'ok'
  out.payoutWallet = live.wallet?.payer ?? null
  if (config.practiceRun) out.practiceRun = 'Following another project’s coin with no payout wallet. No round can pay.'
  // The address the site publishes must be the wallet that actually pays.
  out.publishedWalletMatches = PAYOUT_WALLET == null ? null : PAYOUT_WALLET === out.payoutWallet
  out.chainError = live.chainError
  const meta = await live.store.meta(firstRoundStart(Date.now(), config.rules.roundMinutes), config.rules.roundMinutes)
  const rules = rulesNow(config.rules, meta)
  const clock = clockNow(config.rules, meta, Date.now())
  const round = roundAt(Date.now(), clock.start, clock.rules.roundMinutes)
  // With what the votes have changed.
  out.rules = describeRules(rules)
  out.vote = { next: meta.voteNext ?? null, changes: meta.voteLog?.length ?? 0, countedAt: meta.voteCountedAt ? new Date(meta.voteCountedAt).toISOString() : null }
  if (roundLengthChanged(meta, rules.roundMinutes)) {
    out.listingErrors = [
      ...config.listingErrors,
      `TOPBLAST_LISTING roundMinutes is ${config.rules.roundMinutes}, but this token's rounds started at ${Math.abs(meta.roundMinutes!)}. Payouts are stopped until it is put back.`,
    ]
  }
  out.ledger = {
    round,
    roundEndsAt: new Date(roundEnd(round, clock.start, clock.rules.roundMinutes)).toISOString(),
    lastSettledRound: meta.lastSettledRound,
    potSol: meta.potSol,
    pendingFeesSol: meta.pendingFeesSol,
    burnOwedSol: meta.burnOwedSol,
    historyImported: meta.historyDone,
    completeTo: meta.ingestedUntil ? new Date(meta.ingestedUntil).toISOString() : null,
    neverPaid: { launchedBy: meta.launchers ?? null, alsoExcluded: config.excludeWallets },
    lastTradeAt: meta.lastTradeAt ? new Date(meta.lastTradeAt).toISOString() : null,
  }
  // How transactions are being read. The bulk call needs a paid Helius plan; without it they are fetched one by one.
  // This server may not have read any itself, so it goes by what the last one that did found.
  const bulk = live.rpc?.bulk.works != null ? live.rpc.bulk : { works: meta.reads?.bulk ?? null, fault: meta.reads?.fault ?? null }
  out.reading = bulk.works ? 'in bulk (Helius getTransactionsForAddress)' : bulk.fault ? `one by one: ${bulk.fault}` : 'nothing to read in bulk yet'
  out.storedTrades = await live.store.eventCount()
  // The host keeps older versions reachable. Only the one the scheduler calls settles rounds.
  out.settlesRounds = maySettle(meta, Date.now())
  out.lastTick = meta.lastTickAt ? { at: new Date(meta.lastTickAt).toISOString(), notes: meta.lastTickNotes ?? [] } : null
  // Practice rounds: what payouts would have done so far, on the real coin.
  const rounds = await live.store.rounds(10)
  out.practiceRounds = rounds.filter(r => r.practice || (config.practiceRun && r.status === 'paid')).map(r => ({ round: r.round, wouldPay: (r.practice?.winners ?? r.winners).length, potSol: r.potBefore }))
  if (config.practiceRun) {
    // Everything our own launch will need that can be checked before there is a coin.
    const { address, error } = payoutAddress()
    const holds = address && live.rpc ? await live.rpc.balance(address).catch(() => null) : null
    const published = process.env.NEXT_PUBLIC_PAYOUT_WALLET?.trim() || null
    const missing = [
      ...(error ? [error] : []),
      ...(address && published !== address ? [`NEXT_PUBLIC_PAYOUT_WALLET ${published ? 'is a different wallet from' : 'is not set, it should be'} the address of PAYOUT_WALLET_PRIVATE_KEY (${address})`] : []),
      ...(holds != null && holds < config.reserveSol + 0.02 ? [`the payout wallet holds ${holds} SOL: send it about 0.05 for network fees`] : []),
      ...(config.platformWallet ? [] : ['PLATFORM_WALLET is not set: the platform share would stay in the payout wallet']),
      ...(config.cronSecret ? [] : ['CRON_SECRET is not set']),
      ...(bulk.fault ? [`SOLANA_RPC_URL can't read in bulk: ${bulk.fault}`] : []),
      ...config.listingErrors,
    ]
    out.launch = { payoutWallet: address, payoutWalletSol: holds, ready: missing.length === 0, missing, next: 'set NEXT_PUBLIC_TOKEN_MINT to our coin and redeploy: the practice run ends by itself' }
    out.testPayout = {
      switchedOn: live.testWallet != null,
      totalSol: TEST_SOL,
      from: live.testWallet?.payer ?? null,
      done: meta.testPay ? { round: meta.testPay.round, state: meta.testPay.state, tx: meta.testPay.tx.sig, wallets: meta.testPay.winners.length } : null,
    }
  }
  if (live.wallet) {
    const [route, sol] = await Promise.allSettled([live.wallet.feeRoute(), live.wallet.walletSol()])
    out.feeRoute =
      route.status === 'fulfilled'
        ? route.value.kind === 'shared'
          ? { kind: 'shared', shareBps: route.value.shareBps, locked: route.value.locked, graduated: route.value.graduated }
          : route.value.kind === 'creator'
            ? { kind: 'creator', graduated: route.value.graduated }
            : route.value
        : { kind: 'unknown', reason: 'RPC error' }
    out.payoutWalletSol = sol.status === 'fulfilled' ? sol.value : null
  }
  // What stops payouts, in plain words. ready is false until PAYOUTS_ENABLED=true by design;
  // readyToEnable says whether turning it on would work.
  const route = out.feeRoute as { kind?: string; reason?: string } | undefined
  const blockers = [
    ...(out.listingErrors as string[]),
    ...(config.practiceRun ? ['this is a practice run: it has no payout wallet'] : live.chain ? [] : [live.chainError ?? 'SOLANA_RPC_URL or PAYOUT_WALLET_PRIVATE_KEY is not set']),
    ...(out.publishedWalletMatches === false ? ['NEXT_PUBLIC_PAYOUT_WALLET is not the address of PAYOUT_WALLET_PRIVATE_KEY'] : []),
    ...(route?.kind === 'none' ? [`fee route: ${route.reason}`] : route?.kind === 'unknown' ? ['fee route: RPC error, try again'] : []),
    // On the fee-split route the coin's on-chain creator is the split, so its launcher must be known: the import finds it, or it is named.
    ...(route?.kind === 'shared' && config.excludeWallets.length === 0 && meta.historyDone && !meta.launchers?.length ? ['TOPBLAST_EXCLUDE is empty: on the fee-split route, list the wallet that launched the coin'] : []),
    ...(config.cronSecret ? [] : ['CRON_SECRET is not set']),
    ...(config.webhookSecret || bulk.works !== false ? [] : ['transactions are read one by one, so a busy or spammed coin can outrun the polls and rounds would wait: use a Helius Developer plan (or higher) for SOLANA_RPC_URL, or set up the webhook and HELIUS_WEBHOOK_SECRET']),
    ...(meta.historyDone ? [] : [meta.historyShort ? 'SOLANA_RPC_URL points to an RPC that doesn\'t keep the coin\'s first transactions: use one with full history' : 'the coin\'s older trades are still being imported']),
    ...(meta.lastTickAt ? [] : ['the minute ping has not arrived yet: wait a minute, then check Settings > Cron Jobs in Vercel']),
    ...(typeof out.payoutWalletSol === 'number' && out.payoutWalletSol < config.reserveSol + 0.02 ? [`the payout wallet holds ${out.payoutWalletSol} SOL: send it about 0.05 for network fees`] : []),
  ]
  const now = await problems(live)
  out.problems = now.map(p => p.text)
  out.listings = await getListings().then(l => l?.overview() ?? null).catch(() => 'could not be read')
  out.blockers = blockers
  out.readyToEnable = blockers.length === 0
  out.ready = out.readyToEnable && config.payoutsEnabled
  return Response.json(out, { headers })
}
